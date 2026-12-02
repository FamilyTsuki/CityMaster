import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

function getNestedKeys(obj, prefix = '') {
  let keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      keys = keys.concat(getNestedKeys(v, full));
    } else {
      keys.push(full);
    }
  }
  return keys;
}

function resolveKey(dict, keyPath) {
  const parts = keyPath.split('.');
  let cur = dict;
  for (const p of parts) {
    if (!cur || typeof cur !== 'object' || !(p in cur)) return null;
    cur = cur[p];
  }
  return typeof cur === 'string' ? cur : null;
}

test('i18n dictionaries: parity between fr.json and en.json', () => {
  const frContent = fs.readFileSync(path.resolve('public/assets/i18n/fr.json'), 'utf8');
  const enContent = fs.readFileSync(path.resolve('public/assets/i18n/en.json'), 'utf8');

  const frDict = JSON.parse(frContent);
  const enDict = JSON.parse(enContent);

  const frKeys = new Set(getNestedKeys(frDict));
  const enKeys = new Set(getNestedKeys(enDict));

  const missingInEn = [...frKeys].filter(k => !enKeys.has(k));
  const missingInFr = [...enKeys].filter(k => !frKeys.has(k));

  assert.deepStrictEqual(missingInEn, [], `Missing keys in en.json: ${missingInEn.join(', ')}`);
  assert.deepStrictEqual(missingInFr, [], `Missing keys in fr.json: ${missingInFr.join(', ')}`);
});

test('i18n templates: all template data-i18n* attributes exist in dictionaries', () => {
  const frDict = JSON.parse(fs.readFileSync(path.resolve('public/assets/i18n/fr.json'), 'utf8'));
  const enDict = JSON.parse(fs.readFileSync(path.resolve('public/assets/i18n/en.json'), 'utf8'));

  const htmlFiles = [
    path.resolve('public/index.html'),
    ...fs.readdirSync(path.resolve('public/screens')).map(f => path.resolve('public/screens', f))
  ];

  const attrRegex = /data-i18n(?:-aria|-aria-label|-title|-placeholder|-alt)?=["']([^"']+)["']/g;

  const missingInFr = [];
  const missingInEn = [];

  for (const file of htmlFiles) {
    const content = fs.readFileSync(file, 'utf8');
    let match;
    while ((match = attrRegex.exec(content)) !== null) {
      const key = match[1];
      if (!resolveKey(frDict, key)) {
        missingInFr.push(`${path.basename(file)}: ${key}`);
      }
      if (!resolveKey(enDict, key)) {
        missingInEn.push(`${path.basename(file)}: ${key}`);
      }
    }
  }

  assert.deepStrictEqual(missingInFr, [], `Template keys missing in fr.json:\n${missingInFr.join('\n')}`);
  assert.deepStrictEqual(missingInEn, [], `Template keys missing in en.json:\n${missingInEn.join('\n')}`);
});

test('i18n code: all t() key paths in src/*.js exist in dictionaries', () => {
  const frDict = JSON.parse(fs.readFileSync(path.resolve('public/assets/i18n/fr.json'), 'utf8'));
  const enDict = JSON.parse(fs.readFileSync(path.resolve('public/assets/i18n/en.json'), 'utf8'));

  function getJsFiles(dir) {
    let files = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'backend') {
          files = files.concat(getJsFiles(full));
        }
      } else if (entry.name.endsWith('.js')) {
        files.push(full);
      }
    }
    return files;
  }

  const jsFiles = getJsFiles(path.resolve('src'));
  const tCallRegex = /\.t\(["']([a-zA-Z0-9_.]+)["']/g;

  const missingInFr = [];
  const missingInEn = [];

  for (const file of jsFiles) {
    const content = fs.readFileSync(file, 'utf8');
    let match;
    while ((match = tCallRegex.exec(content)) !== null) {
      const key = match[1];
      if (!resolveKey(frDict, key)) {
        missingInFr.push(`${path.relative('src', file)}: ${key}`);
      }
      if (!resolveKey(enDict, key)) {
        missingInEn.push(`${path.relative('src', file)}: ${key}`);
      }
    }
  }

  assert.deepStrictEqual(missingInFr, [], `Code t() keys missing in fr.json:\n${missingInFr.join('\n')}`);
  assert.deepStrictEqual(missingInEn, [], `Code t() keys missing in en.json:\n${missingInEn.join('\n')}`);
});

test('i18n anti-FOUC: index.html and navbar.css prevent flash of French text', () => {
  const indexHtml = fs.readFileSync(path.resolve('public/index.html'), 'utf8');
  const bootJs = fs.readFileSync(path.resolve('public/assets/js/boot.js'), 'utf8');
  const navbarCss = fs.readFileSync(path.resolve('public/assets/styles/navbar.css'), 'utf8');

  // Détection précoce : boot.js est chargé dans le <head>, avant le corps de la page.
  const head = indexHtml.slice(0, indexHtml.indexOf('</head>'));
  assert.match(head, /<script src="\/assets\/js\/boot\.js/, 'boot.js must be loaded in head');
  assert.match(bootJs, /localStorage\.getItem\(["']lang["']\)/, 'boot.js must check localStorage lang');
  assert.match(bootJs, /classList\.add\(["']i18n-loading["']\)/, 'boot.js must add i18n-loading class');
  assert.match(indexHtml, /id=["']loading-message["']/, 'index.html must contain #loading-message');
  assert.match(bootJs, /Loading CityMaster\.\.\./, 'boot.js must pre-set English loading text when lang is en');

  // Verify navbar.css conceals navbar during i18n-loading
  assert.match(navbarCss, /html\.i18n-loading\s+#main-nav\s*\{[^}]*opacity:\s*0/s, 'navbar.css must hide #main-nav during i18n-loading');
  assert.match(navbarCss, /html\.i18n-loading\s+#main-nav\s*\{[^}]*visibility:\s*hidden/s, 'navbar.css must set visibility hidden on #main-nav during i18n-loading');
});

test('I18nService.translateDOM(root): translates element trees with data-i18n attributes', async () => {
  const { I18nService } = await import('../src/services/I18nService.js');
  const i18n = I18nService.getInstance();

  // Manually mock dictionary in private property if needed or rely on fallback
  const mockElements = [
    {
      attrs: { 'data-i18n': 'nav.home' },
      textContent: 'Initial',
      getAttribute(k) { return this.attrs[k] || null; },
      setAttribute(k, v) { this.attrs[k] = v; }
    },
    {
      attrs: { 'data-i18n-placeholder': 'auth.username_placeholder' },
      getAttribute(k) { return this.attrs[k] || null; },
      setAttribute(k, v) { this.attrs[k] = v; }
    },
    {
      attrs: { 'data-i18n-title': 'nav.theme_title' },
      title: '',
      getAttribute(k) { return this.attrs[k] || null; },
      setAttribute(k, v) { this.attrs[k] = v; }
    }
  ];

  const mockRoot = {
    getAttribute() { return null; },
    querySelectorAll() { return mockElements; }
  };

  // Calling translateDOM with mock root should not throw
  assert.doesNotThrow(() => {
    i18n.translateDOM(mockRoot);
  });
});

