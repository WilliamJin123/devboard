#!/usr/bin/env node
// Compiles native/read-ink.m to dist/native/read-ink, on a Mac with the command line tools. Without it the server
// says there is no reader and the page hides the button, so a failed compile never fails the build.
import { execFileSync } from 'node:child_process'
import { mkdirSync, renameSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'dist/native/read-ink')
if (process.platform === 'darwin') {
  mkdirSync(path.dirname(out), { recursive: true })
  try {
    execFileSync('xcode-select', ['-p'], { stdio: 'ignore' }) // without the tools, clang would open Apple's installer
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
      { stdio: 'inherit' },
    )
    renameSync(`${out}.new`, out)
    process.stderr.write('Built dist/native/read-ink\n')
  } catch (error) {
    rmSync(out, { force: true })
    process.stderr.write(`No handwriting reader: ${error.message}\n`)
  }
}
