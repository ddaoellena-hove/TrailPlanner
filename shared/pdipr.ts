/**
 * Mapping pur d'un GeoJSON PDIPR (ressource data.gouv.fr d'un département)
 * vers des `CatalogTrail` de source `pdipr`, marqués `official: true`.
 * Pas d'altitude dans ces données → D+ null + incertitude ELEVATION_MISSING.
 */
import { z } from 'zod';
import { chainSegments, difficulty as catalogDifficulty, trailUncertainties } from './catalog';
import type { CatalogTrail } from './discovery/types';
import { computeHikeStats, detectKind, type TrackPoint } from './gpx';
import { DEFAULT_SETTINGS, type LatLng } from './schema';

/** Bornes de longueur retenues : les PDIPR sont des tronçons de chemins ; on écarte les micro-segments. */
export const PDIPR_MIN_M = 1000;
export const PDIPR_MAX_M = 100_000;

/** Clés de propriétés usuelles pour le nom d'un itinéraire PDIPR. */
const NAME_KEYS = ['nom', 'name', 'libelle', 'titre', 'intitule', 'nom_itineraire', 'nom_itinéraire', 'libelle_itineraire', 'circuit'];
/** Clés de propriétés pour la commune (fallback de nommage). */
const COMMUNE_KEYS = ['commune_nom', 'commune', 'communes', 'ville'];

const CoordSchema = z.array(z.number()).min(2);

const GeometrySchema = z.union([
  z.object({ type: z.literal('LineString'), coordinates: z.array(CoordSchema) }),
  z.object({ type: z.literal('MultiLineString'), coordinates: z.array(z.array(CoordSchema)) }),
]);

/** Feature individuelle : geometry LineString/MultiLineString, properties libres. */
const FeatureSchema = z
  .object({
    type: z.literal('Feature'),
    geometry: GeometrySchema,
    properties: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

/** FeatureCollection PDIPR : les features non linéaires sont ignorées une à une. */
export const PdiprFeatureCollectionSchema = z
  .object({
    type: z.literal('FeatureCollection'),
    features: z.array(z.unknown()),
  })
  .passthrough();

export type PdiprFeature = z.infer<typeof FeatureSchema>;

/** Convertit un FeatureCollection PDIPR en itinéraires (LineString et MultiLineString). */
export function pdiprFeatureCollectionToTrails(
  sourceName: string,
  payload: unknown,
  opts: { datasetSlug?: string } = {},
): CatalogTrail[] {
  const parsed = PdiprFeatureCollectionSchema.safeParse(payload);
  if (!parsed.success) return [];

  const trails: CatalogTrail[] = [];
  const slug = opts.datasetSlug ?? 'pdipr';
  let index = 0;

  for (const rawFeature of parsed.data.features) {
    const parsedFeature = FeatureSchema.safeParse(rawFeature);
    if (!parsedFeature.success) continue; // Point, Polygon… : ignoré individuellement
    const feature = parsedFeature.data;
    index++;
    const segments: LatLng[][] =
      feature.geometry.type === 'LineString'
        ? [feature.geometry.coordinates.map((c) => ({ lat: c[1]!, lng: c[0]! }))]
        : feature.geometry.coordinates.map((line) => line.map((c) => ({ lat: c[1]!, lng: c[0]! })));
    const chain = chainSegments(segments);
    if (chain.points.length < 2) continue;

    const points: TrackPoint[] = chain.points.map((p) => ({ ...p, altM: null }));
    const stats = computeHikeStats(points, DEFAULT_SETTINGS.pace);
    const distanceM = Math.round(Math.max(0, stats.distanceKm - chain.gapKm) * 1000);
    if (distanceM < PDIPR_MIN_M || distanceM > PDIPR_MAX_M) continue;

    const props = feature.properties ?? {};
    const propId = props.id ?? props.ID ?? props.cle ?? props.code;
    const strProp = (keys: string[]) => {
      for (const k of keys) {
        const v = props[k];
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
      return null;
    };
    const name = strProp(NAME_KEYS) ?? (strProp(COMMUNE_KEYS) ? `Itinéraire PDIPR — ${strProp(COMMUNE_KEYS)}` : null);
    const gainM = null;
    const uncertainties = trailUncertainties({
      dogPolicy: 'unknown',
      inReserve: false,
      surfaceUnknownShare: 1,
      gapKm: chain.gapKm,
      restrictedWays: 0,
      gainM,
    });

    trails.push({
      trailId: `pdipr-${slug}-${String(propId ?? index)}`,
      osmRelationId: null,
      sourceType: 'pdipr',
      sourceName,
      official: true,
      name: name ?? `Itinéraire PDIPR #${index}`,
      kind: detectKind(points),
      distanceMeters: distanceM,
      elevationGainMeters: null,
      elevationLossMeters: null,
      estimatedDurationMin: stats.estimatedDurationMin,
      difficulty: catalogDifficulty(stats.estimatedDurationMin, null),
      pavedRatio: 0,
      surfaceUnknownRatio: 1,
      gapKm: chain.gapKm,
      dogPolicy: 'unknown',
      inReserve: false,
      start: { ...chain.points[0]! },
      scenicAvg: 0,
      isolationAvg: 0,
      heritageAvg: 0,
      uncertainties,
      coordinates: chain.points.map((p) => [p.lng, p.lat] as [number, number]),
    });
  }
  return trails;
}

/** Bbox d'un itinéraire (min/max de ses coordonnées). */
export function trailBbox(trail: CatalogTrail): [number, number, number, number] {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of trail.coordinates) {
    if (lng < minLng) minLng = lng;
    if (lat < minLat) minLat = lat;
    if (lng > maxLng) maxLng = lng;
    if (lat > maxLat) maxLat = lat;
  }
  return [minLng, minLat, maxLng, maxLat];
}

/** Vrai si le bbox de l'itinéraire chevauche la zone [west, south, east, north]. */
export function trailOverlapsBbox(trail: CatalogTrail, bbox: { west: number; south: number; east: number; north: number }): boolean {
  const [minLng, minLat, maxLng, maxLat] = trailBbox(trail);
  return minLng <= bbox.east && maxLng >= bbox.west && minLat <= bbox.north && maxLat >= bbox.south;
}
