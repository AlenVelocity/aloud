import type { Update } from '../../shared/ipc.js'
import { latest, stable, target, type Release } from './release.js'
import { install } from './install.js'

export function updates(
  version: string,
  key: string,
  send: (state: Update) => void,
  quit: () => void,
  check = latest,
  apply = install,
  platform = target(process.platform, process.arch),
) {
  let release: Release | undefined, status: Update | undefined
  const controller = new AbortController()
  let started = false
  function show(next: Update) {
    status = next
    send(next)
  }
  return {
    async ready() {
      if (status) return send(status)
      if (started || !key || !platform || !stable.test(version)) return
      started = true
      if (process.env.ALOUD_UPDATE_FAILED === '1') {
        delete process.env.ALOUD_UPDATE_FAILED
        return show({ state: 'failed' })
      }
      try {
        release = await check(key, version, platform, controller.signal)
        if (release) show({ state: 'available', version: release.version })
      } catch (error) {
        // Starting offline must not interrupt playback.
        console.warn('Update check:', error)
      }
    },
    async approve() {
      if (!release || status?.state !== 'available' || controller.signal.aborted) return
      show({ state: 'downloading', percent: 0 })
      try {
        await apply(release, key, controller.signal, (percent) =>
          show(percent === 100 ? { state: 'installing' } : { state: 'downloading', percent }),
        )
        quit()
      } catch (error) {
        console.warn('Update:', error)
        show({ state: 'failed' })
      }
    },
    later() {
      if (status?.state === 'available' || status?.state === 'failed') show({ state: 'hidden' })
    },
    stop() {
      controller.abort()
    },
  }
}
