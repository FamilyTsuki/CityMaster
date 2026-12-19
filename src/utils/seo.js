export const SITE_URL = 'https://citymaster.tsuki-dev.fr';
export const SUPPORTED_LANGS = ['fr', 'en'];
export const DEFAULT_LANG = 'fr';

export const SEO_ROUTES = [
  { path: '/', key: 'home', indexable: true, priority: '1.0' },
  { path: '/setup', key: 'setup', indexable: true, priority: '0.8' },
  { path: '/aide', key: 'help', indexable: true, priority: '0.7' },
  { path: '/support', key: 'support', indexable: true, priority: '0.5' },
  { path: '/changelog', key: 'changelog', indexable: true, priority: '0.4' },
  { path: '/legal', key: 'legal', indexable: true, priority: '0.3' },
  { path: '/login', key: 'login', indexable: false },
  { path: '/register', key: 'register', indexable: false },
  { path: '/play', key: 'play', indexable: false },
  { path: '/room', key: 'room', indexable: false },
  { path: '/room/:code', key: 'room', indexable: false },
  { path: '/room/:code/play', key: 'play', indexable: false },
  { path: '/certificate', key: 'certificate', indexable: false },
  { path: '/profile', key: 'profile', indexable: false },
  { path: '/admin', key: 'admin', indexable: false },
  { path: '/moderation', key: 'moderation', indexable: false },
  { path: '/load', key: 'load', indexable: false },
];

const toRegex = (pattern) =>
  new RegExp('^' + pattern.replace(/\/:[^/]+/g, '/[^/]+') + '/?$');

const ROUTE_MATCHERS = SEO_ROUTES.map((route) => ({
  route,
  regex: toRegex(route.path),
}));

export function matchSeoRoute(pathname) {
  const path = pathname || '/';
  if (path === '/' || path === '/index.html') return SEO_ROUTES[0];
  const found = ROUTE_MATCHERS.find(({ regex }) => regex.test(path));
  return found ? found.route : null;
}

export function normalizeLang(lang) {
  return SUPPORTED_LANGS.includes(lang) ? lang : null;
}

export function buildUrl(path, lang) {
  const base = SITE_URL + (path === '/' ? '/' : path);
  return lang && lang !== DEFAULT_LANG ? `${base}?lang=${lang}` : base;
}

export function getRouteMeta(route, translate) {
  const key = route ? route.key : 'not_found';
  const pick = (field) => {
    const id = `meta.routes.${key}.${field}`;
    const value = translate(id);
    return value && value !== id ? value : translate(`meta.${field}`);
  };
  return { title: pick('title'), description: pick('description') };
}
