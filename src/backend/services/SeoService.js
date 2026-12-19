import fs from 'fs';
import path from 'path';
import { PUBLIC_DIR } from '../config/paths.js';
import {
  DEFAULT_LANG,
  SEO_ROUTES,
  SUPPORTED_LANGS,
  buildUrl,
  getRouteMeta,
  matchSeoRoute,
  normalizeLang,
} from '../../utils/seo.js';

const INDEX_PATH = path.join(PUBLIC_DIR, 'index.html');
const dictionaries = new Map();

function loadDictionary(lang) {
  if (!dictionaries.has(lang)) {
    const file = path.join(PUBLIC_DIR, 'assets', 'i18n', `${lang}.json`);
    dictionaries.set(lang, JSON.parse(fs.readFileSync(file, 'utf8')));
  }
  return dictionaries.get(lang);
}

function translator(lang) {
  const dict = loadDictionary(lang);
  return (key) => {
    const value = key.split('.').reduce((node, part) => node?.[part], dict);
    return typeof value === 'string' ? value : key;
  };
}

const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const setAttr = (html, pattern, value) =>
  html.replace(pattern, (_, before, after) => `${before}${escapeHtml(value)}${after}`);

export function resolvePage(pathname, query = {}) {
  const route = matchSeoRoute(pathname);
  const requested = normalizeLang(typeof query.lang === 'string' ? query.lang : null);
  return { route, lang: requested || DEFAULT_LANG, pathname: pathname || '/' };
}

export function renderIndexHtml({ route, lang, pathname = '/' }) {
  const t = translator(lang);
  const { title, description } = getRouteMeta(route, t);
  const indexable = Boolean(route?.indexable);
  const canonicalPath = indexable ? route.path : pathname;
  const canonical = buildUrl(canonicalPath, lang);
  const ogLocale = lang === 'en' ? 'en_GB' : 'fr_FR';

  let html = fs.readFileSync(INDEX_PATH, 'utf8');
  html = html.replace(/<html lang="[^"]*"/, `<html lang="${lang}"`);
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`);
  html = setAttr(html, /(<meta\s+name="description"\s+content=")[^"]*(")/, description);
  html = setAttr(html, /(<meta\s+name="robots"\s+content=")[^"]*(")/, indexable ? 'index, follow' : 'noindex, follow');
  html = setAttr(html, /(<link\s+rel="canonical"\s+href=")[^"]*(")/, canonical);
  html = setAttr(html, /(<meta\s+property="og:url"\s+content=")[^"]*(")/, canonical);
  html = setAttr(html, /(<meta\s+property="og:title"\s+content=")[^"]*(")/, title);
  html = setAttr(html, /(<meta\s+property="og:description"\s+content=")[^"]*(")/, description);
  html = setAttr(html, /(<meta\s+property="og:locale"\s+content=")[^"]*(")/, ogLocale);
  html = setAttr(html, /(<meta\s+name="twitter:title"\s+content=")[^"]*(")/, title);
  html = setAttr(html, /(<meta\s+name="twitter:description"\s+content=")[^"]*(")/, description);
  for (const alt of SUPPORTED_LANGS) {
    const pattern = new RegExp(`(<link\\s+rel="alternate"\\s+hreflang="${alt}"\\s+href=")[^"]*(")`);
    html = setAttr(html, pattern, buildUrl(canonicalPath, alt));
  }
  html = setAttr(html, /(<link\s+rel="alternate"\s+hreflang="x-default"\s+href=")[^"]*(")/, buildUrl(canonicalPath, DEFAULT_LANG));
  html = html.replace(/(data-i18n="meta\.loader_tagline"\s*>)[^<]*(<)/, (_, a, b) => `${a}${escapeHtml(t('meta.loader_tagline'))}${b}`);
  return html;
}

export function renderSitemap() {
  const urls = SEO_ROUTES.filter((route) => route.indexable)
    .map((route) => {
      const alternates = SUPPORTED_LANGS.map(
        (lang) => `    <xhtml:link rel="alternate" hreflang="${lang}" href="${buildUrl(route.path, lang)}"/>`,
      );
      alternates.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${buildUrl(route.path, DEFAULT_LANG)}"/>`);
      return SUPPORTED_LANGS.map((lang) =>
        [
          '  <url>',
          `    <loc>${buildUrl(route.path, lang)}</loc>`,
          ...alternates,
          `    <priority>${route.priority}</priority>`,
          '  </url>',
        ].join('\n'),
      ).join('\n');
    })
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    urls,
    '</urlset>',
    '',
  ].join('\n');
}

export function renderRobots() {
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    '',
    `Sitemap: ${buildUrl('/sitemap.xml')}`,
    '',
  ].join('\n');
}
