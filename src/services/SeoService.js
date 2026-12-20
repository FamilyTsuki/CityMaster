import {
  DEFAULT_LANG,
  SUPPORTED_LANGS,
  buildUrl,
  getRouteMeta,
  matchSeoRoute,
  normalizeLang,
} from '../utils/seo.js';

const setContent = (selector, value) => {
  const el = document.head.querySelector(selector);
  if (el && value) el.setAttribute('content', value);
};

const setHref = (selector, value) => {
  const el = document.head.querySelector(selector);
  if (el && value) el.setAttribute('href', value);
};

export function applyRouteMeta(pathname, i18n) {
  if (typeof document === 'undefined' || !document.head || !i18n) return;
  const route = matchSeoRoute(pathname);
  const { title, description } = getRouteMeta(route, (key) => i18n.t(key));
  if (!title || title.startsWith('meta.')) return;
  const urlLang =
    typeof window !== 'undefined' && window.location
      ? normalizeLang(new URLSearchParams(window.location.search).get('lang'))
      : null;
  const lang = urlLang || DEFAULT_LANG;
  const indexable = Boolean(route?.indexable);
  const canonicalPath = indexable ? route.path : pathname;
  const canonical = buildUrl(canonicalPath, lang);

  document.title = title;
  if (description && !description.startsWith('meta.')) {
    setContent('meta[name="description"]', description);
    setContent('meta[property="og:description"]', description);
    setContent('meta[name="twitter:description"]', description);
  }
  setContent('meta[property="og:title"]', title);
  setContent('meta[name="twitter:title"]', title);
  setContent('meta[name="robots"]', indexable ? 'index, follow' : 'noindex, follow');
  setContent('meta[property="og:url"]', canonical);
  setContent('meta[property="og:locale"]', lang === 'en' ? 'en_GB' : 'fr_FR');
  setHref('link[rel="canonical"]', canonical);
  for (const alt of SUPPORTED_LANGS) {
    setHref(`link[rel="alternate"][hreflang="${alt}"]`, buildUrl(canonicalPath, alt));
  }
  setHref('link[rel="alternate"][hreflang="x-default"]', buildUrl(canonicalPath, DEFAULT_LANG));
}
