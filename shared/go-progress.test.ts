import { describe, expect, it } from 'vitest';
import { buildGoProfile, pointsFromCoordinates, trailProgress } from './go-progress';
import type { TrackPoint } from './gpx';

/** Trace vers le nord : 0,001° de latitude ≈ 111,2 m par segment. */
function northbound(altitudes: (number | null)[]): TrackPoint[] {
  return altitudes.map((altM, i) => ({ lat: 49.5 + i * 0.001, lng: 1.1, altM }));
}

describe('pointsFromCoordinates', () => {
  it('retourne [] pour un tableau vide', () => {
    expect(pointsFromCoordinates([])).toEqual([]);
  });

  it('convertit des coordonnées [lng, lat] en TrackPoint avec altM null', () => {
    expect(
      pointsFromCoordinates([
        [1.18, 49.51],
        [1.2, 49.52],
      ]),
    ).toEqual([
      { lat: 49.51, lng: 1.18, altM: null },
      { lat: 49.52, lng: 1.2, altM: null },
    ]);
  });
});

describe('buildGoProfile', () => {
  it('retourne [] pour une trace vide', () => {
    expect(buildGoProfile('trail-empty', [])).toEqual([]);
  });

  it('construit un profil 2D sans altitude ni pente', () => {
    const pts = pointsFromCoordinates([
      [1.1, 49.5],
      [1.1, 49.505],
      [1.1, 49.51],
    ]);
    const profile = buildGoProfile('trail-2d', pts);
    expect(profile).toHaveLength(3);
    expect(profile[0]).toMatchObject({
      hikeId: 'trail-2d',
      distKm: 0,
      altM: null,
      slopePct: null,
    });
    expect(profile[1]!.distKm).toBeCloseTo(0.556, 2);
    expect(profile[1]!.altM).toBeNull();
    expect(profile[1]!.slopePct).toBeNull();
    expect(profile[2]!.distKm).toBeCloseTo(1.112, 2);
  });

  it('construit un profil 3D avec altitudes et pentes locales', () => {
    const pts = northbound([100, 111.2, 100]);
    const profile = buildGoProfile('trail-3d', pts);
    expect(profile).toHaveLength(3);
    expect(profile[0]!.altM).toBe(100);
    expect(profile[0]!.slopePct).toBeNull();
    expect(profile[1]!.altM).toBe(111.2);
    expect(profile[1]!.slopePct).toBeCloseTo(10, 0);
    expect(profile[2]!.altM).toBe(100);
    expect(profile[2]!.slopePct).toBeCloseTo(-10, 0);
  });

  it('échantillonne au maximum 500 points pour les longues traces', () => {
    const pts = northbound(Array.from({ length: 1000 }, (_, i) => 100 + i));
    const profile = buildGoProfile('trail-long', pts);
    expect(profile).toHaveLength(500);
    expect(profile[0]!.distKm).toBe(0);
    expect(profile.at(-1)!.altM).toBe(1099);
  });
});

describe('trailProgress', () => {
  it('retourne null pour un profil vide', () => {
    expect(trailProgress([], { lat: 49.5, lng: 1.1 })).toBeNull();
  });

  it('calcule la progression au départ, à mi-parcours et à l’arrivée', () => {
    const pts = northbound([100, 110, 120, 130, 140]);
    const profile = buildGoProfile('trail-prog', pts);
    const totalKm = profile.at(-1)!.distKm;

    const atStart = trailProgress(profile, { lat: 49.5, lng: 1.1 });
    expect(atStart).not.toBeNull();
    expect(atStart!.nearestIndex).toBe(0);
    expect(atStart!.coveredKm).toBe(0);
    expect(atStart!.remainingKm).toBeCloseTo(totalKm, 5);
    expect(atStart!.progressPct).toBe(0);
    expect(atStart!.offTrackM).toBeCloseTo(0, 2);

    const atMid = trailProgress(profile, { lat: 49.502, lng: 1.1 });
    expect(atMid!.nearestIndex).toBe(2);
    expect(atMid!.coveredKm).toBeCloseTo(totalKm / 2, 3);
    expect(atMid!.remainingKm).toBeCloseTo(totalKm / 2, 3);
    expect(atMid!.progressPct).toBeCloseTo(50, 0);
    expect(atMid!.offTrackM).toBeCloseTo(0, 2);

    const atEnd = trailProgress(profile, { lat: 49.504, lng: 1.1 });
    expect(atEnd!.nearestIndex).toBe(4);
    expect(atEnd!.coveredKm).toBeCloseTo(totalKm, 5);
    expect(atEnd!.remainingKm).toBe(0);
    expect(atEnd!.progressPct).toBe(100);
    expect(atEnd!.offTrackM).toBeCloseTo(0, 2);
  });

  it('gère une trace à point unique sans division par zéro', () => {
    const profile = buildGoProfile('single', [{ lat: 49.5, lng: 1.1, altM: 50 }]);
    const prog = trailProgress(profile, { lat: 49.5, lng: 1.1 });
    expect(prog).toEqual({
      nearestIndex: 0,
      coveredKm: 0,
      remainingKm: 0,
      totalKm: 0,
      progressPct: 0,
      offTrackM: 0,
    });
  });

  it('calcule la distance hors-trace offTrackM', () => {
    const pts = northbound([100, 110, 120]);
    const profile = buildGoProfile('trail-off', pts);
    // Décalage d'environ 0,002° à l'est à latitude 49,5° (~144 m).
    const prog = trailProgress(profile, { lat: 49.501, lng: 1.102 });
    expect(prog).not.toBeNull();
    expect(prog!.nearestIndex).toBe(1);
    expect(prog!.offTrackM).toBeGreaterThan(120);
    expect(prog!.offTrackM).toBeLessThan(170);
  });
});
