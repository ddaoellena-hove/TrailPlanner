import { describe, expect, it } from 'vitest';
import { OfflinePackSchema } from './schema';

const suggestion = {
  trailId: 'osm-rel-1',
  osmRelationId: 1,
  sourceType: 'osm_relation' as const,
  name: 'Boucle test',
  kind: 'loop' as const,
  distanceMeters: 6800,
  elevationGainMeters: 90,
  elevationLossMeters: 90,
  estimatedDurationMin: 115,
  difficulty: 'easy' as const,
  pavedRatio: 0.08,
  surfaceUnknownRatio: 0.1,
  dogPolicy: 'unknown' as const,
  inReserve: false,
  start: { lat: 45, lng: 6 },
  estimatedDriveMin: 30,
  geometry: {
    type: 'LineString' as const,
    coordinates: [
      [6, 45],
      [6.01, 45.02],
      [6, 45],
    ],
  },
  scores: { total: 0.7, scenic: 0.8, isolation: 0.7, heritage: 0.4, novelty: 0.9, pavedPenalty: 0.1 },
  noveltyStatus: 'new' as const,
  explanation: { positives: ['Calme'], tradeoffs: [], uncertainties: [] },
  provenance: {
    snapshotId: 'test',
    regionName: 'test',
    sources: ['© OpenStreetMap contributors (ODbL)'],
    sourceType: 'osm_relation' as const,
    osmRelationId: 1,
  },
};

describe('V6 — OfflinePackSchema', () => {
  it('valide un pack complet', () => {
    const pack = OfflinePackSchema.parse({
      escapadeId: 'esc-1',
      title: 'Escapade test',
      savedAt: '2026-11-25T10:00:00.000Z',
      gpx: '<?xml version="1.0"?><gpx version="1.1" creator="Itinera"></gpx>',
      suggestion,
      origin: { name: 'Rouen', location: { lat: 49.44, lng: 1.09 } },
    });
    expect(pack.escapadeId).toBe('esc-1');
    expect(pack.suggestion.name).toBe('Boucle test');
  });

  it('rejette un pack sans GPX', () => {
    expect(() =>
      OfflinePackSchema.parse({
        escapadeId: 'esc-1',
        title: 'x',
        savedAt: '2026-11-25T10:00:00.000Z',
        gpx: '',
        suggestion,
        origin: { name: 'Rouen', location: { lat: 49.44, lng: 1.09 } },
      }),
    ).toThrow();
  });

  it('rejette une date invalide', () => {
    expect(() =>
      OfflinePackSchema.parse({
        escapadeId: 'esc-1',
        title: 'x',
        savedAt: 'pas-une-date',
        gpx: '<gpx/>',
        suggestion,
        origin: { name: 'Rouen', location: { lat: 49.44, lng: 1.09 } },
      }),
    ).toThrow();
  });
});
