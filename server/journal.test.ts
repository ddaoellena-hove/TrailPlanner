import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CatalogTrail } from '../shared/discovery';
import { northboundPoints, recordedGpx } from '../shared/recorded-gpx.fixture';
import { ActivitySchema, DiscoveryResponseSchema, EscapadeSchema } from '../shared/schema';
import { createApp } from './app';
import type { CatalogSource } from './catalog-reader';

const baseUrl = 'http://127.0.0.1:5174';
const headers = (extra?: Record<string, string>) => ({
  host: '127.0.0.1:5174',
  ...extra,
});

const ORIGIN = { lat: 45.0, lng: 6.0 };

const trailPoints = northboundPoints(60, { stepSeconds: 90 });
const fakeTrails: CatalogTrail[] = [
  {
    trailId: 'osm-rel-journal',
    osmRelationId: 101,
    sourceType: 'osm_relation',
    name: 'Boucle du Vallon',
    kind: 'loop',
    distanceMeters: 6500,
    elevationGainMeters: 90,
    elevationLossMeters: 90,
    estimatedDurationMin: 110,
    difficulty: 'easy',
    pavedRatio: 0.05,
    surfaceUnknownRatio: 0.1,
    gapKm: 0,
    dogPolicy: 'allowed',
    inReserve: false,
    start: { lat: 45.0, lng: 6.0 },
    scenicAvg: 0.85,
    isolationAvg: 0.8,
    heritageAvg: 0.4,
    uncertainties: [],
    coordinates: trailPoints.map(({ lat, lng }) => [lng, lat] as [number, number]),
  },
];

describe('API Journal (V5) — lien escapade, note/commentaire et nouveauté', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'itinera-journal-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const fakeCatalog: CatalogSource = {
    async load() {
      return {
        meta: { snapshotId: 'journal-test', regionName: 'Test', demSource: 'IGN' },
        trails: fakeTrails,
        places: [],
      };
    },
    async fetchIsochrone() {
      return null;
    },
  };

  it('suggère une escapade, lie la sortie, enregistre note/commentaire et alimente /api/discover', async () => {
    const app = createApp({
      tripsDir: dir,
      catalog: fakeCatalog,
      health: () => ({
        ors: 'missing',
        obsidian: 'missing',
        assistant: 'missing',
        assistantProviders: [],
      }),
    });

    // 1. Découvrir la boucle et enregistrer une escapade
    const discover1 = await app.request(`${baseUrl}/api/discover`, {
      method: 'POST',
      headers: headers({ 'content-type': 'application/json' }),
      body: JSON.stringify({ origin: ORIGIN, minDistanceKm: 1, maxDistanceKm: 20 }),
    });
    const firstBatch = DiscoveryResponseSchema.parse(await discover1.json());
    const suggestion = firstBatch.suggestions[0]!;
    expect(suggestion.noveltyStatus).toBe('new');

    const escRes = await app.request(`${baseUrl}/api/escapades`, {
      method: 'POST',
      headers: headers({ 'content-type': 'application/json' }),
      body: JSON.stringify({
        title: 'Escapade au Vallon',
        origin: { name: 'Départ', location: ORIGIN },
        startTime: '09:00',
        suggestion,
        bonusStop: null,
        bonusDurationMin: 45,
      }),
    });
    expect(escRes.status).toBe(201);
    const escapade = EscapadeSchema.parse(await escRes.json());

    // 2. Importer une sortie enregistrée suivant le même tracé
    const gpx = recordedGpx([trailPoints], {
      name: 'Sortie au Vallon',
      creator: 'AllTrails',
    });
    const form = new FormData();
    form.set('file', new File([gpx], 'vallon.gpx', { type: 'application/gpx+xml' }));
    const actRes = await app.request(`${baseUrl}/api/activities`, {
      method: 'POST',
      headers: headers(),
      body: form,
    });
    expect(actRes.status).toBe(201);
    const activity = ActivitySchema.parse(await actRes.json());

    // 3. Vérifier la proposition d'escapade correspondante
    const sugRes = await app.request(`${baseUrl}/api/activities/${activity.id}/escapade-suggestions`, {
      headers: headers(),
    });
    expect(sugRes.status).toBe(200);
    const suggestions = (await sugRes.json()) as { escapadeId: string; share: number }[];
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]?.escapadeId).toBe(escapade.id);

    // 4. Lier la sortie à l'escapade
    const linkRes = await app.request(`${baseUrl}/api/activities/${activity.id}/escapade-link`, {
      method: 'PUT',
      headers: headers({ 'content-type': 'application/json' }),
      body: JSON.stringify({ escapadeId: escapade.id }),
    });
    expect(linkRes.status).toBe(200);
    const linked = ActivitySchema.parse(await linkRes.json());
    expect(linked.linkedEscapadeId).toBe(escapade.id);

    // 5. Enregistrer une note (2 ★) et un commentaire dans le Journal
    const journalRes = await app.request(`${baseUrl}/api/activities/${activity.id}/journal`, {
      method: 'PUT',
      headers: headers({ 'content-type': 'application/json' }),
      body: JSON.stringify({ rating: 2, notes: 'Trop boueux après la pluie' }),
    });
    expect(journalRes.status).toBe(200);
    const updated = ActivitySchema.parse(await journalRes.json());
    expect(updated.rating).toBe(2);
    expect(updated.notes).toBe('Trop boueux après la pluie');

    // 6. Vérifier que /api/discover reflète la note faible (rejected_before)
    const discover2 = await app.request(`${baseUrl}/api/discover`, {
      method: 'POST',
      headers: headers({ 'content-type': 'application/json' }),
      body: JSON.stringify({ origin: ORIGIN, minDistanceKm: 1, maxDistanceKm: 20 }),
    });
    const secondBatch = DiscoveryResponseSchema.parse(await discover2.json());
    expect(secondBatch.suggestions[0]?.noveltyStatus).toBe('rejected_before');
    expect(secondBatch.suggestions[0]?.scores.novelty).toBe(0.05);
  });
});
