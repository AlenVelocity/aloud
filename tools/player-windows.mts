// Builds the Windows player. Run it on Windows: npm run player:windows
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const here = path.resolve('players/windows'),
  cargo = process.env.CARGO_HOME || path.join(os.homedir(), '.cargo')
// The C runtime goes inside, so a new PC needs nothing installed. Folder names on this computer stay out.
const flags = [
  '-Ctarget-feature=+crt-static',
  `--remap-path-prefix=${cargo}=cargo`,
  `--remap-path-prefix=${here}=player`,
]
execFileSync('cargo', ['build', '--release', '--target-dir', 'target'], {
  cwd: here,
  stdio: 'inherit',
  env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') },
})
fs.copyFileSync(path.join(here, 'target/release/player-windows.exe'), 'players/bin/player-windows.exe')
