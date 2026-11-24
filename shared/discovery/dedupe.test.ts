import { describe, expect, it } from 'vitest';
import type { CatalogTrail } from './types';
import { dedupeTrails, hausdorffKm, sameTrail, sourcePriority } from './dedupe';

function trail(overrides: Partial<CatalogTrail>): CatalogTrail {
  return {
    trailId: 't1',
    osmRelationId: null,
    sourceType: 'osm_relation',
    name: 'Boucle',
    kind: 'loop',
    distanceMeters: 8000,
    elevationGainMeters: 100,
    elevationLossMeters: 100,
    estimatedDurationMin: 130,
    difficulty: 'easy',
    pavedRatio: 0.1,
    surfaceUnknownRatio: 0.2,
    gapKm: 0,
    dogPolicy: 'unknown',
    inReserve: false,
    start: { lat: 49.0, lng: 1.0 },
    scenicAvg: 0.5,
    isolationAvg: 0.5,
    heritageAvg: 0.2,
    uncertainties: [],
    coordinates: [
      [1.0, 49.0],
      [1.01, 49.01],
      [1.0, 49.0],
    ],
    ...overrides,
  };
}

describe('dedupeTrails', () => {
  it('hausdorff : un tracé et lui-même = 0, deux tracés éloignés > seuil', () => {
    const a: [number, number][] = [
      [1.0, 49.0],
      [1.01, 49.01],
    ];
    expect(hausdorffKm(a, a)).toBe(0);
    const far: [number, number][] = [
      [2.0, 50.0],
      [2.01, 50.01],
    ];
    expect(hausdorffKm(a, far)).toBeGreaterThan(100);
  });

  it('sameTrail : même tracé avec léger décalage et longueur ±10 % = même itinéraire', () => {
    const a = trail({ distanceMeters: 8000 });
    const b = trail({
      trailId: 'autre-source',
      sourceType: 'geotrek',
      distanceMeters: 8400,
      coordinates: [
        [1.0005, 49.0005],
        [1.0105, 49.0105],
        [1.0005, 49.0005],
      ],
    });
    expect(sameTrail(a, b)).toBe(true);
  });

  it('sameTrail : longueurs trop différentes = itinéraires différents', () => {
    const a = trail({ distanceMeters: 8000 });
    const b = trail({ trailId: 'x', distanceMeters: 12000 });
    expect(sameTrail(a, b)).toBe(false);
  });

  it('dedupeTrails garde la source prioritaire (geotrek > osm_live) et retire le doublon', () => {
    const live = trail({ trailId: 'osm-live-rel-1', sourceType: 'osm_live', osmRelationId: 1 });
    const geo = trail({ trailId: 'geotrek-pilat-9', sourceType: 'geotrek', osmRelationId: null });
    const distinct = trail({
      trailId: 'osm-rel-99',
      start: { lat: 45.0, lng: 6.0 },
      coordinates: [
        [6.0, 45.0],
        [6.01, 45.01],
        [6.0, 45.0],
      ],
    });
    const result = dedupeTrails([live, geo, distinct]);
    expect(result.map((t) => t.trailId).sort()).toEqual(['geotrek-pilat-9', 'osm-rel-99']);
  });

  it('sourcePriority : officiel < geotrek < osm local < live < payant', () => {
    expect(sourcePriority('pdipr')).toBeLessThan(sourcePriority('geotrek'));
    expect(sourcePriority('geotrek')).toBeLessThan(sourcePriority('osm_relation'));
    expect(sourcePriority('osm_relation')).toBeLessThan(sourcePriority('osm_live'));
    expect(sourcePriority('osm_live')).toBeLessThan(sourcePriority('outdooractive'));
  });
});
