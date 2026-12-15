import test from 'node:test';
import assert from 'node:assert/strict';
import { CityController } from '../src/backend/controllers/CityController.js';
import { createMockRes, removeDataFile } from './helpers.js';

const CITY_KEY = 'progress_test_city';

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

const statusOf = () => {
  const res = createMockRes();
  CityController.getGenerationStatus({ params: { key: CITY_KEY } }, res);
  return res;
};

test('getGenerationStatus suit le serveur Overpass en cours', async (t) => {
  const originalFetch = globalThis.fetch;
  let releaseSecondServer;
  const calls = [];
  globalThis.fetch = (url) => {
    calls.push(new URL(url).host);
    if (calls.length === 1) {
      return Promise.resolve(new Response('busy', { status: 502 }));
    }
    return new Promise((resolve) => {
      releaseSecondServer = () => resolve(Response.json(overpassData));
    });
  };
  t.after(async () => {
    globalThis.fetch = originalFetch;
    await removeDataFile(`${CITY_KEY}.json`);
  });

  assert.deepEqual(statusOf().body, { active: false });

  const generateRes = createMockRes();
  const generation = CityController.generateCity(
    { body: { cityKey: CITY_KEY, name: 'Progression', osmId: 123 } },
    generateRes,
  );

  while (!releaseSecondServer) await new Promise((resolve) => setImmediate(resolve));

  const status = statusOf().body;
  assert.equal(status.active, true);
  assert.equal(status.server, 2);
  assert.equal(status.host, calls[1]);
  assert.ok(status.serverCount >= 2);

  releaseSecondServer();
  await generation;

  assert.equal(generateRes.statusCode, 200);
  assert.equal(generateRes.body.success, true);
  assert.deepEqual(statusOf().body, { active: false });
});

test('une réponse Overpass 200 avec "runtime error" passe au serveur suivant au lieu de donner 0 rue', async (t) => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => {
    calls += 1;
    if (calls === 1) {
      return Promise.resolve(
        Response.json({ elements: [], remark: 'runtime error: Query timed out in "query" at line 3 after 51 seconds.' }),
      );
    }
    return Promise.resolve(Response.json(overpassData));
  };
  t.after(async () => {
    globalThis.fetch = originalFetch;
    await removeDataFile(`${CITY_KEY}.json`);
  });

  const res = createMockRes();
  await CityController.generateCity({ body: { cityKey: CITY_KEY, name: 'Progression', osmId: 123 } }, res);

  assert.equal(calls, 2);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.streetCount, 1);
});

test('getGenerationStatus refuse une clé de ville invalide', () => {
  const res = createMockRes();
  CityController.getGenerationStatus({ params: { key: '../etc' } }, res);
  assert.equal(res.statusCode, 400);
});
