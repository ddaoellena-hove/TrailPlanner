import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogTrail, DiscoveryZone } from '../shared/discovery/types';
import {
  CompositeCatalogSource,
  GeotrekCatalogSource,
  OsmLiveCatalogSource,
  PdiprCatalogSource,
  type CatalogSource,
} from './catalog-reader';

const ZONE: DiscoveryZone = { bbox: { south: 49.0, west: 1.0, north: 49.2, east: 1.3 } };

const OVERPASS_FIXTURE = {
  elements: [
    {
      type: 'relation',
      id: 12345,
      tags: { route: 'hiking', name: 'Boucle test', dog: 'yes' },
      members: [
        {
          type: 'way',
          ref: 1,
          role: '',
          tags: { highway: 'path' },
          geometry: [
            { lat: 49.1, lon: 1.1 },
            { lat: 49.105, lon: 1.105 },
            { lat: 49.1, lon: 1.1 },
          ],
        },
      ],
    },
  ],
};

const GEOTREK_FIXTURE = {
  count: 1,
  next: null,
  results: [
    {
      id: 321,
      name: 'Boucle Geotrek',
      route: 'loop',
      duration: 2,
      distance: 6000,
      ascent: 200,
      descent: 200,
      difficulty: { id: 2, label: 'Facile' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [1.15, 49.15, 300],
          [1.16, 49.155, 350],
          [1.15, 49.15, 300],
        ],
      },
    },
  ],
};

/** Fausse source locale (simule le DuckDB) avec un itinéraire identique à la relation live 12345. */
function fakeLocalCatalog(): CatalogSource {
  const sameAsLive: CatalogTrail = {
    trailId: 'osm-rel-12345',
    osmRelationId: 12345,
    sourceType: 'osm_relation',
    name: 'Boucle test (locale)',
    kind: 'loop',
    distanceMeters: 1500,
    elevationGainMeters: 10,
    elevationLossMeters: 10,
    estimatedDurationMin: 20,
    difficulty: 'easy',
    pavedRatio: 0,
    surfaceUnknownRatio: 0.1,
    gapKm: 0,
    dogPolicy: 'allowed',
    inReserve: false,
    start: { lat: 49.1, lng: 1.1 },
    scenicAvg: 0.6,
    isolationAvg: 0.6,
    heritageAvg: 0.1,
    uncertainties: [],
    coordinates: [
      [1.1, 49.1],
      [1.105, 49.105],
      [1.1, 49.1],
    ],
  };
  return {
    load: async () => ({
      meta: { snapshotId: 'local-test', regionName: 'test', demSource: 'IGN' },
      trails: [sameAsLive],
    }),
    fetchIsochrone: async () => null,
  };
}

describe('sources de catalogue externes + composite', () => {
  let cacheDir: string;

  beforeEach(async () => {
    cacheDir = await mkdtemp(path.join(tmpdir(), 'itinera-cache-'));
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(cacheDir, { recursive: true, force: true });
  });

  it('OsmLiveCatalogSource mappe la réponse Overpass (fetch mocké) et met en cache', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(OVERPASS_FIXTURE), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const source = new OsmLiveCatalogSource(cacheDir);
    const loaded = await source.load(ZONE);
    expect(loaded).not.toBeNull();
    expect(loaded!.trails).toHaveLength(1);
    expect(loaded!.trails[0]!.sourceType).toBe('osm_live');
    expect(loaded!.trails[0]!.trailId).toBe('osm-live-rel-12345');

    // 2e appel : servi par le cache (pas de nouvel appel fetch)
    const again = await source.load(ZONE);
    expect(again!.trails).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // sans zone → null
    expect(await source.load()).toBeNull();
  });

  it('OsmLiveCatalogSource renvoie [] si Overpass est down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('err', { status: 500 })));
    const source = new OsmLiveCatalogSource(cacheDir);
    expect((await source.load(ZONE))!.trails).toEqual([]);
  });

  it('GeotrekCatalogSource mappe la liste paginée de l’API v2', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      expect(url).toContain('/api/v2/trek/?bbox=1,49,1.3,49.2');
      return new Response(JSON.stringify(GEOTREK_FIXTURE), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const source = new GeotrekCatalogSource(
      [{ base: 'https://rando.example.fr', label: 'Exemple' }],
      cacheDir,
    );
    const loaded = await source.load(ZONE);
    expect(loaded!.trails).toHaveLength(1);
    const t = loaded!.trails[0]!;
    expect(t.sourceType).toBe('geotrek');
    expect(t.sourceName).toBe('Geotrek — Exemple');
    expect(t.name).toBe('Boucle Geotrek');
    expect(t.estimatedDurationMin).toBe(120);
  });

  it('PdiprCatalogSource interroge data.gouv.fr et mappe les ressources GeoJSON intersectant la zone', async () => {
    const searchPayload = [
      {
        title: 'PDIPR du département test',
        slug: 'pdip-test',
        spatial: { type: 'Polygon', coordinates: [[[0.9, 48.9], [1.4, 48.9], [1.4, 49.3], [0.9, 49.3], [0.9, 48.9]]] },
        resources: [{ url: 'https://exemple.fr/pdipr.geojson', format: 'geojson' }],
      },
      {
        title: 'PDIPR ailleurs',
        slug: 'pdip-loin',
        spatial: { type: 'Polygon', coordinates: [[[5, 44], [6, 44], [6, 45], [5, 45], [5, 44]]] },
        resources: [{ url: 'https://exemple.fr/loin.geojson', format: 'geojson' }],
      },
    ];
    const geojson = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [[1.0, 49.0], [1.02, 49.01], [1.04, 49.0]],
          },
          properties: { id: 'P1', nom: 'Sentier officiel' },
        },
      ],
    };
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('data.gouv.fr/api')) return new Response(JSON.stringify(searchPayload), { status: 200 });
      if (url.includes('pdipr.geojson')) return new Response(JSON.stringify(geojson), { status: 200 });
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const source = new PdiprCatalogSource(cacheDir);
    const loaded = await source.load(ZONE);
    expect(loaded).not.toBeNull();
    expect(loaded!.trails).toHaveLength(1);
    const t = loaded!.trails[0]!;
    expect(t.sourceType).toBe('pdipr');
    expect(t.official).toBe(true);
    expect(t.name).toBe('Sentier officiel');
    expect(t.sourceName).toContain('PDIPR');
    // le dataset « ailleurs » (spatial disjoint) n'est jamais téléchargé
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes('loin.geojson'))).toBe(false);
  });

  it('CompositeCatalogSource déduplique : le local (osm_relation) gagne sur le live', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(OVERPASS_FIXTURE), { status: 200 })),
    );
    const composite = new CompositeCatalogSource([
      fakeLocalCatalog(),
      new OsmLiveCatalogSource(cacheDir),
    ]);
    const loaded = await composite.load(ZONE);
    expect(loaded!.meta.snapshotId).toBe('local-test');
    // le doublon live est écarté, le local est conservé
    expect(loaded!.trails).toHaveLength(1);
    expect(loaded!.trails[0]!.sourceType).toBe('osm_relation');
    expect(loaded!.trails[0]!.trailId).toBe('osm-rel-12345');
  });
});
