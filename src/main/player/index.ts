import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import readline from 'node:readline'
import path from 'node:path'
import type { PlayerCommand } from '../../shared/player.js'
import { decodeReport, type PlayerEvents } from './protocol.js'

const helpers: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'player-mac',
  win32: 'player-windows.exe',
}
const initialDelayMs = 500,
  stableRunMs = 20_000,
  maxDelayMs = 15_000
export function startPlayer(root: string) {
  const events = new EventEmitter<PlayerEvents>()
  let child: ChildProcessWithoutNullStreams | null = null,
    stopped = false,
    receivedReport = false,
    delayMs = initialDelayMs
  function run() {
    const alternate = process.env.ALOUD_PLAYER,
      helper = helpers[process.platform]
    if (stopped || (!alternate && !helper)) return
    const began = Date.now()
    child = alternate
      ? spawn(alternate, { shell: true, windowsHide: true })
      : spawn(path.join(root, 'players/bin', helper!), [], { windowsHide: true })
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      const report = decodeReport(line)
      if (!report) return
      receivedReport = true
      switch (report.type) {
        case 'state':
          events.emit('state', report)
          break
        case 'level':
          events.emit('level', report)
          break
        case 'art':
          events.emit('art', report)
          break
        case 'players':
          events.emit('players', report.list)
          break
        case 'icon':
          events.emit('icon', report)
          break
        case 'seek':
          events.emit('seek', report)
          break
      }
    })
    child.stderr.on('data', (data) => events.emit('trouble', String(data)))
    child.stdin.on('error', () => {})
    events.emit('began')
    let ended = false
    function restart(reason: unknown) {
      if (ended) return
      ended = true
      child = null
      if (stopped) return
      events.emit('trouble', String(reason))
      if (!receivedReport) events.emit('state', { state: 'broken' })
      if (Date.now() - began > stableRunMs) delayMs = initialDelayMs
      setTimeout(run, delayMs)
      delayMs = Math.min(delayMs * 2, maxDelayMs)
    }
    child.on('error', restart)
    child.on('exit', (code) => restart('player ended ' + code))
  }
  run()
  return Object.assign(events, {
    send(command: PlayerCommand) {
      try {
        child?.stdin.write(JSON.stringify(command) + '\n')
      } catch {}
    },
    stop() {
      stopped = true
      try {
        child?.stdin.end()
        child?.kill()
      } catch {}
    },
  })
}
