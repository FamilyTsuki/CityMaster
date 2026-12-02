import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import http from 'http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/backend/app.js';

const server = createApp().listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

const token = jwt.sign({ id: 1, username: 'api_user', is_admin: false }, process.env.JWT_SECRET);
const auth = { Authorization: `Bearer ${token}` };

test("POST /api/scores n'existe pas : le client ne peut pas envoyer de score", async () => {
  const res = await fetch(`${baseUrl}/api/scores`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ score: 999999 }),
  });
  assert.equal(res.status, 404);
});

test('les salons répondent 503 sans PostgreSQL', async () => {
  const res = await fetch(`${baseUrl}/api/rooms/ABC123`, { headers: auth });
  assert.equal(res.status, 503);
});

test('le jeton en paramètre d’URL n’est accepté que pour le flux SSE', async () => {
  const profile = await fetch(`${baseUrl}/api/profile?token=${token}`);
  assert.equal(profile.status, 401);

  const stream = await fetch(`${baseUrl}/api/rooms/ABC123/stream?token=${token}`);
  assert.equal(stream.status, 503);
});

test('les routes admin refusent un compte non administrateur', async () => {
  const res = await fetch(`${baseUrl}/api/admin/settings`, { headers: auth });
  assert.equal(res.status, 403);
});

test('le code serveur et les fichiers sensibles ne sont pas servis', async () => {
  const backend = await fetch(`${baseUrl}/src/backend/config/database.js`);
  assert.equal(backend.status, 403);

  const front = await fetch(`${baseUrl}/src/app.js`);
  assert.equal(front.status, 200);
  assert.equal(front.headers.get('cache-control'), 'no-cache');
});

test('GET /api/version renvoie la version de package.json', async () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const res = await fetch(`${baseUrl}/api/version`);
  assert.deepEqual(await res.json(), { version: pkg.version });
});

test('signalement : validation des champs et route inconnue', async () => {
  const empty = await fetch(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category: 42, description: '   ' }),
  });
  assert.equal(empty.status, 400);

  const created = await fetch(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ category: 'wrong_street', description: 'x'.repeat(5000), username: 'spoof' }),
  });
  assert.equal(created.status, 201);
  const { report } = await created.json();
  assert.equal(report.username, 'api_user', 'le pseudo vient du jeton, pas du corps de la requête');
  assert.equal(report.description.length, 2000);

  const unknown = await fetch(`${baseUrl}/api/nope`);
  assert.equal(unknown.status, 404);
});

test('sécurité : pas de CORS ouvert, CSP sans script inline, limites sur la génération et Overpass', async () => {
  const server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/version`, {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    const csp = res.headers.get('content-security-policy');
    const scriptSrc = csp.split(';').find((d) => d.trim().startsWith('script-src '));
    assert.ok(!scriptSrc.includes("'unsafe-inline'"));
    assert.match(csp, /script-src-attr 'none'/);
  } finally {
    server.close();
  }

  assert.match(fs.readFileSync('src/backend/routes/cities.routes.js', 'utf8'), /limitNewCities, CityController\.generateCity/);
  assert.match(fs.readFileSync('src/backend/routes/overpass.routes.js', 'utf8'), /overpassRateLimiter/);
  const index = fs.readFileSync('public/index.html', 'utf8');
  assert.doesNotMatch(index, /<script>/, 'aucun script inline dans index.html');
});

test('Leaflet et les polices sont servis par le serveur, sans CDN tiers dans la CSP', async () => {
  const leaflet = await fetch(`${baseUrl}/vendor/leaflet/leaflet.js`);
  assert.equal(leaflet.status, 200);
  const font = await fetch(
    `${baseUrl}/vendor/fonts/plus-jakarta-sans/plus-jakarta-sans-latin-400-normal.woff2`,
  );
  assert.equal(font.status, 200);
  const traversal = await new Promise((resolve, reject) => {
    http
      .get({ port: server.address().port, path: '/vendor/leaflet/../package.json' }, (r) => {
        r.resume();
        resolve(r.statusCode);
      })
      .on('error', reject);
  });
  assert.equal(traversal, 404);

  const csp = leaflet.headers.get('content-security-policy');
  assert.doesNotMatch(csp, /unpkg\.com|jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com/);
});
