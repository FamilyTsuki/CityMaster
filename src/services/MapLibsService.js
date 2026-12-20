const LEAFLET_CSS = '/vendor/leaflet/leaflet.css';
const LEAFLET_JS = '/vendor/leaflet/leaflet.js';
const TURF_JS = '/vendor/turf.min.js';

export const MAP_ROUTE_PATTERN = /^\/(play|load|admin|moderation)\/?$|^\/room\/[^/]+\/play\/?$/;

let loadingPromise = null;

function versioned(url) {
  const boot = document.querySelector('script[src*="/assets/js/boot.js"]');
  const version = boot ? new URL(boot.src, window.location.href).searchParams.get('v') : null;
  return version ? `${url}?v=${version}` : url;
}

function loadStylesheet(href) {
  if (document.querySelector(`link[data-map-lib="${href}"]`)) return Promise.resolve();
  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = versioned(href);
    link.dataset.mapLib = href;
    link.addEventListener('load', resolve, { once: true });
    link.addEventListener('error', resolve, { once: true });
    document.head.appendChild(link);
  });
}

function loadScript(src, isReady) {
  if (isReady()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = versioned(src);
    script.async = true;
    script.addEventListener('load', resolve, { once: true });
    script.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
    document.head.appendChild(script);
  });
}

export function mapLibsReady() {
  return typeof window !== 'undefined' && Boolean(window.L) && Boolean(window.turf);
}

export function loadMapLibs() {
  if (mapLibsReady()) return Promise.resolve();
  if (typeof document === 'undefined' || !document.head || typeof document.querySelector !== 'function') {
    return Promise.resolve();
  }
  if (!loadingPromise) {
    loadingPromise = Promise.all([
      loadStylesheet(LEAFLET_CSS),
      loadScript(LEAFLET_JS, () => Boolean(window.L)),
      loadScript(TURF_JS, () => Boolean(window.turf)),
    ])
      .then(() => undefined)
      .catch((err) => {
        loadingPromise = null;
        throw err;
      });
  }
  return loadingPromise;
}

export function preloadMapLibsWhenIdle() {
  if (typeof window === 'undefined') return;
  const start = () => loadMapLibs().catch(() => {});
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(start, { timeout: 4000 });
  } else {
    setTimeout(start, 2000);
  }
}
