import { cumulativeKm, fastDistanceKm, sampleIndexes, type TrackPoint } from './gpx';
import { buildProfile, nearestPointIndex, type ProfilePoint } from './profile';
import type { LatLng } from './schema';

export type TrailProgress = {
  nearestIndex: number;
  coveredKm: number;
  remainingKm: number;
  totalKm: number;
  progressPct: number;
  offTrackM: number;
};

/** Convertit des coordonnées GeoJSON `[lng, lat]` en points de trace sans altitude. */
export function pointsFromCoordinates(coords: [number, number][]): TrackPoint[] {
  return coords.map(([lng, lat]) => ({ lat, lng, altM: null }));
}

/** Construit un profil altimétrique et de distance échantillonné pour une trace Go. */
export function buildGoProfile(trailId: string, points: TrackPoint[]): ProfilePoint[] {
  if (points.length === 0) return [];
  const distances = cumulativeKm(points);
  const indexes = sampleIndexes(points.length);
  return buildProfile([
    {
      id: trailId,
      stats: {
        profile: indexes.map((index) => ({
          distKm: distances[index]!,
          altM: points[index]!.altM,
          lat: points[index]!.lat,
          lng: points[index]!.lng,
        })),
      },
    },
  ]);
}

/** Calcule la progression GPS et l'écart à la trace par rapport au point le plus proche. */
export function trailProgress(
  points: ProfilePoint[],
  position: LatLng,
): TrailProgress | null {
  if (points.length === 0) return null;
  const nearestIndex = nearestPointIndex(points, position);
  if (nearestIndex < 0) return null;
  const nearest = points[nearestIndex];
  const last = points.at(-1);
  if (!nearest || !last) return null;

  const totalKm = last.distKm;
  const coveredKm = nearest.distKm;
  const remainingKm = Math.max(0, totalKm - coveredKm);
  const progressPct =
    totalKm > 0 ? Math.min(100, Math.max(0, (coveredKm / totalKm) * 100)) : 0;
  const offTrackM = fastDistanceKm(position, { lat: nearest.lat, lng: nearest.lng }) * 1000;

  return {
    nearestIndex,
    coveredKm,
    remainingKm,
    totalKm,
    progressPct,
    offTrackM,
  };
}
