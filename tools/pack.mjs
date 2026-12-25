// node tools/pack.mjs [darwin|win32] [arm64|x64] : makes the app in dist/. Works from either computer for either computer.
import { packager } from '@electron/packager'; import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'
const [platform = process.platform, arch = platform === 'win32' ? 'x64' : process.arch] = process.argv.slice(2), mac = platform === 'darwin', player = mac ? 'player-mac' : 'player-windows.exe'
if (!fs.existsSync('players/bin/' + player)) throw new Error(`players/bin/${player} is missing. See WINDOWS.md or players/mac/build.sh`)
const [out] = await packager({
  dir: '.', out: 'dist', overwrite: true, platform, arch, name: 'Aloud', appBundleId: 'local.aloud', appCategoryType: 'public.app-category.music', icon: 'build/icon', asar: false, prune: true,
  // only what the app needs to run
  ignore: f => !!f && !(/^\/(package\.json|CREDITS\.md|src|fonts|build$|build\/icon\.png|node_modules)/.test(f) || f === '/players' || f === '/players/bin' || f === '/players/bin/' + player) || /^\/node_modules\/(kuromoji\/(demo|example|test|build)|budoux\/(bundle|dist|bin))/.test(f),
  extendInfo: { NSAppleEventsUsageDescription: 'Aloud asks Music which song is playing and where it is, to show the words in time.' }, darwinDarkModeSupport: true,
  win32metadata: { ProductName: 'Aloud', FileDescription: 'Aloud', CompanyName: '' },
})
// signed for this computer only, so the Mac remembers the permission it was given
if (mac && process.platform === 'darwin') execFileSync('codesign', ['--force', '--deep', '--sign', '-', path.join(out, 'Aloud.app')], { stdio: 'inherit' })
console.log(out)
