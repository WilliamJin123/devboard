#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process'
// launchd entry for the four agents: `agent.mjs canvas | tunnel | backup | push`.
// Node, not bash: macOS lets launchd's node read ~/Documents, but not /bin/bash (same as autobrowse's agents).
//   canvas  serves the boards on $HOST:$PORT for this Mac, and on 127.0.0.1:3102 for the tunnel (passkey needed).
//   tunnel  cloudflared for devboard.williamjin.dev, token from ./tunnel.token.
//   push    hourly: pushes the versions the server committed in ./projects (own private repo, devboard-boards).
//           It commits nothing: that would cut page versions mid-edit and fight the server for git's lock.
//   backup  nightly: commits what the server missed, then pushes.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = path.dirname(fileURLToPath(import.meta.url))
const mode = process.argv[2]

if (mode === 'canvas') {
  fs.mkdirSync(path.join(DIR, 'projects'), { recursive: true })
  Object.assign(process.env, {
    EXCALIDRAW_PROJECTS_DIR: path.join(DIR, 'projects'),
    EXCALIDRAW_CURRENT_FILE: path.join(DIR, 'current'),
    DEVBOARD_HOST: process.env.DEVBOARD_HOST ?? 'devboard.williamjin.dev',
  })
  const { startServer } = await import(path.join(DIR, 'app/dist/server.js'))
  await startServer()
} else if (mode === 'tunnel') {
  const token = fs.readFileSync(path.join(DIR, 'tunnel.token'), 'utf8').trim()
  const child = spawn(process.env.CLOUDFLARED ?? 'cloudflared', ['tunnel', '--no-autoupdate', 'run'], {
    stdio: 'inherit',
    env: { ...process.env, TUNNEL_TOKEN: token },
  })
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => child.kill(sig))
  child.on('exit', code => process.exit(code ?? 1))
} else if (mode === 'backup' || mode === 'push') {
  const git = (...a) => execFileSync('git', a, { cwd: path.join(DIR, 'projects'), encoding: 'utf8' })
  const broken = []
  const day = new Date().toISOString().slice(0, 10)
  if (mode === 'backup') {
    // a page that cannot be read stays out: git keeps its last good version, and the other pages go up
    for (const f of fs.readdirSync(path.join(DIR, 'projects'), { recursive: true })) {
      if (path.basename(f) !== 'canvas-state-v1.json' || f.startsWith('.git')) continue
      try {
        JSON.parse(fs.readFileSync(path.join(DIR, 'projects', f), 'utf8'))
      } catch (error) {
        broken.push(path.dirname(f))
        console.error(
          `${new Date().toISOString()} broken page, not in the backup: ${path.dirname(f)} (${error.message})`,
        )
      }
    }
    const out = broken.map(p => `:(exclude,literal)${p}`)
    git('add', '-A', '--', '.', ':(exclude,glob).media/.tmp-*', ...out) // not a video still coming in
    // the server may have staged one before it stopped
    if (broken.length) git('reset', '-q', '--', ...broken.map(p => `:(literal)${p}`))
    if (git('diff', '--cached', '--name-only').trim())
      git(
        '-c',
        'user.name=William Jin',
        '-c',
        'user.email=jinwilliam.jin@gmail.com',
        'commit',
        '-q',
        '-m',
        `boards: ${day}`,
      )
  }
  // the server commits versions by itself (server/history.ts): with nothing to commit there may still be some to push
  const waiting = Number(git('rev-list', '--count', 'HEAD', '--not', '--remotes=origin'))
  if (waiting) git('push', '-q', 'origin', 'HEAD')
  if (waiting || mode === 'backup')
    console.log(`${new Date().toISOString()} ${waiting ? `pushed ${waiting} version(s), ${day}` : 'no board changes'}`)
  if (broken.length) process.exitCode = 1
} else {
  console.error('usage: agent.mjs canvas | tunnel | backup | push')
  process.exit(2)
}
