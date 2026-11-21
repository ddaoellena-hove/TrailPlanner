import { describe, expect, it } from 'vitest';
import { suggestEscapades } from './activity';
import { assessNovelty } from './discovery';
import { paceComparison, suggestPace } from './library';
import { DEFAULT_SETTINGS, type Escapade } from './schema';

const sampleEscapade: Pick<Escapade, 'id' | 'suggestion'> = {
  id: '11111111-1111-4111-8111-111111111111',
  suggestion: {
    trailId: 'osm-rel-50',
    osmRelationId: 50,
    sourceType: 'osm_relation',
    name: 'Boucle du Belvédère',
    kind: 'loop',
    distanceMeters: 6800,
    elevationGainMeters: 120,
    elevationLossMeters: 120,
    estimatedDurationMin: 120,
    difficulty: 'easy',
    pavedRatio: 0.1,
    surfaceUnknownRatio: 0.05,
    dogPolicy: 'allowed',
    inReserve: false,
    start: { lat: 49.45, lng: 1.1 },
    estimatedDriveMin: 18,
    geometry: {
      type: 'LineString',
      coordinates: [
        [1.1, 49.45],
        [1.1, 49.46],
        [1.1, 49.47],
      ],
    },
    scores: {
      total: 0.8,
      scenic: 0.8,
      isolation: 0.7,
      heritage: 0.4,
      novelty: 1,
      pavedPenalty: 0.04,
    },
    noveltyStatus: 'new',
    explanation: { positives: [], tradeoffs: [], uncertainties: [] },
    provenance: {
      snapshotId: 'test',
      regionName: 'Normandie',
      sources: ['OSM'],
      sourceType: 'osm_relation',
      osmRelationId: 50,
    },
  },
};

describe('Journal (V5) — suggestions d’escapade, rythme et nouveauté', () => {
  it('propose une escapade quand la trace enregistrée la recouvre à >= 70 %', () => {
    const activity = {
      linkedEscapadeId: null,
      profile: [
        { distKm: 0, altM: 100, lat: 49.45, lng: 1.1 },
        { distKm: 1.1, altM: 120, lat: 49.46, lng: 1.1 },
        { distKm: 2.2, altM: 110, lat: 49.47, lng: 1.1 },
      ],
    };
    const suggestions = suggestEscapades(activity, [sampleEscapade]);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]?.escapadeId).toBe(sampleEscapade.id);
    expect(suggestions[0]?.share).toBe(1);

    // Une fois liée, elle n'est plus reproposée.
    expect(
      suggestEscapades({ ...activity, linkedEscapadeId: sampleEscapade.id }, [sampleEscapade]),
    ).toEqual([]);
  });

  it('intègre les sorties liées à une escapade dans la comparaison et l’ajustement du rythme', () => {
    const activities = [
      { linkedRouteId: null, linkedEscapadeId: sampleEscapade.id, durationSeconds: 150 * 60 },
      { linkedRouteId: null, linkedEscapadeId: sampleEscapade.id, durationSeconds: 144 * 60 },
      { linkedRouteId: null, linkedEscapadeId: sampleEscapade.id, durationSeconds: 156 * 60 },
    ];
    const comparison = paceComparison([], activities, [sampleEscapade]);
    expect(comparison).toEqual({ ratio: 1.25, outingCount: 3 });

    const nextPace = suggestPace(DEFAULT_SETTINGS.pace, comparison);
    expect(nextPace?.breakFactor).toBe(1.25);
  });

  it('alimente la nouveauté via le lien escapade et la note de sortie (1–2 ★ vs 4–5 ★)', () => {
    const trail = {
      trailId: 'osm-rel-50',
      start: { lat: 49.45, lng: 1.1 },
      distanceMeters: 6800,
      coordinates: sampleEscapade.suggestion.geometry.coordinates,
    };
    const farActivity = {
      start: { lat: 43.0, lng: 3.0 }, // éloigné géométriquement, mais lié à l'escapade !
      distanceMeters: 5000,
      profile: [],
      linkedEscapadeId: sampleEscapade.id,
    };

    // Lien explicite sans note -> done_before (0.15)
    expect(
      assessNovelty(trail, [{ ...farActivity, rating: null }], [], [sampleEscapade]),
    ).toEqual({ score: 0.15, status: 'done_before' });

    // Note faible (2 ★) -> rejected_before (0.05)
    expect(
      assessNovelty(trail, [{ ...farActivity, rating: 2 }], [], [sampleEscapade]),
    ).toEqual({ score: 0.05, status: 'rejected_before' });

    // Note élevée (5 ★) -> done_before mais pénalité adoucie (0.3)
    expect(
      assessNovelty(trail, [{ ...farActivity, rating: 5 }], [], [sampleEscapade]),
    ).toEqual({ score: 0.3, status: 'done_before' });
  });
});
