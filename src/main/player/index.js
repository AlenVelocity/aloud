// Starts this computer's player and passes on what it says. See players/README.md for the lines it speaks.
import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import readline from 'node:readline'
import path from 'node:path'

const FILE = { darwin: 'player-mac', win32: 'player-windows.exe' }

export function startPlayer(root) {
  const out = new EventEmitter(); let child = null, over = false, spoke = false, wait = 500
  const run = () => {
    const other = process.env.ALOUD_PLAYER; if (over || (!other && !FILE[process.platform])) return
    const began = Date.now(); const o = { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }
    child = other ? spawn(other, { ...o, shell: true }) : spawn(path.join(root, 'players/bin', FILE[process.platform]), [], o) // the other one is tools/pretend.mjs
    readline.createInterface({ input: child.stdout }).on('line', l => { let m; try { m = JSON.parse(l) } catch { return } spoke = true; out.emit(m.type, m) })
    child.stderr.on('data', d => out.emit('trouble', String(d)))
    child.stdin.on('error', () => {})
    out.emit('began')
    let ended = false; const end = why => { if (ended) return; ended = true; child = null; if (over) return; out.emit('trouble', String(why)); if (!spoke) out.emit('state', { state: 'broken' }); if (Date.now() - began > 20000) wait = 500; setTimeout(run, wait); wait = Math.min(wait * 2, 15000) }
    child.on('error', end); child.on('exit', c => end('player ended ' + c))
  }
  run()
  out.send = m => { try { child?.stdin.write(JSON.stringify(m) + '\n') } catch {} }
  out.stop = () => { over = true; try { child?.stdin.end(); child?.kill() } catch {} }
  return out
}
