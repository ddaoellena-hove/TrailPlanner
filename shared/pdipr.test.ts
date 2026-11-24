import { describe, expect, it } from 'vitest';
import { pdiprFeatureCollectionToTrails, trailOverlapsBbox } from './pdipr';

const FC = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [1.0, 49.0],
          [1.02, 49.01],
          [1.04, 49.0],
        ],
      },
      properties: { id: 'A1', nom: 'Sentier des douaniers' },
    },
    {
      type: 'Feature',
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [
            [2.0, 48.0],
            [2.01, 48.005],
          ],
          [
            [2.01, 48.005],
            [2.02, 48.0],
          ],
        ],
      },
      properties: { libelle: 'Boucle du port' },
    },
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [1.0, 49.0] },
      properties: {},
    },
  ],
};

describe('pdipr (mapping GeoJSON → CatalogTrail)', () => {
  it('mappe LineString et MultiLineString, marque official + sourceType pdipr, D+ null', () => {
    const trails = pdiprFeatureCollectionToTrails('PDIPR — Côtes-d’Armor (officiel)', FC, { datasetSlug: 'cotes-d-armor' });
    expect(trails).toHaveLength(2);

    const [a, b] = trails;
    expect(a!.trailId).toBe('pdipr-cotes-d-armor-A1');
    expect(a!.sourceType).toBe('pdipr');
    expect(a!.official).toBe(true);
    expect(a!.sourceName).toBe('PDIPR — Côtes-d’Armor (officiel)');
    expect(a!.name).toBe('Sentier des douaniers');
    expect(a!.distanceMeters).toBeGreaterThan(2000);
    expect(a!.elevationGainMeters).toBeNull();
    expect(a!.uncertainties).toContain('ELEVATION_MISSING');
    expect(a!.estimatedDurationMin).toBeGreaterThan(0);
    expect(a!.start).toEqual({ lat: 49.0, lng: 1.0 });

    expect(b!.trailId).toBe('pdipr-cotes-d-armor-2'); // pas d'id → index
    expect(b!.name).toBe('Boucle du port');
    expect(b!.coordinates[0]).toEqual([2.0, 48.0]);
  });

  it('ignore une entrée invalide et filtre hors bornes de longueur', () => {
    expect(pdiprFeatureCollectionToTrails('x', { nope: true })).toEqual([]);
    const tiny = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[1, 49], [1.0001, 49]] },
          properties: {},
        },
      ],
    };
    expect(pdiprFeatureCollectionToTrails('x', tiny)).toEqual([]);
  });

  it('trailOverlapsBbox filtre par bbox du tracé', () => {
    const [t] = pdiprFeatureCollectionToTrails('x', FC, { datasetSlug: 's' });
    expect(trailOverlapsBbox(t!, { west: 0.9, south: 48.9, east: 1.1, north: 49.1 })).toBe(true);
    expect(trailOverlapsBbox(t!, { west: 3, south: 50, east: 4, north: 51 })).toBe(false);
  });
});
