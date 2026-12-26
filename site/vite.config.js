import { defineConfig } from 'vite'

// Where the page lives. Link previews and the page without scripts need it in
// full; with scripts, the install line follows the address it is opened on.
// Change it to https://aloud.alen.is once that resolves.
const SITE = process.env.SITE ?? 'https://aloud-taupe.vercel.app'

// The page runs the app's own looks, so the build reaches out of this folder
// into ../src and ../fonts. Vercel has to be told that: see README.md.
export default defineConfig({
  clearScreen: false,
  plugins: [{ name: 'site', transformIndexHtml: html => html.replaceAll('%SITE%', SITE).replace('%OGALT%', 'Aloud shows the words, in letters that fill the picture') }],
  server: { port: 1423, strictPort: true, host: '127.0.0.1', fs: { allow: ['..'] } },
  preview: { port: 1424, strictPort: true, host: '127.0.0.1' },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0 },
})
