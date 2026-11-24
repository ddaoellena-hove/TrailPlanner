/**
 * Mapping pur d'une réponse Geotrek-admin API v2 (`/api/v2/trek`) vers des
 * `CatalogTrail` de source `geotrek`. Les champs inconnus restent null/0 :
 * pas de score de paysage calculé localement, pas de bitume déduit.
 */
import { z } from 'zod';
import { difficulty as catalogDifficulty, trailUncertainties, type Difficulty } from './catalog';
import type { CatalogTrail } from './discovery/types';
import { detectKind, distanceKm, estimateDurationMin, type TrackPoint } from './gpx';
import { DEFAULT_SETTINGS, type LatLng } from './schema';

const GeoJSONLineStringSchema = z.object({
  type: z.literal('LineString'),
  coordinates: z.array(z.array(z.number()).min(2)),
});

/** Champ localisé Geotrek v2 : string OU { fr: '…', en: '…' }. */
const LocalizedSchema = z.union([z.string(), z.record(z.string(), z.string())]);

/** Entrée d'un trek Geotrek v2 (liste ou détail) : champs tolérés, le reste est ignoré. */
export const GeotrekTrekSchema = z
  .object({
    id: z.number().int(),
    name: LocalizedSchema.optional().nullable(),
    /** 1 = aller simple, 2 = boucle, 3 = traversée (id) ou libellé string selon versions. */
    route: z.union([z.number(), z.string()]).optional().nullable(),
    duration: z.number().nonnegative().optional().nullable(), // heures
    length_2d: z.number().nonnegative().optional().nullable(), // mètres (nom actuel)
    distance: z.number().nonnegative().optional().nullable(), // mètres (ancien nom)
    ascent: z.number().optional().nullable(), // mètres
    descent: z.number().optional().nullable(), // mètres
    /** API rando : objet {id, label localisé} ; API admin (geotrek-admin.*) : simple id numérique. */
    difficulty: z
      .union([
        z.number(),
        z.string(),
        z.object({ id: z.number().optional(), label: LocalizedSchema.optional() }),
      ])
      .optional()
      .nullable(),
    geometry: GeoJSONLineStringSchema.optional().nullable(),
    geom: GeoJSONLineStringSchema.optional().nullable(),
  })
  .passthrough();
export type GeotrekTrek = z.infer<typeof GeotrekTrekSchema>;

/** Extrait le texte d'un champ localisé ({fr, en, …} → fr, sinon en, sinon 1re valeur). */
export function localized(value: string | Record<string, string> | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value.trim() || null;
  return value.fr?.trim() || value.en?.trim() || Object.values(value).find((v) => v.trim())?.trim() || null;
}

export const GeotrekListResponseSchema = z.object({
  count: z.number().optional(),
  next: z.string().nullable().optional(),
  results: z.array(z.unknown()),
});

export type GeotrekInstance = { base: string; label: string };

/** Slug pour les trailId : « https://rando.ecrins-parcnational.fr » → « rando-ecrins-parcnational-fr ». */
export function instanceSlug(base: string): string {
  try {
    const host = new URL(base).hostname.replace(/^www\./, '');
    return host.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'geotrek';
  } catch {
    return 'geotrek';
  }
}

function mapDifficulty(trek: GeotrekTrek): Difficulty {
  const d = trek.difficulty;
  const id = typeof d === 'number' ? d : typeof d === 'object' && d !== null ? d.id : undefined;
  if (id !== undefined) {
    if (id <= 2) return 'easy';
    if (id === 3) return 'moderate';
    return 'hard';
  }
  const label =
    typeof d === 'string'
      ? d
      : typeof d === 'object' && d !== null
        ? (localized(d.label) ?? '')
        : '';
  const labelLower = label.toLowerCase();
  if (/très facile|facile|very easy|easy/.test(labelLower)) return 'easy';
  if (/très difficile|very hard/.test(labelLower)) return 'hard';
  if (/difficile|hard/.test(labelLower)) return 'hard';
  return 'moderate';
}

function mapKind(route: number | string | null | undefined, points: TrackPoint[]): CatalogTrail['kind'] {
  const r = typeof route === 'string' ? route.toLowerCase() : route;
  if (r === 2 || r === 'loop' || r === 'boucle') return 'loop';
  if (r === 1 || r === 3 || r === 'one_way' || r === 'aller' || r === 'traverse') return 'point-to-point';
  return detectKind(points);
}

/** Convertit un trek Geotrek en CatalogTrail ; retourne null si pas de géométrie exploitable. */
export function geotrekTrekToTrail(instance: GeotrekInstance, raw: unknown): CatalogTrail | null {
  const parsed = GeotrekTrekSchema.safeParse(raw);
  if (!parsed.success) return null;
  const trek = parsed.data;
  const geom = trek.geometry ?? trek.geom;
  if (!geom || geom.coordinates.length < 2) return null;

  const coordinates = geom.coordinates.map((c) => [c[0]!, c[1]!] as [number, number]);
  const points: TrackPoint[] = geom.coordinates.map((c) => ({
    lat: c[1]!,
    lng: c[0]!,
    altM: c[2] ?? null,
  }));

  let distanceM = trek.length_2d ?? trek.distance ?? 0;
  if (!distanceM) {
    let km = 0;
    for (let i = 1; i < points.length; i++) {
      km += distanceKm(points[i - 1]!, points[i]!);
    }
    distanceM = Math.round(km * 1000);
  }
  if (distanceM <= 0) return null;

  const gainM = trek.ascent ?? null;
  const durationMin =
    trek.duration != null
      ? Math.round(trek.duration * 60)
      : estimateDurationMin(distanceM / 1000, gainM ?? 0, trek.descent ?? 0, DEFAULT_SETTINGS.pace);

  const uncertainties = trailUncertainties({
    dogPolicy: 'unknown',
    inReserve: false,
    surfaceUnknownShare: 1, // revêtement non déduit d'une source externe
    gapKm: 0,
    restrictedWays: 0,
    gainM,
  });

  const start: LatLng = { lat: points[0]!.lat, lng: points[0]!.lng };
  return {
    trailId: `geotrek-${instanceSlug(instance.base)}-${trek.id}`,
    osmRelationId: null,
    sourceType: 'geotrek',
    sourceName: `Geotrek — ${instance.label}`,
    name: localized(trek.name) ?? `Trek Geotrek #${trek.id}`,
    kind: mapKind(trek.route, points),
    distanceMeters: Math.round(distanceM),
    elevationGainMeters: gainM === null ? null : Math.round(gainM),
    elevationLossMeters: trek.descent === null || trek.descent === undefined ? null : Math.round(trek.descent),
    estimatedDurationMin: durationMin,
    difficulty: mapDifficulty(trek) ?? catalogDifficulty(durationMin, gainM),
    pavedRatio: 0,
    surfaceUnknownRatio: 1,
    gapKm: 0,
    dogPolicy: 'unknown',
    inReserve: false,
    start,
    scenicAvg: 0,
    isolationAvg: 0,
    heritageAvg: 0,
    uncertainties,
    coordinates,
  };
}

/** Convertit la liste paginée Geotrek en itinéraires. */
export function geotrekListToTrails(instance: GeotrekInstance, payload: unknown): CatalogTrail[] {
  const parsed = GeotrekListResponseSchema.safeParse(payload);
  if (!parsed.success) return [];
  const trails: CatalogTrail[] = [];
  for (const raw of parsed.data.results) {
    const trail = geotrekTrekToTrail(instance, raw);
    if (trail) trails.push(trail);
  }
  return trails;
}
