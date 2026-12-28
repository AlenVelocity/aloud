import { execFileSync } from 'node:child_process'
import { statSync, cpSync, readFileSync, rmSync, writeFileSync, watch } from 'node:fs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'

const compiler = createRequire(import.meta.url).resolve('typescript/bin/tsc')
const output = resolve('.compiled')
const checkOnly = process.argv.includes('--check')
function compile(project: string) {
  execFileSync(process.execPath, [compiler, '--project', project, ...(checkOnly ? ['--noEmit'] : [])], {
    stdio: 'inherit',
  })
}
function build() {
  if (!checkOnly) rmSync(output, { recursive: true, force: true })
  compile('tsconfig.json')
  compile('tsconfig.browser.json')
  compile('src/signalrgb/tsconfig.json')
  if (checkOnly) return
  for (const folder of ['src/page', 'src/stage', 'tools']) {
    cpSync(folder, resolve(output, folder), {
      recursive: true,
      filter: (file) => statSync(file).isDirectory() || /\.(html|css|svg|webp|json)$/.test(file),
    })
  }
  const template = readFileSync('src/signalrgb/template.html', 'utf8')
  const effect = readFileSync(resolve(output, 'src/signalrgb/effect.js'), 'utf8')
  const html = template.replace('<!-- effect -->', () => effect.trimEnd())
  const standalone = 'src/signalrgb/Aloud.html'
  writeFileSync(resolve(output, standalone), html)
  if (process.argv.includes('--update-effect')) writeFileSync(standalone, html)
  else if (readFileSync(standalone, 'utf8').replaceAll('\r\n', '\n') !== html.replaceAll('\r\n', '\n'))
    throw new Error('Run npm run effect to refresh the standalone HTML')
}
if (process.argv.includes('--watch')) {
  let pending: NodeJS.Timeout
  for (const directory of ['src', 'test', 'tools'])
    watch(directory, { recursive: true }, () => {
      clearTimeout(pending)
      pending = setTimeout(() => {
        try {
          build()
          console.log('Rebuilt. Reload the renderer or restart Electron for main changes.')
        } catch {
          console.error('Build failed')
        }
      }, 150)
    })
}
build()
