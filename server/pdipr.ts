/**
 * Source PDIPR officielle (TRAILS-API-PLAN.md, phase 3) : itinéraires inscrits
 * aux Plans Départementaux des Itinéraires de Promenade et de Randonnée publiés
 * en open data sur data.gouv.fr (24 départements au 09/2026).
 *
 * - Liste des datasets via l'API data.gouv.fr (`?q=PDIPR`), cache 30 j.
 * - Filtre par `spatial` du dataset (intersection avec la bbox de la requête).
 * - Ressources GeoJSON téléchargées une fois, cache 30 j par URL.
 * - Toute panne renvoie [] : la découverte continue avec les autres sources.
 */
import { bboxPolygon, booleanIntersects } from '@turf/turf';
import { z } from 'zod';
import type { BBox, CatalogTrail, DiscoveryZone } from '../shared/discovery/types';
import { pdiprFeatureCollectionToTrails, trailOverlapsBbox } from '../shared/pdipr';
import { cacheKey, readCache, writeCache } from './http-cache';

const DATAGOUV_API = 'https://www.data.gouv.fr/api/1/datasets/';
const SEARCH_URL = `${DATAGOUV_API}?q=PDIPR&page_size=100`;
const USER_AGENT = 'Itinera/0.1 (outil local personnel)';
const TIMEOUT_MS = 15_000;
/** Les plans PDIPR évoluent peu : 30 jours de cache. */
const FRESH_MS = 30 * 24 * 60 * 60 * 1000;

type GeojsonResource = { url: string; title?: string };
type PdiprDataset = { title: string; slug: string; spatial: unknown; geojsonResources: GeojsonResource[] };

const ResourceSchema = z.object({
  url: z.string().url(),
  format: z.string().optional().nullable(),
  title: z.string().optional().nullable(),
});

const DatasetSchema = z.object({
  title: z.string().optional().nullable(),
  slug: z.string().optional().nullable(),
  id: z.string().optional().nullable(),
  spatial: z.unknown().optional().nullable(),
  resources: z.array(ResourceSchema).optional(),
});

/** L'API data.gouv.fr renvoie un objet paginé `{ data: [...], total }` (ou un tableau selon versions). */
const SearchResponseSchema = z.union([
  z.object({ data: z.array(DatasetSchema) }).passthrough(),
  z.array(DatasetSchema),
]);

function isGeojsonResource(res: { url: string; format?: string | null }): boolean {
  const format = (res.format ?? '').toLowerCase();
  return (
    format.includes('geojson') ||
    format.includes('geo+json') ||
    /\.geojson($|[?#])/i.test(res.url) ||
    /exports\/geojson/i.test(res.url)
  );
}

/** Normalise le champ `spatial` de data.gouv.fr (`{geom: Geometry}` ou Geometry directement). */
function spatialGeometry(spatial: unknown): unknown {
  if (spatial && typeof spatial === 'object' && 'geom' in spatial) {
    return (spatial as { geom: unknown }).geom;
  }
  return spatial;
}

type FetchLike = typeof fetch;

async function fetchJson(url: string, fetchImpl: FetchLike): Promise<unknown> {
  const response = await fetchImpl(url, {
    // accept */* : certains portails (ex. data.calvados.fr) renvoient 406 avec un accept JSON strict.
    headers: { accept: '*/*', 'user-agent': USER_AGENT },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} pour ${url}`);
  return response.json();
}

/** Liste des datasets PDIPR avec leurs ressources GeoJSON (cache 30 j). */
async function searchPdiprDatasets(cacheDir: string, fetchImpl: FetchLike): Promise<PdiprDataset[]> {
  const key = cacheKey('pdipr-list');
  const cached = await readCache<PdiprDataset[]>(cacheDir, key, FRESH_MS);
  if (cached) return cached;

  try {
    const raw = await fetchJson(SEARCH_URL, fetchImpl);
    const payload = SearchResponseSchema.parse(raw);
    const list = Array.isArray(payload) ? payload : payload.data;
    const datasets: PdiprDataset[] = list
      .map((d) => ({
        title: d.title ?? d.slug ?? d.id ?? 'PDIPR',
        slug: d.slug ?? d.id ?? 'pdipr',
        spatial: spatialGeometry(d.spatial),
        geojsonResources: (d.resources ?? [])
          .filter((r) => isGeojsonResource({ url: r.url, format: r.format }))
          .map((r) => ({ url: r.url, title: r.title ?? undefined })),
      }))
      .filter((d) => d.geojsonResources.length > 0);
    await writeCache(cacheDir, key, datasets);
    return datasets;
  } catch {
    return [];
  }
}

/** Itinéraires PDIPR de la zone, via data.gouv.fr (cache 30 j). */
export async function fetchPdiprTrails(
  zone: DiscoveryZone,
  cacheDir: string,
  fetchImpl: FetchLike = fetch,
): Promise<CatalogTrail[]> {
  const datasets = await searchPdiprDatasets(cacheDir, fetchImpl);
  if (datasets.length === 0) return [];

  const zonePoly = bboxPolygon([zone.bbox.west, zone.bbox.south, zone.bbox.east, zone.bbox.north]);
  const relevant = datasets.filter((d) => {
    if (!d.spatial) return true; // pas de spatial connu : on tente le téléchargement
    try {
      return booleanIntersects(d.spatial as never, zonePoly);
    } catch {
      return true;
    }
  });

  const trails: CatalogTrail[] = [];
  for (const dataset of relevant) {
    for (const resource of dataset.geojsonResources) {
      const dataKey = cacheKey('pdipr-data', resource.url);
      let payload = await readCache<unknown>(cacheDir, dataKey, FRESH_MS);
      if (!payload) {
        try {
          payload = await fetchJson(resource.url, fetchImpl);
          await writeCache(cacheDir, dataKey, payload);
        } catch {
          continue; // ressource indisponible : on passe à la suivante
        }
      }
      const sourceName = `PDIPR — ${dataset.title} (officiel)`;
      trails.push(...pdiprFeatureCollectionToTrails(sourceName, payload, { datasetSlug: dataset.slug }));
    }
  }

  const bbox: BBox = zone.bbox;
  return trails.filter((t) => trailOverlapsBbox(t, bbox));
}
