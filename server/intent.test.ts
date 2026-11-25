import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogTrail } from '../shared/discovery';
import { DiscoveryIntentResponseSchema } from '../shared/schema';
import { createApp } from './app';
import type { CatalogSource } from './catalog-reader';
import type { IntentProviderConfig } from './intent';

const baseUrl = 'http://127.0.0.1:5174';
const ROUEN = { lat: 49.4431, lng: 1.0993 };

const fakeTrails: CatalogTrail[] = [
  {
    trailId: 'osm-rel-10',
    osmRelationId: 10,
    sourceType: 'osm_relation',
    name: 'Boucle du Col',
    kind: 'loop',
    distanceMeters: 6800,
    elevationGainMeters: 90,
    elevationLossMeters: 90,
    estimatedDurationMin: 115,
    difficulty: 'easy',
    pavedRatio: 0.08,
    surfaceUnknownRatio: 0.1,
    gapKm: 0,
    dogPolicy: 'unknown',
    inReserve: false,
    start: { lat: 45.0, lng: 6.0 },
    scenicAvg: 0.85,
    isolationAvg: 0.8,
    heritageAvg: 0.4,
    uncertainties: ['DOG_ACCESS_UNKNOWN'],
    coordinates: [
      [6.0, 45.0],
      [6.01, 45.02],
      [6.0, 45.0],
    ],
  },
];

const mockCatalog: CatalogSource = {
  load: async () => ({
    meta: { snapshotId: 'test', regionName: 'test', demSource: 'IGN' },
    trails: fakeTrails,
  }),
  fetchIsochrone: async () => null,
};

/** Réponse LLM simulée pour Mistral (format chat completions). */
function mistralToolResponse(result: unknown) {
  return {
    ok: true,
    json: async () => ({
      choices: [
        {
          message: {
            tool_calls: [{ function: { arguments: JSON.stringify(result) } }],
          },
          finish_reason: 'tool_calls',
        },
      ],
      usage: { prompt_tokens: 100, completion_tokens: 50 },
    }),
  };
}

describe('POST /api/discover/intent (V7)', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'itinera-intent-'));
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(dir, { recursive: true, force: true });
  });

  const makeApp = (intentProvider?: IntentProviderConfig) =>
    createApp({
      tripsDir: dir,
      catalog: mockCatalog,
      intentProvider,
      health: () => ({
        ors: 'missing',
        obsidian: 'missing',
        assistant: intentProvider ? 'configured' : 'missing',
        assistantProviders: intentProvider ? [intentProvider.id] : [],
      }),
    });

  const post = (app: ReturnType<typeof makeApp>, body: unknown) =>
    app.request(`${baseUrl}/api/discover/intent`, {
      method: 'POST',
      headers: { host: '127.0.0.1:5174', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('renvoie 503 sans fournisseur LLM configuré', async () => {
    const app = makeApp(undefined);
    const res = await post(app, { origin: ROUEN, message: '3 h au calme' });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toContain('fournisseur');
  });

  it('renvoie 400 sur une requête invalide', async () => {
    const app = makeApp({ id: 'mistral', apiKey: 'test', model: 'mistral-medium-latest' });
    const res = await post(app, { origin: ROUEN, message: '' });
    expect(res.status).toBe(400);
  });

  it('traduit la phrase via le LLM, lance la découverte et renvoie le résumé + la query', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      mistralToolResponse({
        summary: 'Une boucle de 3 h au calme, chiens admis, peu de bitume.',
        maxDriveMin: 30,
        minDistanceKm: 5,
        maxDistanceKm: 15,
        maxDurationMin: 200,
        maxPavedRatio: 0.2,
        withDog: true,
        loopsOnly: true,
        intent: { isolation: 0.9, scenic: 0.6 },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const app = makeApp({ id: 'mistral', apiKey: 'test-key', model: 'mistral-medium-latest' });
    // Origine proche du trail fake (45.0, 6.0) pour que le filtre dur le retienne.
    const origin = { lat: 45.0, lng: 6.0 };
    const res = await post(app, {
      origin,
      originName: 'Col de test',
      message: '3 h au calme avec le chien, pas de bitume',
      baseQuery: { maxDriveMin: 45, limit: 12 },
    });
    expect(res.status).toBe(200);
    const body = DiscoveryIntentResponseSchema.parse(await res.json());
    expect(body.summary).toContain('3 h au calme');
    expect(body.query.withDog).toBe(true);
    expect(body.query.maxDriveMin).toBe(30);
    expect(body.query.intent?.isolation).toBe(0.9);
    // L'origine vient de la requête, jamais du LLM.
    expect(body.query.origin).toEqual(origin);
    expect(body.suggestions.length).toBeGreaterThan(0);
    // Le LLM a bien été appelé une fois sur l'API Mistral.
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0]![0])).toContain('api.mistral.ai');
  });

  it('renvoie 503 si le LLM répond du JSON invalide', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(mistralToolResponse({ maxDriveMin: 99999, summary: 'x' })),
    );
    const app = makeApp({ id: 'mistral', apiKey: 'test', model: 'mistral-medium-latest' });
    const res = await post(app, { origin: ROUEN, message: 'test' });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toContain('invalide');
  });

  it('renvoie 503 si le LLM est indisponible (erreur réseau)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('réseau')));
    const app = makeApp({ id: 'mistral', apiKey: 'test', model: 'mistral-medium-latest' });
    const res = await post(app, { origin: ROUEN, message: 'test' });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toContain('indisponible');
  });
});
