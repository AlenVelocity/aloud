// Renders a look without starting the app.
//   npm run look -- sheet <look> [--song=file|key] [--at=1,2.5,4 | --from=0 --to=20 --every=1] [--out=sheet.jpg]
//   npm run look -- film  <look> [--from=0] [--to=20] [--out=look.mp4]
//   npm run look -- bench <look> [--size=2560x1440]
// --size=1280x720  --wild=0..1  --still  --quiet (no pretend sound levels)  --silent (sound levels of zero)  --cols=4
// --song is a file like tools/looks/demo.json, or the key of a song in Aloud's own cache.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import electron from 'electron'
if (typeof electron === 'string') {
  const { ELECTRON_RUN_AS_NODE, ...env } = process.env
  const r = spawnSync(
    electron,
    [path.resolve(import.meta.dirname, 'look-main.mjs'), ...process.argv.slice(2)],
    { stdio: 'inherit', env },
  )
  process.exit(r.status ?? 1)
}
