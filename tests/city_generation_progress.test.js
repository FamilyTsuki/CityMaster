import test from 'node:test';
import assert from 'node:assert/strict';
import { CityController } from '../src/backend/controllers/CityController.js';
import { createMockRes, removeDataFile } from './helpers.js';

const overpassData = {
  elements: [
    {
      type: 'way',
      tags: { name: 'Rue de la Progression', highway: 'residential' },
      geometry: [
        { lat: 47.9, lon: 1.9 },
        { lat: 47.9, lon: 1.905 },
      ],
    },
  ],
};

const statusOf = (cityKey) => {
  const res = createMockRes();
  CityController.getGenerationStatus({ params: { key: cityKey } }, res);
  return res.body;
};

const generate = async (cityKey) => {
  const res = createMockRes();
  await CityController.generateCity({ body: { cityKey, name: 'Progression', osmId: 123 } }, res);
  return res;
};

const waitUntil = async (condition) => {
  while (!condition()) await new Promise((resolve) => setImmediate(resolve));
};

function mockFetch(t, handler) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
}

test('getGenerationStatus suit le serveur Overpass en cours', async (t) => {
  const cityKey = 'progress_test_city';
  let releaseSecondServer;
  const calls = [];
  mockFetch(t, (url) => {
    calls.push(new URL(url).host);
    if (calls.length === 1) {
      return Promise.resolve(new Response('busy', { status: 502 }));
    }
    return new Promise((resolve) => {
      releaseSecondServer = () => resolve(Response.json(overpassData));
    });
  });
  t.after(() => removeDataFile(`${cityKey}.json`));

  assert.deepEqual(statusOf(cityKey), { status: 'idle' });

  const generation = generate(cityKey);
  await waitUntil(() => releaseSecondServer);

  const status = statusOf(cityKey);
  assert.equal(status.status, 'running');
  assert.equal(status.server, 2);
  assert.equal(status.host, calls[1]);
  assert.ok(status.serverCount >= 2);

  releaseSecondServer();
  const res = await generation;

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(statusOf(cityKey).status, 'done');
});

test('une génération trop longue répond 202 puis se termine en arrière-plan', async (t) => {
  const cityKey = 'progress_slow_city';
  let releaseServer;
  mockFetch(t, () => new Promise((resolve) => {
    releaseServer = () => resolve(Response.json(overpassData));
  }));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => removeDataFile(`${cityKey}.json`));

  const generation = generate(cityKey);
  await waitUntil(() => releaseServer);
  t.mock.timers.tick(20000);
  const res = await generation;

  assert.equal(res.statusCode, 202);
  assert.equal(statusOf(cityKey).status, 'running');

  releaseServer();
  await waitUntil(() => statusOf(cityKey).status !== 'running');
  assert.equal(statusOf(cityKey).status, 'done');
});

test('après un échec sur tous les serveurs, Overpass n\'est pas relancé pendant le délai', async (t) => {
  const cityKey = 'progress_failed_city';
  let calls = 0;
  mockFetch(t, () => {
    calls += 1;
    return Promise.resolve(new Response('busy', { status: 504 }));
  });

  const first = await generate(cityKey);
  const callsAfterFirst = calls;
  assert.equal(first.statusCode, 503);
  assert.ok(first.body.retryAfter > 0);
  assert.equal(first.headers['retry-after'], String(first.body.retryAfter));
  assert.equal(statusOf(cityKey).status, 'failed');

  const second = await generate(cityKey);
  assert.equal(second.statusCode, 503);
  assert.equal(calls, callsAfterFirst);
});

test('une commune sans rue renvoie 422', async (t) => {
  mockFetch(t, () => Promise.resolve(Response.json({ elements: [] })));

  const res = await generate('progress_empty_city');
  assert.equal(res.statusCode, 422);
  assert.equal(statusOf('progress_empty_city').status, 'empty');
});

test('une réponse Overpass 200 avec "runtime error" passe au serveur suivant au lieu de donner 0 rue', async (t) => {
  const cityKey = 'progress_runtime_city';
  let calls = 0;
  mockFetch(t, () => {
    calls += 1;
    if (calls === 1) {
      return Promise.resolve(
        Response.json({ elements: [], remark: 'runtime error: Query timed out in "query" at line 3 after 51 seconds.' }),
      );
    }
    return Promise.resolve(Response.json(overpassData));
  });
  t.after(() => removeDataFile(`${cityKey}.json`));

  const res = await generate(cityKey);

  assert.equal(calls, 2);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.streetCount, 1);
});

test('getGenerationStatus refuse une clé de ville invalide', () => {
  const res = createMockRes();
  CityController.getGenerationStatus({ params: { key: '../etc' } }, res);
  assert.equal(res.statusCode, 400);
});
