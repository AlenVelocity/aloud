// Makes the app in dist/, from either computer for either computer.
//   npm run pack -- [darwin|win32] [arm64|x64] [--zip]
// --zip also makes the file to hand to people, and writes its checksum in dist/SHA256SUMS.
import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const destination = process.env.ALOUD_PACK_OUT || 'dist'
const zip = process.argv.includes('--zip')
const [platform = process.platform, arch = platform === 'win32' ? 'x64' : process.arch] = process.argv
  .slice(2)
  .filter((a) => !a.startsWith('--'))
if (platform !== 'darwin' && platform !== 'win32') throw new Error('Choose darwin or win32')
if (arch !== 'arm64' && arch !== 'x64') throw new Error('Choose arm64 or x64')
const mac = platform === 'darwin',
  player = mac ? 'player-mac' : 'player-windows.exe'
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8')),
  number = version.split('-')[0]
if (!fs.existsSync('players/bin/' + player))
  throw new Error(`players/bin/${player} is missing. See WINDOWS.md or players/mac/build.sh`)

// Only what the app needs to run. BudouX comes with an HTML parser that Aloud has no use for, the
// Chinese dictionaries come three times over, and Mediabunny six times.
const own =
  /^\/(package\.json|CREDITS\.md|LICENSE|licenses|src$|src\/signalrgb$|src\/signalrgb\/Aloud\.html$|\.compiled$|\.compiled\/src(\/|$)|fonts|build$|build\/icon\.png|node_modules$)/
const modules =
  /^\/node_modules\/(@xmldom|async|budoux|doublearray|kuromoji|lodash|mediabunny|pinyin-pro|to-jyutping|zlibjs)(\/|$)/
const spare =
  /^\/node_modules\/(doublearray\/test|kuromoji\/(demo|example|test|build)|budoux\/(bundle|dist|bin|node_modules)|pinyin-pro\/(types|dist\/index\.)|to-jyutping\/(src|dist\/index\.(cjs|js|d\.ts|mjs\.map)))/
const film =
  /^\/node_modules\/mediabunny(\/(LICENSE|package\.json|dist(\/bundles(\/mediabunny\.min\.mjs)?)?))?$/
const needed = (f: string) =>
  !f.startsWith('/.compiled/src/signalrgb') &&
  !/\.(map|[cm]?ts)$/.test(f) &&
  (!f ||
    ((own.test(f) || (modules.test(f) && (film.test(f) || !f.startsWith('/node_modules/mediabunny')))) &&
      !spare.test(f)) ||
    ['/players', '/players/bin', '/players/bin/' + player].includes(f))

const [out] = await packager({
  dir: '.',
  out: destination,
  overwrite: true,
  platform,
  arch,
  name: 'Aloud',
  appVersion: number,
  buildVersion: number,
  appBundleId: 'local.aloud',
  appCategoryType: 'public.app-category.music',
  icon: 'build/icon',
  asar: false,
  prune: true,
  ignore: (f) => !needed(f),
  darwinDarkModeSupport: true,
  extendInfo: {
    NSAppleEventsUsageDescription:
      'Aloud asks Music which song is playing and where it is, to show the words in time.',
  },
  // Left out, Windows would go on naming GitHub, who made Electron.
  appCopyright: 'Copyright (c) 2026 alenvelocity',
  win32metadata: { ProductName: 'Aloud', FileDescription: 'Aloud', CompanyName: 'alenvelocity' },
})

// The LICENSE that lands beside the app is Electron's. Aloud's own takes its place.
fs.renameSync(path.join(out, 'LICENSE'), path.join(out, 'LICENSE.electron'))
fs.copyFileSync('LICENSE', path.join(out, 'LICENSE'))

// Electron brings its own menus in fifty languages. Aloud has them in one.
function onlyEnglish(dir: string, ending: string) {
  for (const f of fs.readdirSync(dir))
    if (f.endsWith(ending) && !/^en[-_.]/.test(f)) fs.rmSync(path.join(dir, f), { recursive: true })
}
const app = path.join(out, 'Aloud.app'),
  resources = mac ? path.join(app, 'Contents/Resources') : path.join(out, 'resources')
if (zip && version === number) fs.copyFileSync('build/update.pub', path.join(resources, 'update.pub'))
// The packager leaves an empty folder for each module it was told to skip.
const lib = path.join(resources, 'app/node_modules')
for (const f of fs.readdirSync(lib))
  if (!fs.readdirSync(path.join(lib, f)).length) fs.rmdirSync(path.join(lib, f))
if (mac) {
  onlyEnglish(resources, '.lproj')
  onlyEnglish(
    path.join(app, 'Contents/Frameworks/Electron Framework.framework/Versions/A/Resources'),
    '.lproj',
  )
  // The app is all anyone gets, so the notices go inside.
  for (const f of ['LICENSE', 'LICENSE.electron', 'LICENSES.chromium.html'])
    fs.copyFileSync(path.join(out, f), path.join(resources, f))
  // Not a real signature, but it lets macOS remember the permission it was given.
  if (process.platform === 'darwin')
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })
} else {
  onlyEnglish(path.join(out, 'locales'), '.pak')
  const inventory = 'resources/aloud-files.json'
  const files = fs
    .readdirSync(out, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
  fs.writeFileSync(path.join(out, inventory), JSON.stringify([...files, inventory]))
}
console.log(out)

if (zip) {
  const file = path.resolve(destination, `Aloud-${version}-${mac ? 'mac' : 'windows'}-${arch}.zip`)
  fs.rmSync(file, { force: true })
  if (mac) execFileSync('ditto', ['-c', '-k', '--norsrc', '--noextattr', '--keepParent', app, file])
  else if (process.platform === 'win32')
    execFileSync('tar', ['-a', '-c', '-f', file, '-C', destination, path.basename(out)])
  else execFileSync('zip', ['-q', '-r', '-X', file, path.basename(out)], { cwd: destination })
  const sums = path.resolve(destination, 'SHA256SUMS'),
    name = path.basename(file),
    sum = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  const others = fs.existsSync(sums)
    ? fs
        .readFileSync(sums, 'utf8')
        .split('\n')
        .filter((l) => l.includes(`Aloud-${version}-`) && !l.endsWith(name))
    : []
  fs.writeFileSync(sums, [...others, `${sum}  ${name}`].sort().join('\n') + '\n')
  console.log(file, sum)
}
