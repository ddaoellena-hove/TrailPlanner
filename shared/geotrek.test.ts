import { describe, expect, it } from 'vitest';
import {
  geotrekListToTrails,
  geotrekTrekToTrail,
  instanceSlug,
  type GeotrekInstance,
} from './geotrek';

const INSTANCE: GeotrekInstance = { base: 'https://rando.ecrins-parcnational.fr', label: 'Parc national des Écrins' };

const TREK = {
  id: 321,
  name: 'Boucle du lac de Lauvitel',
  route: 'loop',
  duration: 3.5,
  distance: 11200,
  ascent: 480,
  descent: 480,
  difficulty: { id: 3, label: 'Moyen' },
  geometry: {
    type: 'LineString',
    coordinates: [
      [6.1, 44.9, 1900],
      [6.11, 44.905, 1950],
      [6.1, 44.9, 1900],
    ],
  },
};

describe('geotrek (mapping API v2 → CatalogTrail)', () => {
  it('instanceSlug extrait un slug court du host', () => {
    expect(instanceSlug('https://rando.ecrins-parcnational.fr')).toBe('rando-ecrins-parcnational-fr');
    expect(instanceSlug('not a url')).toBe('geotrek');
  });

  it('mappe un trek : id, nom, durée en minutes, D+, géométrie, provenance Geotrek', () => {
    const t = geotrekTrekToTrail(INSTANCE, TREK);
    expect(t).not.toBeNull();
    expect(t!.trailId).toBe('geotrek-rando-ecrins-parcnational-fr-321');
    expect(t!.sourceType).toBe('geotrek');
    expect(t!.sourceName).toBe('Geotrek — Parc national des Écrins');
    expect(t!.name).toBe('Boucle du lac de Lauvitel');
    expect(t!.kind).toBe('loop');
    expect(t!.distanceMeters).toBe(11200);
    expect(t!.elevationGainMeters).toBe(480);
    expect(t!.estimatedDurationMin).toBe(210);
    expect(t!.difficulty).toBe('moderate');
    expect(t!.start).toEqual({ lat: 44.9, lng: 6.1 });
    expect(t!.coordinates[1]).toEqual([6.11, 44.905]);
    expect(t!.uncertainties).toContain('OSM_SURFACE_INCOMPLETE');
  });

  it('calcule distance et durée si absentes, et mappe la difficulté par label', () => {
    const t = geotrekTrekToTrail(INSTANCE, {
      id: 7,
      route: 'one_way',
      difficulty: { id: 5, label: 'Très difficile' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [1.0, 48.0],
          [1.02, 48.01],
        ],
      },
    });
    expect(t).not.toBeNull();
    expect(t!.distanceMeters).toBeGreaterThan(1000);
    expect(t!.estimatedDurationMin).toBeGreaterThan(0);
    expect(t!.kind).toBe('point-to-point');
    expect(t!.difficulty).toBe('hard');
    expect(t!.elevationGainMeters).toBeNull();
  });

  it('accepte le format réel de l’API v2 (name localisé {fr}, route=2, length_2d)', () => {
    const real = {
      id: 995106,
      name: { fr: '10 - Vallon de la Buffe', en: '', it: '' },
      route: 2,
      duration: 2,
      length_2d: 6600,
      ascent: 433,
      descent: 433,
      difficulty: { id: 3, label: { fr: 'Moyen' } },
      geometry: {
        type: 'LineString',
        coordinates: [
          [6.287666, 45.0528516, 1800],
          [6.2875162, 45.0529538, 1800],
        ],
      },
    };
    const t = geotrekTrekToTrail(INSTANCE, real);
    expect(t).not.toBeNull();
    expect(t!.name).toBe('10 - Vallon de la Buffe');
    expect(t!.kind).toBe('loop'); // route = 2
    expect(t!.distanceMeters).toBe(6600); // length_2d
    expect(t!.elevationGainMeters).toBe(433);
    expect(t!.estimatedDurationMin).toBe(120);
    expect(t!.difficulty).toBe('moderate');
  });

  it('API admin (geotrek-admin.*) : difficulty est un simple id numérique', () => {
    const admin = {
      id: 995106,
      name: { fr: '10 - Vallon de la Buffe', en: '', it: '' },
      route: 1,
      length_2d: 14393.1,
      ascent: 900,
      difficulty: 4, // number, pas {id, label}
      geometry: {
        type: 'LineString',
        coordinates: [
          [6.287666, 45.0528516, 1800],
          [6.2875162, 45.0529538, 1800],
        ],
      },
    };
    const t = geotrekTrekToTrail(INSTANCE, admin);
    expect(t).not.toBeNull();
    expect(t!.difficulty).toBe('hard'); // id 4 > 3
    expect(t!.kind).toBe('point-to-point'); // route = 1
    expect(t!.distanceMeters).toBe(14393);
  });

  it('liste paginée : parse results et ignore les entrées sans géométrie', () => {
    const trails = geotrekListToTrails(INSTANCE, {
      count: 2,
      next: null,
      results: [TREK, { id: 8, name: 'sans geom' }, { garbage: true }],
    });
    expect(trails).toHaveLength(1);
    expect(trails[0]!.trailId).toContain('321');
    expect(geotrekListToTrails(INSTANCE, { nope: 1 })).toEqual([]);
  });
});
