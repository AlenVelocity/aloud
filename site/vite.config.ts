import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { defineConfig } from 'vite'

// Inline this before the stylesheet so the page never flashes its no-script layout.
const bootstrap = ts.transpileModule(readFileSync(new URL('./src/bootstrap.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText
// Static previews need a full URL. The interactive install line follows the current origin.
const SITE = process.env.SITE ?? 'https://aloud.alen.is'

// The page runs the app's own looks, so the build reaches out of this folder
// into ../src and ../fonts. Vercel has to be told that: see README.md.
export default defineConfig({
  clearScreen: false,
  plugins: [
    {
      name: 'site',
      transformIndexHtml: (html) =>
        html
          .replace('<!--bootstrap-->', `<script>${bootstrap}</script>`)
          .replaceAll('%SITE%', SITE)
          .replace('%OGALT%', 'Aloud shows the words, in letters that fill the picture'),
    },
  ],
  server: { port: 1423, strictPort: true, host: '127.0.0.1', fs: { allow: ['..'] } },
  preview: { port: 1424, strictPort: true, host: '127.0.0.1' },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0 },
})
