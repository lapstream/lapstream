import DefaultTheme from 'vitepress/theme'
import { h } from 'vue'
import './licence.css'

// The guide's licence under every page (CC BY 4.0, NOTICE.md at the repo root). The default
// theme's own footer shows only on pages without a sidebar, which is nearly none of the guide.
function Licence() {
  return h('p', { class: 'guide-licence' }, [
    'This guide is © 2025-2026 Karl Payne and contributors, under the ',
    h('a', { href: 'https://creativecommons.org/licenses/by/4.0/', target: '_blank', rel: 'noopener' }, 'Creative Commons Attribution 4.0 licence'),
    ': copy and adapt it with credit. Its code examples are free to use under CC0.',
  ])
}

export default {
  extends: DefaultTheme,
  Layout: () => h(DefaultTheme.Layout, null, { 'doc-footer-before': Licence, 'home-features-after': Licence }),
}
