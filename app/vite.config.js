import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { crowFeet } from './scripts/crow-feet.mjs'
import { askTextLook } from './scripts/text-look.mjs'

// Local patch: whiteboard-marker pen. Excalidraw hard-codes its freehand options; make the line
// steadier (less pressure thinning) and smoother (more smoothing and streamline).
const markerPen = () => {
  let done = false
  return {
    name: 'marker-pen',
    apply: 'build',
    transform(code, id) {
      if (!id.includes('@excalidraw/excalidraw')) return null
      const out = code.replace(
        /thinning:\s*0?\.6,(\s*)smoothing:\s*0?\.5,(\s*)streamline:\s*0?\.5/,
        'thinning: 0.12,$1smoothing: 0.7,$2streamline: 0.4',
      )
      if (out === code) return null
      done = true
      return { code: out, map: null }
    },
    buildEnd(error) {
      if (!error && !done) throw new Error('marker-pen: freehand options not found')
    },
  }
}

const crowFeetEnds = () => {
  let done = false
  return {
    name: 'crow-feet',
    apply: 'build',
    transform(code, id) {
      const out = id.includes('@excalidraw/excalidraw') ? crowFeet(code) : null
      if (out === null) return null
      done = true
      return { code: out, map: null }
    },
    buildEnd(error) {
      if (!error && !done) throw new Error('crow-feet: arrow end code not found')
    },
  }
}

// Bold words, links and list items that hang (src/core/text-look.ts)
const textLook = () => {
  let done = false
  return {
    name: 'text-look',
    apply: 'build',
    transform(code, id) {
      const out = id.includes('@excalidraw/excalidraw') ? askTextLook(code) : null
      if (out === null) return null
      done = true
      return { code: out, map: null }
    },
    buildEnd(error) {
      if (!error && !done) throw new Error('text-look: text code not found')
    },
  }
}

// Local patch: Excalidraw makes a second drawing canvas per shape for the words on an arrow. On a page with 2,000
// shapes that is a quarter of the wait after each zoom, so only arrows get one.
const arrowWords = () => {
  let done = false
  return {
    name: 'arrow-words',
    apply: 'build',
    transform(code, id) {
      if (!id.includes('@excalidraw/excalidraw')) return null
      const out = code.replace(
        /([\w$]+)=([\w$]+)\.getContext\("2d"\);if\(([\w$]+\([\w$]+\))&&([\w$]+)\)\{let\[/,
        '$1=$3&&$2.getContext("2d");if($3&&$4){let[',
      )
      if (out === code) return null
      done = true
      return { code: out, map: null }
    },
    buildEnd(error) {
      if (!error && !done) throw new Error('arrow-words: element canvas code not found')
    },
  }
}

// Local patch: the guides line a shape up with other shapes, not with arrows. An arrow tied to the shape that moves
// would else hold it a few px from where it was.
const guidesSkipArrows = () => {
  let done = false
  return {
    name: 'guides-skip-arrows',
    apply: 'build',
    transform(code, id) {
      if (!id.includes('@excalidraw/excalidraw')) return null
      const out = code.replace(
        /\.filter\(([\w$]+)=>!\(\1\.frameId&&([\w$]+)\.includes\(\1\.frameId\)\)\)/,
        '.filter($1=>$1.type!=="arrow"&&!($1.frameId&&$2.includes($1.frameId)))',
      )
      if (out === code) return null
      done = true
      return { code: out, map: null }
    },
    buildEnd(error) {
      if (!error && !done) throw new Error('guides-skip-arrows: guide code not found')
    },
  }
}

// Local patch: words stay open while another tab or app is in front, and open with the caret after the last letter,
// not all picked. Excalidraw closes them when the window loses the keyboard; the field is still the active one then.
const keepWords = () => {
  let done = false
  return {
    name: 'keep-words',
    apply: 'build',
    transform(code, id) {
      if (!id.includes('@excalidraw/excalidraw') || !code.includes('properties-trigger')) return null
      const out = code
        .replace(
          /([\w$]+)\.onblur=([\w$]+),([\w$]+\|\|\1\.focus\(\))/,
          '$1.onblur=()=>document.activeElement===$1||$2(),$3',
        )
        .replace(
          /(\.onblur=null,window\.addEventListener\("pointerup",[\w$]+\)),window\.addEventListener\("blur",[\w$]+\)/,
          '$1',
        )
        .replace(/!1;[\w$]+&&([\w$]+)\.select\(\),/, '!1;$1.setSelectionRange($1.value.length,$1.value.length),')
      const changed = [/\.onblur=\(\)=>document/, /\.setSelectionRange\(([\w$]+)\.value\.length,/].every(r =>
        r.test(out),
      )
      if (!changed || /"blur",[\w$]+\)\},[\w$]+=[\w$]+=>\{let [\w$]+=[\w$]+\?\.target;if/.test(out)) return null
      done = true
      return { code: out, map: null }
    },
    buildEnd(error) {
      if (!error && !done) throw new Error('keep-words: text editor code not found')
    },
  }
}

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

// Code only a Mermaid drawing or another language needs: 180 small files. A new device is ready for offline in
// seconds without them; they are kept on first use.
const late = new Set()
const RARE = /mermaid|\/locales\//
const findLate = () => ({
  name: 'find-late',
  apply: 'build',
  generateBundle(_options, bundle) {
    const chunks = Object.values(bundle).filter(c => c.type === 'chunk')
    const rare = c => !c.isEntry && c.moduleIds.some(id => RARE.test(id))
    const needed = new Set()
    const reach = name => {
      const c = bundle[name]
      if (c?.type !== 'chunk' || needed.has(name) || rare(c)) return
      needed.add(name)
      for (const next of [...c.imports, ...c.dynamicImports]) reach(next)
    }
    for (const c of chunks) if (c.isEntry) reach(c.fileName)
    // what a needed chunk imports at once is needed too, whatever is in it
    for (const name of needed) for (const next of bundle[name].imports) needed.add(next)
    for (const c of chunks) if (!needed.has(c.fileName)) late.add(c.fileName)
  },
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
      manifestTransforms: [files => ({ manifest: files.filter(f => !late.has(f.url)), warnings: [] })],
      cleanupOutdatedCaches: true,
      clientsClaim: true, // the first visit already keeps what it loads
      runtimeCaching: [
        {
          urlPattern: ({ url }) => /^\/assets\/.*\.js$/.test(url.pathname),
          handler: 'CacheFirst',
          options: { cacheName: 'late', expiration: { maxEntries: 300 } },
        },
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
  plugins: [
    react(),
    markerPen(),
    crowFeetEnds(),
    arrowWords(),
    textLook(),
    guidesSkipArrows(),
    keepWords(),
    whiteExport(),
    ownFonts(),
    launchScreens(),
    findLate(),
    offlineShell(),
  ],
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
