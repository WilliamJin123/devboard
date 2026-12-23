import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Local patch: whiteboard-marker pen. Excalidraw hard-codes its freehand options; make the line
// steadier (less pressure thinning) and smoother (more smoothing and streamline).
const markerPen = () => ({
  name: 'marker-pen',
  transform(code, id) {
    if (!id.includes('@excalidraw/excalidraw') || !/thinning:\s*(0)?\.6\b/.test(code)) return null
    const out = code.replace(
      /thinning:\s*0?\.6,(\s*)smoothing:\s*0?\.5,(\s*)streamline:\s*0?\.5/,
      'thinning: 0.12,$1smoothing: 0.7,$2streamline: 0.4',
    )
    if (out === code) throw new Error('marker-pen: freehand options not found')
    return { code: out, map: null }
  },
})

// Local patch: the canvas is clear, so the paper (frontend/src/Paper.tsx) shows through. A picture of a page
// still gets white behind it.
const whiteExport = () => {
  let done = false
  return {
    name: 'white-export',
    apply: 'build',
    transform(code, id) {
      if (!id.includes('@excalidraw/excalidraw')) return null
      const out = code
        .replace(
          /viewBackgroundColor:(\w+)\?(\w+):null/g,
          'viewBackgroundColor:$1?($2==="transparent"?"#ffffff":$2):null',
        )
        .replace(
          /(setAttribute\("height",`\$\{\w+\}`\),\w+\.setAttribute\("fill",)(\w+)\)/g,
          '$1$2==="transparent"?"#ffffff":$2)',
        )
      if (out === code) return null
      done = true
      return { code: out, map: null }
    },
    buildEnd(error) {
      if (!error && !done) throw new Error('white-export: export code not found')
    },
  }
}

// Local patch: Excalidraw's fonts come from this app, not a CDN, so a page looks right with no network. The
// Chinese set (12 MB) is not in the app; the server has it, and it is kept on first use.
const FONTS = 'node_modules/@excalidraw/excalidraw/dist/prod/fonts'
const ownFonts = () => ({
  name: 'own-fonts',
  apply: 'build',
  generateBundle() {
    for (const family of readdirSync(FONTS))
      if (family !== 'Xiaolai')
        for (const file of readdirSync(join(FONTS, family)))
          this.emitFile({
            type: 'asset',
            fileName: `fonts/${family}/${file}`,
            source: readFileSync(join(FONTS, family, file)),
          })
  },
})

// iPadOS shows a launch screen only when a link names one for its exact size.
const launchScreens = () => ({
  name: 'launch-screens',
  transformIndexHtml: html =>
    html.replace(
      '<!-- launch-screens -->',
      readdirSync('frontend/public/app')
        .flatMap(f => {
          const [, w, h, look] = /^launch-(\d+)x(\d+)-(light|dark)\.png$/.exec(f) ?? []
          if (!w) return []
          const [a, b] = [Math.min(+w, +h), Math.max(+w, +h)]
          return `<link rel="apple-touch-startup-image" href="/app/${f}" media="(device-width: ${a}px) and (device-height: ${b}px) and (orientation: ${+w > +h ? 'landscape' : 'portrait'}) and (prefers-color-scheme: ${look})">`
        })
        .join('\n    '),
    ),
})

// Local patch: the app opens from this device, always; the network is for what is new. Fonts cache on first
// use (the CJK sets are too big to precache). /api, /media and the WebSocket never pass the worker.
// A new build waits (frontend/src/update.ts swaps it in unseen).
const offlineShell = () =>
  VitePWA({
    registerType: 'prompt',
    injectRegister: false,
    manifest: false,
    workbox: {
      globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,woff2}'],
      globIgnores: ['app/launch-*'],
      maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
      navigateFallback: 'index.html',
      navigateFallbackDenylist: [/^\/(api|media|health|lib|fonts|assets|app)(\/|$)/],
      cleanupOutdatedCaches: true,
      clientsClaim: true, // the first visit already keeps what it loads
      runtimeCaching: [
        {
          urlPattern: ({ url }) => url.pathname.endsWith('.woff2'),
          handler: 'CacheFirst',
          options: { cacheName: 'fonts', expiration: { maxEntries: 400 } },
        },
        {
          urlPattern: ({ url }) => url.pathname.startsWith('/lib/'),
          handler: 'StaleWhileRevalidate',
          options: { cacheName: 'library' },
        },
      ],
    },
  })

// `npm run dev`: the page from vite, the rest from a server (its own test folder, never the live boards)
const MAC = process.env.DEVBOARD_SERVER ?? 'http://127.0.0.1:3000'

export default defineConfig({
  root: 'frontend',
  plugins: [react(), markerPen(), whiteExport(), ownFonts(), launchScreens(), offlineShell()],
  build: {
    outDir: '../dist/frontend',
    emptyOutDir: true,
    reportCompressedSize: false, // gzips every chunk only to print its size
    rollupOptions: {
      output: {
        // Excalidraw's font subsetting worker looks for these files by their
        // original (unhashed) names. Preserve them so the 404 doesn't break export.
        chunkFileNames: chunkInfo => {
          if (chunkInfo.name.startsWith('subset-')) {
            return 'assets/[name].js'
          }
          return 'assets/[name]-[hash].js'
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: MAC,
      },
      '/lib': { target: MAC },
      '/fonts': { target: MAC },
      '/health': { target: MAC },
      '^/\\?scene=pull': { target: MAC, ws: true },
    },
  },
})
