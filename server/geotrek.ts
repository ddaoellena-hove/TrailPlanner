/**
 * Client Geotrek-admin API v2 (TRAILS-API-PLAN.md, phase 2) : liste paginée
 * des treks d'une instance dans la bbox de la requête. Cache disque 24 h,
 * timeout 8 s, une instance en panne ne bloque pas les autres.
 */
import type { BBox, CatalogTrail } from '../shared/discovery/types';
import { geotrekListToTrails, type GeotrekInstance } from '../shared/geotrek';
import { cacheKey, readCache, writeCache } from './http-cache';

const USER_AGENT = 'Itinera/0.1 (outil local personnel)';
const TIMEOUT_MS = 30_000;
/** 6 h : on recache aussi les réponses vides (instance hors zone) pour ne pas la re-frapper. */
const FRESH_MS = 6 * 60 * 60 * 1000;
const PAGE_SIZE = 100;
const MAX_PAGES = 5;

type FetchLike = typeof fetch;

function bboxKey(bbox: BBox): string {
  return [bbox.south, bbox.west, bbox.north, bbox.east].map((v) => v.toFixed(2)).join(',');
}

/** Treks Geotrek d'une instance dans la bbox, en cache ou via l'API v2. */
export async function fetchGeotrekTrails(
  instance: GeotrekInstance,
  bbox: BBox,
  cacheDir: string,
  fetchImpl: FetchLike = fetch,
): Promise<CatalogTrail[]> {
  const key = cacheKey('geotrek', instance.base, bboxKey(bbox));
  const cached = await readCache<CatalogTrail[]>(cacheDir, key, FRESH_MS);
  if (cached) return cached;

  const trails: CatalogTrail[] = [];
  let url: string | null =
    `${instance.base}/api/v2/trek/?bbox=${bbox.west},${bbox.south},${bbox.east},${bbox.north}` +
    `&page_size=${PAGE_SIZE}`;
  try {
    for (let page = 0; url && page < MAX_PAGES; page++) {
      const response = await fetchImpl(url, {
        headers: { accept: 'application/json', 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) break;
      const payload: unknown = await response.json();
      trails.push(...geotrekListToTrails(instance, payload));
      const next = (payload as { next?: string | null }).next;
      url = typeof next === 'string' && next.startsWith('http') ? next : null;
    }
  } catch {
    // instance indisponible : on garde ce qui a été lu
  }
  // On met en cache même une réponse vide : la zone peut être hors du territoire de l'instance.
  await writeCache(cacheDir, key, trails);
  return trails;
}

/** Treks de toutes les instances sur la bbox, en parallèle. */
export async function fetchAllGeotrekTrails(
  instances: GeotrekInstance[],
  bbox: BBox,
  cacheDir: string,
  fetchImpl: FetchLike = fetch,
): Promise<CatalogTrail[]> {
  const results = await Promise.all(
    instances.map((instance) => fetchGeotrekTrails(instance, bbox, cacheDir, fetchImpl)),
  );
  return results.flat();
}
