import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Hike, type NewTrip, type Trip } from '../shared/schema';
import { addHikeStop, generateDays } from '../shared/trip';
import { createApp } from './app';
import { type AssistantEvent, runAssistantTurn } from './assistant';
import { HuginnConversation, huginnProvider, selectAssistants } from './assistant-huginn';
import { type AssistantProvider, SYSTEM_PROMPT } from './assistant-provider';
import { type HuginnConfig, resolveHuginnConfig } from './huginn';

const HUGINN_URL = 'http://127.0.0.1:8800/v1/llm';
const SECRET = 'Rééquilibre le J1 avec mon secret';
const CONTEXT = '{"name":"Voyage privé"}';

const hike: Hike = {
  id: randomUUID(),
  name: 'Col',
  gpxFile: 'gpx/x.gpx',
  kind: 'loop',
  stats: {
    distanceKm: 8,
    elevationGainM: 400,
    elevationLossM: 400,
    maxAltitudeM: null,
    minAltitudeM: null,
    estimatedDurationMin: 120,
    profile: [],
  },
  start: { lat: 45, lng: 6 },
  end: { lat: 45, lng: 6 },
  dogPolicy: 'allowed',
};

const trip = addHikeStop(
  {
    schemaVersion: 1,
    id: randomUUID(),
    slug: 'test',
    name: 'Test',
    startDate: '2027-07-01',
    endDate: '2027-07-02',
    travelers: { withDog: false },
    hikes: [],
    places: [],
    days: generateDays('2027-07-01', '2027-07-02'),
    createdAt: '2026-11-02T10:00:00.000Z',
    updatedAt: '2026-11-02T10:00:00.000Z',
  } satisfies Trip,
  1,
  hike,
);
const stopId = trip.days[0]!.stops[0]!.id;
const move = { op: 'move_stop', stopId, dayIndex: 2, position: 0 };

const thinking = { type: 'thinking', thinking: 'Le J1 est chargé.', signature: 'sig-abc' };
const toolUse = (name: string, input: unknown, id = 'toolu_01') => ({
  type: 'tool_use',
  id,
  name,
  input,
});

type Turn = {
  deltas?: string[];
  content: unknown[];
  finish_reason: string;
  cost_usd?: number;
};

const doneEvent = ({ content, finish_reason, cost_usd = 0.01 }: Turn) => ({
  type: 'done',
  response: {
    model: 'qwen3-8b',
    revision: 'claude-opus-5-5',
    backend: 'remote',
    licence_class: 'open',
    routed: 'anthropic',
    queued_ms: 0,
    run_ms: 1200,
    output: {
      text: '',
      parsed: null,
      content,
      finish_reason,
      tokens_in: 1000,
      tokens_out: 100,
      cache_read_tokens: 500,
      cache_write_tokens: 200,
      provider_model: 'claude-opus-5-5',
      cost_usd,
    },
  },
});

/** Flux SSE découpé en petits morceaux, pour éprouver le découpage des événements. */
function sse(events: unknown[]): Response {
  const text = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
      controller.close();
    },
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

const turn = (reply: Turn) =>
  sse([...(reply.deltas ?? []).map((text) => ({ type: 'delta', text })), doneEvent(reply)]);

const httpError = (status: number, code: string) =>
  new Response(JSON.stringify({ code, message: `détail ${SECRET}` }), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/** Connexion refusée, telle que la lève le fetch de Node. */
const connectionRefused = () =>
  Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8800'), {
      code: 'ECONNREFUSED',
    }),
  });

type Sent = { url: string; headers: Headers; body: Record<string, unknown> & { input: Input } };
type Input = {
  messages: { role: string; content: unknown }[];
  tools: Record<string, unknown>[];
  [key: string]: unknown;
};

function stubFetch(replies: (Response | Error)[]) {
  const sent: Sent[] = [];
  const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
    sent.push({
      url: String(url),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Sent['body'],
    });
    const reply = replies.shift();
    if (!reply) throw new Error('plus de réponse');
    if (reply instanceof Error) throw reply;
    return reply;
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, sent };
}

describe('assistant par Huginn (lot H3b)', () => {
  let dir: string;
  let config: HuginnConfig;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'itinera-assistant-huginn-'));
    const tokenFile = path.join(dir, 'itinera');
    await writeFile(tokenFile, 'jeton-de-test\n');
    config = { baseUrl: 'http://127.0.0.1:8800', tokenFile };
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  async function collect(conversation = new HuginnConversation(config)) {
    const events: AssistantEvent[] = [];
    for await (const event of runAssistantTurn({
      provider: huginnProvider(config),
      conversation,
      trip,
      context: CONTEXT,
      message: SECRET,
      routeCache: {},
      settings: DEFAULT_SETTINGS,
    })) {
      events.push(event);
    }
    return { events, history: conversation.history };
  }

  it('envoie l’enveloppe trip_assistant avec le jeton, et relaie le texte au fil de l’eau', async () => {
    const { sent } = stubFetch([
      turn({
        deltas: ['Bon', 'jour.'],
        content: [{ type: 'text', text: 'Bonjour.' }],
        finish_reason: 'end_turn',
      }),
    ]);

    const { events } = await collect();

    expect(events.filter(({ type }) => type === 'text')).toEqual([
      { type: 'text', text: 'Bon' },
      { type: 'text', text: 'jour.' },
    ]);
    expect(events.at(-1)?.type).toBe('done');
    expect(sent).toHaveLength(1);
    const [request] = sent;
    expect(request!.url).toBe(HUGINN_URL);
    expect(request!.headers.get('authorization')).toBe('Bearer jeton-de-test');
    expect(request!.headers.get('content-type')).toBe('application/json');
    const { input, ...envelope } = request!.body;
    expect(envelope).toEqual({
      app: 'itinera',
      class: 'interactive',
      privacy: 'personal_consented',
      model: 'qwen3-8b',
    });
    expect(input).toMatchObject({
      tool_choice: 'auto',
      effort: 'medium',
      cache: true,
      max_tokens: 16_000,
      feature: 'trip_assistant',
      stream: true,
    });
    expect(Object.keys(input).sort()).toEqual(
      ['cache', 'effort', 'feature', 'max_tokens', 'messages', 'stream', 'tool_choice', 'tools'],
    );
    expect(input.messages).toEqual([
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: `<voyage>${CONTEXT}</voyage>\n\n${SECRET}` },
    ]);
  });

  it('ne garde que name, description et input_schema dans les outils', async () => {
    const { sent } = stubFetch([turn({ content: [{ type: 'text', text: 'Ok' }], finish_reason: 'end_turn' })]);
    await collect();
    const { tools } = sent[0]!.body.input;
    expect(tools.map(({ name }) => name)).toEqual(['simulate_changes', 'propose_changes']);
    for (const tool of tools) {
      expect(Object.keys(tool).sort()).toEqual(['description', 'input_schema', 'name']);
    }
    expect(JSON.stringify(tools)).not.toContain('eager_input_streaming');
    expect(JSON.stringify(tools)).not.toContain('$schema');
  });

  it('simule puis propose en deux allers-retours, réflexion conservée telle quelle', async () => {
    const before = JSON.stringify(trip);
    const first = [thinking, toolUse('simulate_changes', { ops: [move] })];
    const second = [
      { type: 'redacted_thinking', data: 'opaque' },
      toolUse('propose_changes', { summary: 'Déplacer.', ops: [move] }, 'toolu_02'),
    ];
    const { sent } = stubFetch([
      turn({ content: first, finish_reason: 'tool_use', cost_usd: 0.02 }),
      turn({ content: second, finish_reason: 'tool_use', cost_usd: 0.03 }),
    ]);

    const { events, history } = await collect();

    expect(events.find((event) => event.type === 'proposal')).toMatchObject({
      proposal: { summary: 'Déplacer.', descriptions: ['Déplacer Col au J2'], basedOn: trip.updatedAt },
    });
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(trip)).toBe(before);

    const messages = sent[1]!.body.input.messages;
    expect(messages).toHaveLength(4);
    expect(messages[2]).toEqual({ role: 'assistant', content: first });
    expect(messages[3]).toMatchObject({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_01', is_error: false }],
    });
    const result = (messages[3]!.content as { content: unknown }[])[0]!.content;
    expect(typeof result).toBe('string');

    expect(history.at(-2)).toEqual({ role: 'assistant', content: second });
    expect(history.at(-1)).toMatchObject({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_02', is_error: false }],
    });
    // Coût et tokens viennent de Huginn, cache compris, cumulés sur les deux allers-retours.
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      usage: { inputTokens: 3400, outputTokens: 200, cacheReadTokens: 1000 },
    });
    const done = events.at(-1) as Extract<AssistantEvent, { type: 'done' }>;
    expect(done.usage.costUsd).toBeCloseTo(0.05);
  });

  it('retire les champs inconnus des blocs reçus avant de les renvoyer (Huginn est strict)', async () => {
    const { sent } = stubFetch([
      turn({
        content: [{ type: 'text', text: 'Oui.', citations: null }],
        finish_reason: 'end_turn',
      }),
      turn({ content: [{ type: 'text', text: 'Encore.' }], finish_reason: 'end_turn' }),
    ]);
    const conversation = new HuginnConversation(config);
    await collect(conversation);
    await collect(conversation);
    expect(sent[1]!.body.input.messages[2]).toEqual({
      role: 'assistant',
      content: [{ type: 'text', text: 'Oui.' }],
    });
    expect(sent[1]!.body.input.messages).toHaveLength(4);
  });

  it('n’exécute aucun outil sur un refus ou une réponse tronquée', async () => {
    for (const finish_reason of ['refusal', 'max_tokens']) {
      const { sent } = stubFetch([
        turn({ content: [toolUse('propose_changes', { summary: 'X', ops: [move] })], finish_reason }),
      ]);
      const { events } = await collect();
      expect(events.some(({ type }) => type === 'proposal')).toBe(false);
      expect(events.some(({ type }) => type === 'error')).toBe(true);
      expect(sent).toHaveLength(1);
    }
  });

  it('termine le tour sur pause_turn sans appel d’outil', async () => {
    const { sent } = stubFetch([
      turn({ content: [{ type: 'text', text: 'Pause' }], finish_reason: 'pause_turn' }),
    ]);
    const { events } = await collect();
    expect(sent).toHaveLength(1);
    expect(events.map(({ type }) => type)).toEqual(['done']);
  });

  it.each([
    ['429 plafond mensuel', () => httpError(429, 'budget_cap_reached'), 'Plafond mensuel'],
    ['503 Claude indisponible', () => httpError(503, 'remote_unavailable'), 'huginn.anthropic'],
    [
      'erreur dans le flux SSE',
      () =>
        sse([
          { type: 'error', error: { code: 'remote_unavailable', message: `x ${SECRET}` } },
        ]),
      'huginn.anthropic',
    ],
    ['403 confidentialité', () => httpError(403, 'privacy_violation'), 'trip_assistant'],
    [
      'phrase de Huginn (lot H5d)',
      () =>
        new Response(
          JSON.stringify({ code: 'overloaded', message: 'x', user_message: 'Huginn : file pleine.' }),
          { status: 503, headers: { 'content-type': 'application/json' } },
        ),
      'Huginn : file pleine.',
    ],
    ['Huginn arrêté', connectionRefused, 'ne répond pas'],
    ['flux coupé avant done', () => sse([{ type: 'delta', text: 'Bon' }]), 'Assistant indisponible'],
  ])('explique en français : %s, sans journaliser de contenu', async (_, reply, expected) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sent } = stubFetch([reply()]);

    const { events } = await collect();

    expect(sent).toHaveLength(1);
    const error = events.find((event) => event.type === 'error');
    expect(error).toBeDefined();
    expect((error as { message: string }).message).toContain(expected);
    expect((error as { message: string }).message).not.toContain(SECRET);
    expect(events.at(-1)?.type).toBe('done');
    const logged = JSON.stringify(warn.mock.calls.map((args) => args.map(String)));
    expect(logged).not.toContain(SECRET);
    expect(logged).not.toContain('Voyage privé');
    expect(logged).not.toContain('jeton-de-test');
  });

  it('n’appelle pas Huginn sans jeton client', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { fetchMock } = stubFetch([]);
    const missing = { ...config, tokenFile: path.join(dir, 'absent') };
    const events: AssistantEvent[] = [];
    for await (const event of runAssistantTurn({
      provider: huginnProvider(missing),
      conversation: new HuginnConversation(missing),
      trip,
      context: CONTEXT,
      message: SECRET,
      routeCache: {},
      settings: DEFAULT_SETTINGS,
    })) {
      events.push(event);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(events[0]).toMatchObject({ type: 'error', message: expect.stringContaining('huginn token create itinera') });
  });
});

describe('choix du fournisseur selon HUGINN_MODE', () => {
  const direct = (): AssistantProvider => ({
    id: 'anthropic',
    describeError: () => 'panne',
    start: () => ({
      addUserMessage: () => {},
      addToolResults: () => {},
      async *complete() {
        yield 'Direct';
        return {
          stop: 'end' as const,
          toolCalls: [],
          usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, costUsd: null },
        };
      },
    }),
  });

  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'itinera-assistant-mode-'));
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(dir, { recursive: true, force: true });
  });

  const newTrip: NewTrip = {
    name: 'Mode',
    startDate: '2027-07-01',
    endDate: '2027-07-02',
    withDog: false,
  };

  async function talk(assistants: AssistantProvider[]) {
    const app = createApp({
      tripsDir: dir,
      assistants,
      health: () => ({
        ors: 'missing',
        obsidian: 'missing',
        assistant: 'configured',
        assistantProviders: assistants.map(({ id }) => id),
      }),
    });
    const call = (route: string, init: RequestInit) =>
      app.request(`http://127.0.0.1:5174${route}`, {
        ...init,
        headers: { host: '127.0.0.1:5174', 'content-type': 'application/json' },
      });
    // Préférence enregistrée pour un fournisseur direct : ignorée en mode huginn.
    await call('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ ...DEFAULT_SETTINGS, assistantProvider: 'anthropic' }),
    });
    const { slug } = (await (
      await call('/api/trips', { method: 'POST', body: JSON.stringify(newTrip) })
    ).json()) as Trip;
    const response = await call(`/api/trips/${slug}/assistant`, {
      method: 'POST',
      body: JSON.stringify({ conversationId: 'c', message: 'bonjour' }),
    });
    return (await response.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as AssistantEvent);
  }

  /** Enregistre toutes les URL appelées ; seule Huginn reçoit une réponse SSE. */
  function recordFetch() {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async (url) => {
        urls.push(String(url));
        if (String(url) === HUGINN_URL) {
          return turn({
            deltas: ['Via Huginn'],
            content: [{ type: 'text', text: 'Via Huginn' }],
            finish_reason: 'end_turn',
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );
    return urls;
  }

  it('inprocess : fournisseurs directs inchangés, Huginn jamais contacté', async () => {
    const urls = recordFetch();
    for (const vars of [{}, { HUGINN_MODE: 'inprocess' }]) {
      const assistants = selectAssistants(resolveHuginnConfig(vars, dir), () => [direct()]);
      expect(assistants.map(({ id }) => id)).toEqual(['anthropic']);
      const events = await talk(assistants);
      expect(events[0]).toEqual({ type: 'text', text: 'Direct' });
    }
    expect(urls.filter((url) => url.startsWith('http://127.0.0.1:8800'))).toEqual([]);
  });

  it('huginn : Huginn seul, sans construire ni utiliser les fournisseurs directs', async () => {
    await writeFile(path.join(dir, 'token'), 'jeton-de-test');
    const urls = recordFetch();
    const builder = vi.fn(() => [direct()]);
    const config = { ...resolveHuginnConfig({ HUGINN_MODE: 'huginn' }, dir)!, tokenFile: path.join(dir, 'token') };

    const assistants = selectAssistants(config, builder);

    expect(builder).not.toHaveBeenCalled();
    expect(assistants.map(({ id }) => id)).toEqual(['huginn']);
    const events = await talk(assistants);
    expect(events.map(({ type }) => type)).toEqual(['text', 'done']);
    expect(events[0]).toEqual({ type: 'text', text: 'Via Huginn' });
    expect(urls).toEqual([HUGINN_URL]);
  });
});
