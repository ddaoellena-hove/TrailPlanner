/**
 * Source « live » : relations OSM d'itinéraires pédestres dans la bbox de la
 * requête, via Overpass (TRAILS-API-PLAN.md, phase 1). Cache disque 7 jours.
 * Toute panne réseau renvoie [] : la découverte continue avec les autres sources.
 */
import { hikingRelationsQuery, overpassRelationsToTrails } from '../shared/osm-live';
import type { BBox, CatalogTrail } from '../shared/discovery/types';
import { cacheKey, readCache, writeCache } from './http-cache';

const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const USER_AGENT = 'Itinera/0.1 (outil local personnel)';
const TIMEOUT_MS = 12_000;
/** 12 h : on recache aussi les réponses vides pour ne pas re-frapper Overpass à chaque requête. */
const FRESH_MS = 12 * 60 * 60 * 1000;
/** Garde-fou : on ne mappe pas plus de N relations par requête. */
const MAX_RELATIONS = 150;

type FetchLike = typeof fetch;

/** Bbox arrondie pour la clé de cache (≈ 1 km à l'équateur). */
function bboxKey(bbox: BBox): string {
  return [bbox.south, bbox.west, bbox.north, bbox.east].map((v) => v.toFixed(2)).join(',');
}

/** Relations pédestres OSM de la bbox, en cache ou via Overpass. */
export async function fetchLiveHikingTrails(
  bbox: BBox,
  cacheDir: string,
  fetchImpl: FetchLike = fetch,
): Promise<CatalogTrail[]> {
  const key = cacheKey('osm-live', bboxKey(bbox));
  const cached = await readCache<CatalogTrail[]>(cacheDir, key, FRESH_MS);
  if (cached) return cached;

  const query = hikingRelationsQuery(bbox);
  for (const url of OVERPASS_URLS) {
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': USER_AGENT },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) continue;
      const payload: unknown = await response.json();
      let trails = overpassRelationsToTrails(payload);
      if (trails.length > MAX_RELATIONS) trails = trails.slice(0, MAX_RELATIONS);
      await writeCache(cacheDir, key, trails);
      return trails;
    } catch {
      continue; // serveur Overpass suivant
    }
  }
  return [];
}
