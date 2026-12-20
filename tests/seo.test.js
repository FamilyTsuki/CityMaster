import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../src/backend/app.js';
import { matchSeoRoute, buildUrl } from '../src/utils/seo.js';

const server = createApp().listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

test('robots.txt est servi en texte et pointe vers le sitemap', async () => {
  const res = await fetch(`${baseUrl}/robots.txt`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/plain/);
  const body = await res.text();
  assert.match(body, /Disallow: \/api\//);
  assert.match(body, /Sitemap: https:\/\/citymaster\.tsuki-dev\.fr\/sitemap\.xml/);
});

test('le sitemap ne liste que les pages indexables, avec leurs variantes de langue', async () => {
  const res = await fetch(`${baseUrl}/sitemap.xml`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/xml/);
  const body = await res.text();
  assert.match(body, /<loc>https:\/\/citymaster\.tsuki-dev\.fr\/<\/loc>/);
  assert.match(body, /<loc>https:\/\/citymaster\.tsuki-dev\.fr\/setup\?lang=en<\/loc>/);
  assert.match(body, /hreflang="x-default"/);
  assert.doesNotMatch(body, /\/admin|\/profile|\/play/);
});

test('une page connue reçoit son titre, sa description et sa balise canonical', async () => {
  const res = await fetch(`${baseUrl}/setup`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<title>Choisir une ville et jouer - CityMaster<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/citymaster\.tsuki-dev\.fr\/setup" \/>/);
  assert.match(html, /<meta name="robots" content="index, follow" \/>/);
});

test('la page d’accueil est rendue en anglais avec ?lang=en', async () => {
  const res = await fetch(`${baseUrl}/?lang=en`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<html lang="en"/);
  assert.match(html, /<link rel="canonical" href="https:\/\/citymaster\.tsuki-dev\.fr\/\?lang=en" \/>/);
  assert.match(html, /<meta property="og:locale" content="en_GB" \/>/);
});

test('les pages privées ne sont pas indexées', async () => {
  const res = await fetch(`${baseUrl}/room/ABC123`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<meta name="robots" content="noindex, follow" \/>/);
});

test('une route inconnue renvoie un vrai 404 non indexable', async () => {
  const res = await fetch(`${baseUrl}/nimporte-quoi`);
  assert.equal(res.status, 404);
  const html = await res.text();
  assert.match(html, /<title>Page introuvable - CityMaster<\/title>/);
  assert.match(html, /noindex/);
});

test('un fichier absent renvoie 404 sans servir la page HTML', async () => {
  const res = await fetch(`${baseUrl}/introuvable.png`);
  assert.equal(res.status, 404);
  assert.doesNotMatch(await res.text(), /<html/);
});

test('matchSeoRoute reconnaît les routes à paramètre et rejette les inconnues', () => {
  assert.equal(matchSeoRoute('/room/XYZ/play').key, 'play');
  assert.equal(matchSeoRoute('/legal/').key, 'legal');
  assert.equal(matchSeoRoute('/inconnue'), null);
  assert.equal(buildUrl('/legal', 'fr'), 'https://citymaster.tsuki-dev.fr/legal');
});

test('la page /aide est indexable et listée dans le sitemap', async () => {
  const res = await fetch(`${baseUrl}/aide`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<title>Comment jouer - Quiz des rues de votre ville \| CityMaster<\/title>/);
  const sitemap = await (await fetch(`${baseUrl}/sitemap.xml`)).text();
  assert.match(sitemap, /<loc>https:\/\/citymaster\.tsuki-dev\.fr\/aide<\/loc>/);
});

test('le routeur affiche la route * pour une adresse inconnue', async () => {
  const { Router } = await import('../src/Router.js');
  const calls = [];
  const router = new Router({
    '/': () => calls.push('home'),
    '*': () => calls.push('notfound'),
  });
  await router.navigate('/adresse-inconnue');
  await router.navigate('/');
  assert.deepEqual(calls, ['notfound', 'home']);
});

test('Google Sign-In n’est plus chargé sur toutes les pages', () => {
  const html = fs.readFileSync(path.resolve('public/index.html'), 'utf8');
  assert.doesNotMatch(html, /accounts\.google\.com\/gsi\/client/);
});

test('l’accueil est pré-rendu dans le HTML, sans attendre le JavaScript', async () => {
  const html = await (await fetch(`${baseUrl}/`)).text();
  assert.match(html, /<div id="landing-screen" class="screen active" data-prerender-lang="fr">/);
  assert.match(html, /Retrouvez chaque rue de/);
  assert.match(html, /<div id="loading-screen" class="screen">/);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
});

test('l’accueil pré-rendu suit la langue demandée', async () => {
  const html = await (await fetch(`${baseUrl}/?lang=en`)).text();
  assert.match(html, /data-prerender-lang="en"/);
  assert.match(html, /Find every street in/);
});

test('les autres pages ne contiennent pas l’accueil pré-rendu', async () => {
  const html = await (await fetch(`${baseUrl}/setup`)).text();
  assert.doesNotMatch(html, /id="landing-screen"/);
  assert.match(html, /<div id="loading-screen" class="screen active">/);
});

test('Leaflet et Turf ne sont plus chargés par index.html', () => {
  const html = fs.readFileSync(path.resolve('public/index.html'), 'utf8');
  assert.doesNotMatch(html, /leaflet\.(css|js)|turf\.min\.js/);
});
