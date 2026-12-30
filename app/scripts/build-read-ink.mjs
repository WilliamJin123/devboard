#!/usr/bin/env node
// Compiles native/read-ink.m to dist/native/read-ink, on a Mac with the command line tools. Without it the server
// says there is no reader and Text only opens boxes, so a failed compile never fails the build. The reader that was
// there stays: on 2026-12-30 an Xcode update waited for its licence, and the build took handwriting away for 5 hours.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, renameSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'dist/native/read-ink')
// Apple's small tools have no licence to wait for
const TOOLS = '/Library/Developer/CommandLineTools'
const env = existsSync(`${TOOLS}/usr/bin/clang`) ? { ...process.env, DEVELOPER_DIR: TOOLS } : process.env
if (process.platform === 'darwin') {
  mkdirSync(path.dirname(out), { recursive: true })
  try {
    execFileSync('xcode-select', ['-p'], { stdio: 'ignore', env }) // without the tools, clang would open Apple's installer
    // to a new file, then renamed: macOS kills a program whose file was written over in place
    execFileSync(
      'clang',
      [
        '-O2',
        '-Wall',
        '-fobjc-arc',
        '-framework',
        'Foundation',
        '-framework',
        'CoreGraphics',
        '-o',
        `${out}.new`,
      ].concat(path.join(root, 'native/read-ink.m')),
      { stdio: 'inherit', env },
    )
    renameSync(`${out}.new`, out)
    process.stderr.write('Built dist/native/read-ink\n')
  } catch (error) {
    const left = existsSync(out) ? 'The old handwriting reader stays' : 'No handwriting reader'
    process.stderr.write(`${left}: ${error.message}\n`)
  }
}
