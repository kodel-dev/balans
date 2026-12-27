import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import sitemap from '@astrojs/sitemap';

const site = 'https://balans-lang.vercel.app';
const socialImage = site + '/og-balans.png';

export default defineConfig({
  site,
  output: 'static',
  trailingSlash: 'always',
  integrations: [
    starlight({
      title: 'Balans',
      defaultLocale: 'root',
      locales: { root: { label: 'English', lang: 'en' }, id: { label: 'Bahasa Indonesia', lang: 'id' } },
      description: 'Model game economies, simulate Monte Carlo runs, and test balance with a deterministic language.',
      logo: { src: './src/assets/balans-mark.png' },
      favicon: '/balans-mark.png',
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/kodel-dev/balans' }],
      customCss: ['./src/styles/docs.css'],
      components: { LanguageSelect: './src/components/LanguageMenu.astro', ThemeSelect: './src/components/ThemeMenu.astro' },
      head: [
        { tag: 'meta', attrs: { property: 'og:image', content: socialImage } },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
        { tag: 'meta', attrs: { property: 'og:image:alt', content: 'Balans game economy language' } },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        { tag: 'meta', attrs: { name: 'twitter:image', content: socialImage } },
      ],
      sidebar: [
        { label: 'Overview', link: '/', translations: { id: 'Beranda' } },
        { label: 'Open Playground', link: '/play/', translations: { id: 'Buka Playground' } },
        { label: 'Start here', translations: { id: 'Mulai di sini' }, items: [{ slug: 'docs/getting-started' }, { slug: 'docs/language' }] },
        { label: 'Model and test', translations: { id: 'Model dan uji' }, items: [{ slug: 'docs/simulation' }, { slug: 'docs/examples' }] },
        { label: 'Reference', translations: { id: 'Referensi' }, items: [{ slug: 'docs/cli-and-api' }, { slug: 'docs/spec' }] },
      ],
      editLink: { baseUrl: 'https://github.com/kodel-dev/balans/edit/main/website/' },
    }),
    sitemap({
      customPages: [site + '/play/'],
      filter: (page) => !page.endsWith('/id/play/'),
      i18n: { defaultLocale: 'en', locales: { en: 'en', id: 'id' } },
    }),
  ],
});
