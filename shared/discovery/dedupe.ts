/**
 * Déduplication des itinéraires entre sources (TRAILS-API-PLAN.md §2).
 * Deux tracés sont le même itinéraire si leur distance de Hausdorff est
 * inférieure au seuil ET si leurs longueurs sont à ±20 %.
 * Quand plusieurs sources proposent le même itinéraire, on garde la source
 * la plus prioritaire (officiel > Geotrek > OSM local > OSM live > payant).
 */
import { fastDistanceKm } from '../gpx';
import type { TrailSourceType } from '../schema';
import type { CatalogTrail } from './types';

/** Seuil de Hausdorff, en km : au-delà, ce sont deux itinéraires différents. */
export const HAUSDORFF_MAX_KM = 0.15;
/** Écart de longueur toléré entre deux tracés identiques, en proportion. */
export const LENGTH_TOLERANCE = 0.2;
/** Deux départs à plus de cette distance (km) ne peuvent pas être le même itinéraire. */
export const START_MAX_KM = 2;
/** Nombre maximal de points conservés pour le calcul de similarité. */
const SAMPLE_MAX = 60;

/** Plus le rang est bas, plus la source est prioritaire. */
export function sourcePriority(sourceType: TrailSourceType): number {
  switch (sourceType) {
    case 'pdipr':
      return 0;
    case 'ignrando':
      return 1;
    case 'geotrek':
      return 2;
    case 'osm_relation':
      return 3;
    case 'osm_live':
      return 4;
    case 'outdooractive':
      return 5;
  }
}

/** Échantillonne un tracé à au plus `SAMPLE_MAX` points (dernier conservé). */
function sample(coordinates: [number, number][]): [number, number][] {
  if (coordinates.length <= SAMPLE_MAX) return coordinates;
  const step = (coordinates.length - 1) / (SAMPLE_MAX - 1);
  const out: [number, number][] = [];
  for (let i = 0; i < SAMPLE_MAX; i++) out.push(coordinates[Math.round(i * step)]!);
  return out;
}

/** Distance de Hausdorff (bidirectionnelle) entre deux polylignes, en km. */
export function hausdorffKm(a: [number, number][], b: [number, number][]): number {
  const sa = sample(a);
  const sb = sample(b);
  const directed = (from: [number, number][], to: [number, number][]) => {
    let max = 0;
    for (const [lng, lat] of from) {
      let min = Infinity;
      for (const [lng2, lat2] of to) {
        const d = fastDistanceKm({ lat, lng }, { lat: lat2, lng: lng2 });
        if (d < min) min = d;
      }
      if (min > max) max = min;
    }
    return max;
  };
  return Math.max(directed(sa, sb), directed(sb, sa));
}

/** Vrai si deux itinéraires décrivent le même tracé. */
export function sameTrail(a: CatalogTrail, b: CatalogTrail): boolean {
  if (a.trailId === b.trailId) return true;
  if (fastDistanceKm(a.start, b.start) > START_MAX_KM) return false;
  const maxLen = Math.max(a.distanceMeters, b.distanceMeters);
  if (maxLen > 0 && Math.abs(a.distanceMeters - b.distanceMeters) / maxLen > LENGTH_TOLERANCE) {
    return false;
  }
  return hausdorffKm(a.coordinates, b.coordinates) <= HAUSDORFF_MAX_KM;
}

/**
 * Déduplique une liste d'itinéraires. Parcours linéaire avec pré-filtre par
 * proximité du départ : assez rapide pour quelques milliers d'itinéraires.
 * La source prioritaire est conservée ; en cas d'égalité, le premier arrivé.
 */
export function dedupeTrails(trails: CatalogTrail[]): CatalogTrail[] {
  const kept: CatalogTrail[] = [];
  for (const candidate of trails) {
    const rival = kept.find((k) => sameTrail(k, candidate));
    if (!rival) {
      kept.push(candidate);
    } else if (sourcePriority(candidate.sourceType) < sourcePriority(rival.sourceType)) {
      kept[kept.indexOf(rival)] = candidate;
    }
  }
  return kept;
}
