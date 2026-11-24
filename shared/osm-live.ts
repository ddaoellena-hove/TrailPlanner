/**
 * Mapping pur d'une réponse Overpass (`out geom` sur les relations
 * route=hiking|foot|walking) vers des `CatalogTrail` de source `osm_live`.
 * Aucune donnée n'est inventée : pas d'altitude en live → D+ null +
 * incertitude ELEVATION_MISSING ; pas de score H3 → scores de paysage à 0.
 */
import { z } from 'zod';
import {
  CATALOG_HYSTERESIS_M,
  chainSegments,
  difficulty,
  dogAccess,
  surfaceShares,
  trailDogPolicy,
  trailUncertainties,
  waySurface,
} from './catalog';
import type { CatalogTrail } from './discovery/types';
import { computeHikeStats, detectKind, distanceKm, type TrackPoint } from './gpx';
import { DEFAULT_SETTINGS, type LatLng } from './schema';

/** Bornes de longueur retenues pour une requête live (les GR entiers sont filtrés par la query). */
export const OSM_LIVE_MIN_M = 1000;
export const OSM_LIVE_MAX_M = 100_000;

const OverpassPointSchema = z.object({ lat: z.number(), lon: z.number() });

const OverpassMemberSchema = z.object({
  type: z.string(),
  ref: z.number().optional(),
  role: z.string().optional(),
  geometry: z.array(OverpassPointSchema).optional(),
  tags: z.record(z.string(), z.string()).optional(),
});

const OverpassRelationSchema = z.object({
  type: z.literal('relation'),
  id: z.number(),
  tags: z.record(z.string(), z.string()).optional(),
  members: z.array(OverpassMemberSchema).optional(),
});

const OverpassResponseSchema = z.object({
  elements: z.array(z.unknown()),
});

export type OverpassRelation = z.infer<typeof OverpassRelationSchema>;

/** Requête Overpass QL : relations d'itinéraires pédestres dans la bbox, avec géométrie des membres. */
export function hikingRelationsQuery(bbox: { south: number; west: number; north: number; east: number }): string {
  return [
    '[out:json][timeout:25];',
    `relation["route"~"^(hiking|foot|walking)$"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});`,
    'out geom;',
  ].join('\n');
}

function wayLengthKm(geometry: { lat: number; lon: number }[]): number {
  let km = 0;
  for (let i = 1; i < geometry.length; i++) {
    km += distanceKm(
      { lat: geometry[i - 1]!.lat, lng: geometry[i - 1]!.lon },
      { lat: geometry[i]!.lat, lng: geometry[i]!.lon },
    );
  }
  return km;
}

/** Convertit une réponse Overpass en itinéraires ; les relations incomplètes sont ignorées. */
export function overpassRelationsToTrails(payload: unknown): CatalogTrail[] {
  const parsed = OverpassResponseSchema.safeParse(payload);
  if (!parsed.success) return [];

  const trails: CatalogTrail[] = [];
  for (const element of parsed.data.elements) {
    const rel = OverpassRelationSchema.safeParse(element);
    if (!rel.success) continue;
    const trail = relationToTrail(rel.data);
    if (trail) trails.push(trail);
  }
  return trails;
}

function relationToTrail(rel: OverpassRelation): CatalogTrail | null {
  const ways = (rel.members ?? []).filter(
    (m): m is typeof m & { geometry: { lat: number; lon: number }[] } =>
      m.type === 'way' && Array.isArray(m.geometry) && m.geometry.length >= 2,
  );
  if (ways.length === 0) return null;

  const segments: LatLng[][] = ways.map((w) => w.geometry.map((p) => ({ lat: p.lat, lng: p.lon })));
  const chain = chainSegments(segments);
  if (chain.points.length < 2) return null;

  const points: TrackPoint[] = chain.points.map((p) => ({ ...p, altM: null }));
  const stats = computeHikeStats(points, DEFAULT_SETTINGS.pace, CATALOG_HYSTERESIS_M);
  const distanceM = Math.round(Math.max(0, stats.distanceKm - chain.gapKm) * 1000);
  if (distanceM < OSM_LIVE_MIN_M || distanceM > OSM_LIVE_MAX_M) return null;

  const shares = surfaceShares(
    ways.map((w) => ({ lengthKm: wayLengthKm(w.geometry), surface: waySurface(w.tags ?? {}) })),
  );
  const dogPolicy = trailDogPolicy(
    dogAccess(rel.tags?.dog),
    ways.map((w) => dogAccess(w.tags?.dog)),
  );
  const restrictedWays = ways.filter((w) => ['private', 'no'].includes(w.tags?.access ?? '')).length;
  const kind = detectKind(points);
  const gainM = null; // pas d'altitude en live
  const uncertainties = trailUncertainties({
    dogPolicy,
    inReserve: false,
    surfaceUnknownShare: shares.unknown,
    gapKm: chain.gapKm,
    restrictedWays,
    gainM,
  });

  const network = rel.tags?.network ?? rel.tags?.ref;
  return {
    trailId: `osm-live-rel-${rel.id}`,
    osmRelationId: rel.id,
    sourceType: 'osm_live',
    sourceName: 'OpenStreetMap — requête Overpass en direct (© contributeurs OSM, ODbL)',
    name: rel.tags?.name ?? (network ? `Itinéraire ${network}` : null),
    kind,
    distanceMeters: distanceM,
    elevationGainMeters: null,
    elevationLossMeters: null,
    estimatedDurationMin: stats.estimatedDurationMin,
    difficulty: difficulty(stats.estimatedDurationMin, null),
    pavedRatio: shares.paved,
    surfaceUnknownRatio: shares.unknown,
    gapKm: chain.gapKm,
    dogPolicy,
    inReserve: false,
    start: { ...chain.points[0]! },
    scenicAvg: 0,
    isolationAvg: 0,
    heritageAvg: 0,
    uncertainties,
    coordinates: chain.points.map((p) => [p.lng, p.lat] as [number, number]),
  };
}
