import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogTrail } from '../shared/discovery';
import { HuginnLlmRequestSchema } from '../shared/huginn';
import { INTENT_TOOL } from '../shared/intent';
import { DiscoveryIntentResponseSchema } from '../shared/schema';
import { createApp } from './app';
import type { CatalogSource } from './catalog-reader';
import { resolveHuginnConfig, type HuginnConfig } from './huginn';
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

const HUGINN_URL = 'http://127.0.0.1:8800/v1/llm';
const MISTRAL: IntentProviderConfig = { id: 'mistral', apiKey: 'test', model: 'mistral-medium-latest' };
const USER_MESSAGE = '3 h au calme avec le chien, pas de bitume';
const NEAR_TRAIL = { lat: 45.0, lng: 6.0 };

const localResult = {
  summary: 'Boucle locale de 3 h, chiens admis.',
  maxDriveMin: 40,
  withDog: true,
  intent: { isolation: 0.8 },
};
const remoteResult = { summary: 'Boucle distante.', maxDriveMin: 25 };

/** Réponse `POST /v1/llm` de Huginn (spec Huginn §7). */
function huginnResponse(output: { parsed?: unknown; text?: string }) {
  return new Response(
    JSON.stringify({
      model: 'qwen3-8b',
      revision: 'rev1',
      backend: 'llama_cpp',
      licence_class: 'open',
      routed: 'local',
      queued_ms: 2,
      run_ms: 950,
      output: {
        text: output.text ?? JSON.stringify(output.parsed),
        parsed: output.parsed ?? null,
        finish_reason: 'stop',
        tokens_in: 1200,
        tokens_out: 40,
        provider_model: null,
        cost_usd: 0,
      },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

function huginnError(status: number, code: string) {
  return new Response(JSON.stringify({ code, message: `détail ${code}` }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** Connexion refusée, telle que la lève le fetch de Node. */
function connectionRefused() {
  return Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8800'), { code: 'ECONNREFUSED' }),
  });
}

describe('POST /api/discover/intent avec Huginn (HUGINN_MODE)', () => {
  let dir: string;
  let huginn: HuginnConfig;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'itinera-intent-huginn-'));
    const tokenFile = path.join(dir, 'itinera-token');
    await writeFile(tokenFile, '  jeton-de-test\n');
    huginn = { baseUrl: 'http://127.0.0.1:8800', tokenFile };
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  const makeApp = (options: { provider?: IntentProviderConfig; huginn?: HuginnConfig }) =>
    createApp({
      tripsDir: dir,
      catalog: mockCatalog,
      intentProvider: options.provider,
      huginn: options.huginn,
      health: () => ({ ors: 'missing', obsidian: 'missing', assistant: 'missing', assistantProviders: [] }),
    });

  const post = (app: ReturnType<typeof makeApp>) =>
    app.request(`${baseUrl}/api/discover/intent`, {
      method: 'POST',
      headers: { host: '127.0.0.1:5174', 'content-type': 'application/json' },
      body: JSON.stringify({ origin: NEAR_TRAIL, originName: 'Col de test', message: USER_MESSAGE }),
    });

  /** fetch simulé : Huginn d'un côté, Mistral (repli) de l'autre. */
  function stubFetch(onHuginn: () => Response | Promise<Response>) {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      if (String(url) === HUGINN_URL) return onHuginn();
      if (String(url).includes('api.mistral.ai')) return mistralToolResponse(remoteResult) as unknown as Response;
      throw new Error(`URL inattendue : ${String(url)}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  const calledUrls = (fetchMock: ReturnType<typeof stubFetch>) =>
    fetchMock.mock.calls.map(([url]) => String(url));

  it('appelle Huginn en local_only avec le jeton et le schéma de l’outil, sans fournisseur distant', async () => {
    const fetchMock = stubFetch(() => huginnResponse({ parsed: localResult }));
    const res = await post(makeApp({ provider: MISTRAL, huginn }));

    expect(res.status).toBe(200);
    const body = DiscoveryIntentResponseSchema.parse(await res.json());
    expect(body.summary).toBe(localResult.summary);
    expect(body.query.maxDriveMin).toBe(40);
    expect(body.query.withDog).toBe(true);
    expect(body.query.origin).toEqual(NEAR_TRAIL);

    expect(calledUrls(fetchMock)).toEqual([HUGINN_URL]);
    const init = fetchMock.mock.calls[0]![1] ?? {};
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer jeton-de-test');
    const envelope = HuginnLlmRequestSchema.parse(JSON.parse(String(init.body)));
    expect(envelope).toMatchObject({
      app: 'itinera',
      class: 'interactive',
      privacy: 'local_only',
      model: 'qwen3-8b',
      input: { max_tokens: 1024, temperature: 0, feature: 'intent' },
    });
    expect(envelope.input.json_schema).toEqual(INTENT_TOOL.parameters);
    expect(envelope.input.messages.map((m) => m.role)).toEqual(['system', 'user']);
    expect(envelope.input.messages[1]?.content).toContain(USER_MESSAGE);
    expect(envelope.input.messages[1]?.content).toContain('45.0000');
  });

  it('se rabat sur JSON.parse(output.text) quand output.parsed est null', async () => {
    const fetchMock = stubFetch(() => huginnResponse({ text: JSON.stringify(localResult) }));
    const res = await post(makeApp({ provider: MISTRAL, huginn }));
    expect(res.status).toBe(200);
    expect((await res.json()).summary).toBe(localResult.summary);
    expect(calledUrls(fetchMock)).toEqual([HUGINN_URL]);
  });

  it('renvoie 503 sans appel distant si Huginn refuse la connexion', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = stubFetch(() => {
      throw connectionRefused();
    });
    const res = await post(makeApp({ provider: MISTRAL, huginn }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain('offline');
    expect(calledUrls(fetchMock)).toEqual([HUGINN_URL]);
  });

  it('renvoie 503 sans appel distant si Huginn dépasse le délai', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = stubFetch(() => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    });
    const res = await post(makeApp({ provider: MISTRAL, huginn }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain('timeout');
    expect(calledUrls(fetchMock)).toEqual([HUGINN_URL]);
  });

  it('renvoie 503 sans appel distant sur un 503 overloaded et ne journalise que le code', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = stubFetch(() => huginnError(503, 'overloaded'));
    const res = await post(makeApp({ provider: MISTRAL, huginn }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain('http_503_overloaded');
    expect(calledUrls(fetchMock)).toEqual([HUGINN_URL]);
    const logged = warn.mock.calls.flat().map(String).join(' ');
    expect(logged).toContain('http_503_overloaded');
    expect(logged).not.toContain('détail');
    expect(logged).not.toContain(USER_MESSAGE);
    expect(logged).not.toContain('45.0');
  });

  it('renvoie 503 sans appel distant sur un 413 exceeds_budget', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = stubFetch(() => huginnError(413, 'exceeds_budget'));
    const res = await post(makeApp({ provider: MISTRAL, huginn }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain('http_413_exceeds_budget');
    expect(calledUrls(fetchMock)).toEqual([HUGINN_URL]);
  });

  it('renvoie 503 sans appel distant si le JSON du modèle local est hors schéma', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = stubFetch(() => huginnResponse({ parsed: { summary: 'x', maxDriveMin: 99999 } }));
    const res = await post(makeApp({ provider: MISTRAL, huginn }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain('invalid_output');
    expect(calledUrls(fetchMock)).toEqual([HUGINN_URL]);
  });

  it('renvoie 503 sans appeler Huginn ni le fournisseur distant si le jeton client est absent', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = stubFetch(() => huginnResponse({ parsed: localResult }));
    const res = await post(
      makeApp({ provider: MISTRAL, huginn: { ...huginn, tokenFile: path.join(dir, 'absent') } }),
    );
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain('token_missing');
    expect(calledUrls(fetchMock)).toEqual([]);
  });

  it('renvoie 503 si Huginn échoue sans fournisseur distant configuré', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFetch(() => {
      throw connectionRefused();
    });
    const res = await post(makeApp({ huginn }));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain('Huginn indisponible (offline)');
  });

  it('en mode inprocess (défaut), n’appelle jamais Huginn', async () => {
    const fetchMock = stubFetch(() => huginnResponse({ parsed: localResult }));
    const inprocess = resolveHuginnConfig({ HUGINN_MODE: 'inprocess' });
    expect(inprocess).toBeUndefined();
    const res = await post(makeApp({ provider: MISTRAL, huginn: inprocess }));
    expect(res.status).toBe(200);
    expect((await res.json()).summary).toBe(remoteResult.summary);
    expect(calledUrls(fetchMock)).toEqual(['https://api.mistral.ai/v1/chat/completions']);
    expect(calledUrls(fetchMock).some((url) => url.includes('8800'))).toBe(false);
  });
});
