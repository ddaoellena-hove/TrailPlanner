import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphHopperClient, GraphHopperUnavailableError } from './graphhopper';
import { computeItinerary } from './routing';
import { createApp } from './app';
import { IsochroneResponseSchema, type Place } from '../shared/schema';
import { addPlaceStop } from '../shared/trip';
import { TripStore } from './trip-store';

const GH_URL = 'http://127.0.0.1:8989';
const FROM = { lat: 44, lng: 6 };
const TO = { lat: 44.5, lng: 6.5 };

/** Réponse GraphHopper simulée pour /route. */
function ghRouteResponse() {
  return new Response(
    JSON.stringify({
      paths: [
        {
          distance: 95_000, // 95 km
          time: 3_600_000, // 60 min en ms
          points: {
            coordinates: [
              [FROM.lng, FROM.lat],
              [TO.lng, TO.lat],
            ],
          },
        },
      ],
    }),
    { status: 200 },
  );
}

/** Réponse GraphHopper simulée pour /isochrone. */
function ghIsochroneResponse() {
  return new Response(
    JSON.stringify({
      polygons: [
        {
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [6, 44],
                [6.5, 44],
                [6.5, 44.5],
                [6, 44],
              ],
            ],
          },
          properties: { bucket: 0 },
        },
      ],
    }),
    { status: 200 },
  );
}

function lodging(lat: number, lng: number): Place {
  return { id: crypto.randomUUID(), type: 'lodging', name: 'Lieu', location: { lat, lng } };
}

describe('GraphHopperClient', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('route : traduit la réponse GH en DriveLeg source=graphhopper', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ghRouteResponse()));
    const client = new GraphHopperClient(GH_URL);
    const leg = await client.route({ from: FROM, to: TO });
    expect(leg.source).toBe('graphhopper');
    expect(leg.distanceKm).toBeCloseTo(95);
    expect(leg.durationMin).toBeCloseTo(60);
    expect(leg.geometry.coordinates[0]).toEqual([FROM.lng, FROM.lat]);
  });

  it('isochrone : traduit les polygones GH', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ghIsochroneResponse()));
    const client = new GraphHopperClient(GH_URL);
    const result = await client.isochrone({
      origin: FROM,
      timeLimitMin: 45,
      profile: 'car',
      buckets: 5,
    });
    expect(result.source).toBe('graphhopper');
    expect(result.timeLimitMin).toBe(45);
    expect(result.polygons).toHaveLength(1);
    expect(result.polygons[0]!.bucket).toBe(0);
  });

  it('isAvailable : true si /info répond 200, false sinon', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
    expect(await new GraphHopperClient(GH_URL).isAvailable()).toBe(true);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('refused')));
    expect(await new GraphHopperClient(GH_URL).isAvailable()).toBe(false);
  });

  it('lève GraphHopperUnavailableError si le serveur renvoie une erreur', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('erreur', { status: 500 })));
    const client = new GraphHopperClient(GH_URL);
    await expect(client.route({ from: FROM, to: TO })).rejects.toBeInstanceOf(
      GraphHopperUnavailableError,
    );
  });
});

describe('computeItinerary — GraphHopper en premier, repli ORS/IGN', () => {
  let dir: string;
  let store: TripStore;
  let slug: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'itinera-gh-'));
    store = new TripStore(dir);
    const created = await store.create({
      name: 'Test GH',
      startDate: '2027-07-01',
      endDate: '2027-07-01',
      withDog: false,
    });
    slug = created.slug;
    const trip = addPlaceStop(addPlaceStop(created, 1, lodging(FROM.lat, FROM.lng)), 1, lodging(TO.lat, TO.lng));
    await store.save(trip);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(dir, { recursive: true, force: true });
  });

  it('utilise GraphHopper quand il répond, sans appeler ORS/IGN', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ghRouteResponse());
    vi.stubGlobal('fetch', fetchMock);
    const gh = new GraphHopperClient(GH_URL);
    const { legs } = await computeItinerary(store, slug, {
      graphhopper: gh,
      orsApiKey: 'cle-ors',
    });
    expect(legs.length).toBeGreaterThan(0);
    expect(legs[0]!.source).toBe('graphhopper');
    // Un seul appel fetch : GraphHopper uniquement.
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0]![0])).toContain('/route');
  });

  it('retombe sur ORS si GraphHopper est indisponible', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('GH down')) // GH échoue
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            features: [
              {
                geometry: {
                  type: 'LineString',
                  coordinates: [
                    [FROM.lng, FROM.lat],
                    [TO.lng, TO.lat],
                  ],
                },
                properties: { summary: { distance: 90_000, duration: 5400 } },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);
    const gh = new GraphHopperClient(GH_URL);
    const { legs } = await computeItinerary(store, slug, {
      graphhopper: gh,
      orsApiKey: 'cle-ors',
    });
    expect(legs[0]!.source).toBe('ors');
    expect(fetchMock).toHaveBeenCalledTimes(2); // GH puis ORS
  });

  it('retombe en ligne droite si tout échoue', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('tout down')));
    const gh = new GraphHopperClient(GH_URL);
    const { legs } = await computeItinerary(store, slug, { graphhopper: gh });
    expect(legs[0]!.source).toBe('straight-line-fallback');
  });
});

describe('POST /api/isochrone (V2)', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'itinera-iso-'));
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(dir, { recursive: true, force: true });
  });

  const makeApp = (gh?: GraphHopperClient) =>
    createApp({
      tripsDir: dir,
      graphhopper: gh,
      health: () => ({
        ors: 'missing',
        obsidian: 'missing',
        assistant: 'missing',
        assistantProviders: [],
      }),
    });

  const post = (app: ReturnType<typeof makeApp>, body: unknown) =>
    app.request('http://127.0.0.1:5174/api/isochrone', {
      method: 'POST',
      headers: { host: '127.0.0.1:5174', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('renvoie 503 sans GraphHopper configuré', async () => {
    const res = await post(makeApp(undefined), { origin: FROM, timeLimitMin: 45 });
    expect(res.status).toBe(503);
  });

  it('renvoie 400 sur une requête invalide', async () => {
    const res = await post(makeApp(new GraphHopperClient(GH_URL)), {
      origin: FROM,
      timeLimitMin: 999,
    });
    expect(res.status).toBe(400);
  });

  it('renvoie les polygones GraphHopper', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ghIsochroneResponse()));
    const res = await post(makeApp(new GraphHopperClient(GH_URL)), {
      origin: FROM,
      timeLimitMin: 45,
      profile: 'car',
      buckets: 5,
    });
    expect(res.status).toBe(200);
    const body = IsochroneResponseSchema.parse(await res.json());
    expect(body.source).toBe('graphhopper');
    expect(body.polygons).toHaveLength(1);
  });

  it('renvoie 503 si GraphHopper tombe en panne', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    const res = await post(makeApp(new GraphHopperClient(GH_URL)), {
      origin: FROM,
      timeLimitMin: 45,
    });
    expect(res.status).toBe(503);
  });
});
