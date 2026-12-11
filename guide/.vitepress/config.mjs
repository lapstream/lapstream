import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitepress'

const GUIDE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// Written on each build: the packages the built guide ships, for the app's licence notices
// (electron/scripts/thirdPartyNotices.js).
const SHIPPED = path.join(GUIDE, '.vitepress', 'shipped-packages.json')

// The folder of the package a bundled module came from, relative to the guide, or null for the
// guide's own files.
function packageDir(id) {
  const file = id.replace(/^\0/, '').split('?')[0].replace(/\\/g, '/')
  const at = file.lastIndexOf('/node_modules/')
  if (at < 0) return null
  const parts = file.slice(at + '/node_modules/'.length).split('/')
  const name = parts[0].startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
  return path.relative(GUIDE, file.slice(0, at) + '/node_modules/' + name).replace(/\\/g, '/')
}

// Records which packages end up in the browser's bundle. VitePress's whole dependency tree is far
// larger than that (its build tools, the page renderer), and only what is shipped needs a notice.
// The server-side bundle only renders the pages at build time, so it is left out.
function shippedPackages() {
  const dirs = new Set()
  return {
    name: 'shipped-packages',
    apply: (_config, env) => env.command === 'build' && !env.isSsrBuild,
    generateBundle(_options, bundle) {
      Object.values(bundle).forEach((chunk) => Object.keys(chunk.modules || {}).forEach((id) => {
        const dir = packageDir(id)
        if (dir) dirs.add(dir)
      }))
    },
    closeBundle() {
      fs.writeFileSync(SHIPPED, `${JSON.stringify([...dirs].sort(), null, 2)}\n`)
    },
  }
}

// The guide is served by the app at /guide/. It builds into the frontend's dist folder so it ships
// with it, which means it must build after the frontend: `vite build` empties that folder.
export default defineConfig({
  title: 'Lapstream Guide',
  description: 'How to run an event with Lapstream',
  base: '/guide/',
  outDir: '../frontend/dist/guide',
  // Matches the admin pages, which are dark only.
  appearance: 'force-dark',
  // Links end in .html, so the app's plain express.static can serve them without a rewrite.
  cleanUrls: false,
  themeConfig: {
    // Local search runs in the browser, so it works at a venue with no internet.
    search: { provider: 'local' },
    nav: [
      { text: 'Tutorial', link: '/tutorial/' },
      { text: 'How-to', link: '/how-to/' },
      { text: 'Reference', link: '/reference/' },
      { text: 'Explanation', link: '/explanation/' },
    ],
    sidebar: [
      {
        text: 'Tutorial',
        items: [
          { text: 'Your first practice event', link: '/tutorial/' },
          { text: 'Setting up your own event', link: '/tutorial/your-own-event' },
        ],
      },
      {
        text: 'How-to guides',
        items: [
          { text: 'All how-to guides', link: '/how-to/' },
          { text: "Choosing the overlays' look", link: '/how-to/overlay-theme' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Overview', link: '/reference/' },
          { text: 'Format page', link: '/reference/format' },
          { text: 'Race control page', link: '/reference/race-control' },
          { text: 'Glossary', link: '/reference/glossary' },
        ],
      },
      {
        text: 'Explanation',
        items: [
          { text: 'How the app thinks', link: '/explanation/' },
          { text: 'How a format works', link: '/explanation/how-a-format-works' },
        ],
      },
    ],
    outline: { level: [2, 3] },
  },
  vite: { plugins: [shippedPackages()] },
})
