import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitepress';

// SITE_URL is where the whole site lives: the landing page at its root, the demo at demo, and these
// docs under docs/. Links out of the docs are full URLs, because VitePress puts
// its own base in front of any path. scripts/build-site.sh sets SITE_URL for local previews.
const siteUrl = process.env.SITE_URL ?? 'https://kirang89.github.io/goban/';
const siteBase = new URL(siteUrl).pathname;
const repo = 'https://github.com/kirang89/goban';

// TypeDoc writes the API pages and their sidebar before VitePress runs (see typedoc.json).
const apiSidebar = JSON.parse(readFileSync(new URL('../api/typedoc-sidebar.json', import.meta.url), 'utf8'));

export default defineConfig({
  title: 'Goban',
  description: 'A dependency-free Go board for the web: play, review, and read SGF.',
  base: `${siteBase}docs/`,
  cleanUrls: true,
  lastUpdated: true,
  vite: {
    resolve: {
      // Draw the landing page's theme pill instead of VitePress's sun-and-moon switch, everywhere
      // the theme default uses it (the nav bar, its overflow menu, and the phone menu).
      alias: [{
        find: /^.*\/VPSwitchAppearance\.vue$/,
        replacement: fileURLToPath(new URL('./theme/components/ThemePill.vue', import.meta.url)),
      }],
    },
  },
  head: [['link', { rel: 'icon', href: `${siteBase}favicon.svg`, type: 'image/svg+xml' }]],
  themeConfig: {
    // Two logos rather than one: an SVG in an <img> follows the system's theme, not the page's.
    logo: { light: '/logo-light.svg', dark: '/logo-dark.svg', alt: '' },
    logoLink: { link: siteUrl, target: '_self' },
    nav: [
      { text: 'Guide', link: '/guide/getting-started', activeMatch: '/guide/' },
      { text: 'API', link: '/api/', activeMatch: '/api/' },
      // A full URL, so VitePress doesn't put the docs' base in front; it's this site, so no arrow.
      { text: 'Demo', link: `${siteUrl}demo`, target: '_self', noIcon: true },
    ],
    sidebar: {
      '/guide/': [
        {
          text: 'Guide',
          items: [
            { text: 'Getting started', link: '/guide/getting-started' },
            { text: 'The board', link: '/guide/board' },
            { text: 'Games as values', link: '/guide/games' },
            { text: 'Controlled boards', link: '/guide/controlled' },
            { text: 'SGF files', link: '/guide/sgf' },
            { text: 'Scoring', link: '/guide/scoring' },
            { text: 'Without a board', link: '/guide/without-a-board' },
            { text: 'How it\'s checked', link: '/guide/verification' },
          ],
        },
        { text: 'Reference', items: [{ text: 'API reference', link: '/api/' }] },
      ],
      '/api/': [{ text: 'API reference', link: '/api/', items: apiSidebar }],
    },
    socialLinks: [{ icon: 'github', link: repo }],
    search: { provider: 'local' },
    editLink: { pattern: `${repo}/edit/main/docs/:path`, text: 'Edit this page on GitHub' },
    outline: { level: [2, 3] },
    footer: { message: 'Released under the MIT License.' },
  },
});
