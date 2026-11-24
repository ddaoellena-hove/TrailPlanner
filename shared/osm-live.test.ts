import { describe, expect, it } from 'vitest';
import { hikingRelationsQuery, overpassRelationsToTrails } from './osm-live';

const BBOX = { south: 49.0, west: 1.0, north: 49.2, east: 1.3 };

/** Réponse Overpass `out geom` : une relation avec deux ways chaînés + une relation sans géométrie. */
const OVERPASS_FIXTURE = {
  elements: [
    {
      type: 'relation',
      id: 12345,
      tags: { route: 'hiking', name: 'Boucle de la forêt', network: 'lwn', dog: 'yes' },
      members: [
        {
          type: 'way',
          ref: 1,
          role: '',
          tags: { highway: 'path', surface: 'dirt' },
          geometry: [
            { lat: 49.1, lon: 1.1 },
            { lat: 49.105, lon: 1.105 },
            { lat: 49.102, lon: 1.108 },
            { lat: 49.108, lon: 1.102 },
          ],
        },
        {
          type: 'way',
          ref: 2,
          role: '',
          tags: { highway: 'footway' },
          geometry: [
            { lat: 49.108, lon: 1.102 },
            { lat: 49.1, lon: 1.1 },
          ],
        },
        { type: 'node', ref: 99 },
      ],
    },
    {
      type: 'relation',
      id: 999,
      tags: { route: 'hiking' },
      members: [{ type: 'way', ref: 3, role: '', geometry: [{ lat: 49.0, lon: 1.0 }] }],
    },
  ],
};

describe('osm-live (mapping Overpass → CatalogTrail)', () => {
  it('construit la requête QL avec la bbox', () => {
    const q = hikingRelationsQuery(BBOX);
    expect(q).toContain('relation["route"~"^(hiking|foot|walking)$"](49,1,49.2,1.3);');
    expect(q).toContain('out geom;');
  });

  it('mappe une relation en osm_live : tracé chaîné, D+ null (incertitude), nom depuis les tags', () => {
    const trails = overpassRelationsToTrails(OVERPASS_FIXTURE);
    expect(trails).toHaveLength(1);
    const [t] = trails;
    expect(t!.trailId).toBe('osm-live-rel-12345');
    expect(t!.osmRelationId).toBe(12345);
    expect(t!.sourceType).toBe('osm_live');
    expect(t!.name).toBe('Boucle de la forêt');
    expect(t!.kind).toBe('loop');
    expect(t!.elevationGainMeters).toBeNull();
    expect(t!.uncertainties).toContain('ELEVATION_MISSING');
    expect(t!.dogPolicy).toBe('allowed');
    expect(t!.coordinates[0]).toEqual([1.1, 49.1]);
    expect(t!.distanceMeters).toBeGreaterThan(500);
    expect(t!.estimatedDurationMin).toBeGreaterThan(0);
  });

  it('ignore une réponse invalide ou sans géométrie', () => {
    expect(overpassRelationsToTrails({ nope: true })).toEqual([]);
    expect(overpassRelationsToTrails(null)).toEqual([]);
  });
});
