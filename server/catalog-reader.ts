import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { DuckDBInstance } from '@duckdb/node-api';
import { popularity, type DogAccess, type UncertaintyCode } from '../shared/catalog';
import { dedupeTrails } from '../shared/discovery/dedupe';
import type { CatalogMeta, CatalogTrail, DiscoveryZone, IsochronePolygon } from '../shared/discovery';
import type { CatalogPlace } from '../shared/escapade';
import { BonusStopCategorySchema, TrailSourceTypeSchema, type LatLng } from '../shared/schema';
import type { GeotrekInstance } from '../shared/geotrek';
import { fetchAllGeotrekTrails } from './geotrek';
import { fetchLiveHikingTrails } from './osm-live';
import { fetchPdiprTrails } from './pdipr';

export type LoadedCatalog = {
  meta: CatalogMeta;
  trails: CatalogTrail[];
  places?: CatalogPlace[];
};

export interface CatalogSource {
  /**
   * Charge les itinéraires. `zone` (bbox de la requête) n'intéresse que les
   * sources externes (live) ; une source locale l'ignore et charge tout.
   */
  load(zone?: DiscoveryZone): Promise<LoadedCatalog | null>;
  fetchIsochrone(origin: LatLng, maxDriveMin: number): Promise<IsochronePolygon | null>;
}

type RawTrailRow = {
  trail_id: string;
  osm_relation_id: number | bigint | null;
  source_type: string;
  name: string | null;
  kind: string;
  distance_m: number | bigint;
  elevation_gain_m: number | bigint | null;
  elevation_loss_m: number | bigint | null;
  estimated_duration_min: number | bigint;
  difficulty: string;
  paved_ratio: number;
  surface_unknown_ratio: number;
  gap_km: number;
  dog_policy: string;
  in_reserve: boolean;
  start_lat: number;
  start_lon: number;
  scenic_avg: number;
  isolation_avg: number;
  heritage_avg: number;
  uncertainties: unknown;
  geojson: string;
};

type RawMetaRow = {
  snapshot_id: string;
  region_name: string;
  dem_source: string;
};

type RawPlaceRow = {
  place_id: string;
  name: string;
  category: string;
  lat: number;
  lon: number;
  wikidata: string | null;
  wikipedia: string | null;
  heritage: string | null;
  source_attribution: string | null;
};

function toArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (value && typeof value === 'object' && 'items' in value && Array.isArray(value.items)) {
    return value.items.map(String);
  }
  return [];
}

function toNumber(value: number | bigint): number {
  return typeof value === 'bigint' ? Number(value) : value;
}

function toNullableNumber(value: number | bigint | null): number | null {
  return value === null ? null : toNumber(value);
}

/**
 * Lit le catalogue DuckDB construit en phase 0 (`catalog_v0.duckdb`), en lecture seule,
 * avec mise en cache en mémoire invalidée automatiquement quand le fichier change sur disque.
 */
export class DuckDbCatalogSource implements CatalogSource {
  private cached: { mtimeMs: number; data: LoadedCatalog } | null = null;
  private isochroneCache = new Map<string, IsochronePolygon>();

  constructor(private readonly catalogPath: string) {}

  async load(zone?: DiscoveryZone): Promise<LoadedCatalog | null> {
    if (!existsSync(this.catalogPath)) return null;
    const info = await stat(this.catalogPath);
    // Le cache mémoire ne vaut que pour un chargement complet (sans zone) :
    // avec une zone, le résultat est filtré et ne doit pas être mis en cache.
    if (!zone && this.cached && this.cached.mtimeMs === info.mtimeMs) {
      return this.cached.data;
    }

    const instance = await DuckDBInstance.create(this.catalogPath, { access_mode: 'READ_ONLY' });
    const conn = await instance.connect();
    try {
      await conn.run('LOAD spatial;');
      const metaReader = await conn.runAndReadAll(
        'SELECT snapshot_id, region_name, dem_source FROM catalog_meta LIMIT 1',
      );
      const metaRow = metaReader.getRowObjectsJS()[0] as RawMetaRow | undefined;
      const meta: CatalogMeta = metaRow
        ? {
            snapshotId: metaRow.snapshot_id,
            regionName: metaRow.region_name,
            demSource: metaRow.dem_source,
          }
        : {
            snapshotId: 'unknown',
            regionName: 'unknown',
            demSource: 'IGN RGE ALTI',
          };

      // Avec une zone, ne lire que les itinéraires dont le bbox la chevauche :
      // le catalogue France fait 46k itinéraires, tout charger à chaque requête est trop lent.
      const where = zone
        ? `WHERE bbox_max_lon >= ${zone.bbox.west} AND bbox_min_lon <= ${zone.bbox.east}
             AND bbox_max_lat >= ${zone.bbox.south} AND bbox_min_lat <= ${zone.bbox.north}`
        : '';
      const trailReader = await conn.runAndReadAll(`
        SELECT trail_id, osm_relation_id, source_type, name, kind, distance_m,
               elevation_gain_m, elevation_loss_m, estimated_duration_min, difficulty,
               paved_ratio, surface_unknown_ratio, gap_km, dog_policy, in_reserve,
               start_lat, start_lon, scenic_avg, isolation_avg, heritage_avg,
               uncertainties, ST_AsGeoJSON(geom) AS geojson
        FROM reference_trails
        ${where}
      `);
      const rawRows = trailReader.getRowObjectsJS() as RawTrailRow[];
      const trails: CatalogTrail[] = rawRows.map((r) => {
        const parsed = JSON.parse(r.geojson) as { coordinates: [number, number][] };
        return {
          trailId: r.trail_id,
          osmRelationId: toNullableNumber(r.osm_relation_id),
          sourceType: TrailSourceTypeSchema.catch('osm_relation').parse(r.source_type),
          name: r.name,
          kind:
            r.kind === 'out-and-back' || r.kind === 'point-to-point' ? r.kind : 'loop',
          distanceMeters: Math.round(toNumber(r.distance_m)),
          elevationGainMeters:
            r.elevation_gain_m === null ? null : Math.round(toNumber(r.elevation_gain_m)),
          elevationLossMeters:
            r.elevation_loss_m === null ? null : Math.round(toNumber(r.elevation_loss_m)),
          estimatedDurationMin: toNumber(r.estimated_duration_min),
          difficulty:
            r.difficulty === 'easy' || r.difficulty === 'hard' ? r.difficulty : 'moderate',
          pavedRatio: r.paved_ratio,
          surfaceUnknownRatio: r.surface_unknown_ratio,
          gapKm: r.gap_km,
          dogPolicy:
            r.dog_policy === 'allowed' ||
            r.dog_policy === 'leashed' ||
            r.dog_policy === 'forbidden'
              ? (r.dog_policy as DogAccess)
              : 'unknown',
          inReserve: Boolean(r.in_reserve),
          start: { lat: r.start_lat, lng: r.start_lon },
          scenicAvg: r.scenic_avg,
          isolationAvg: r.isolation_avg,
          heritageAvg: r.heritage_avg,
          uncertainties: toArray(r.uncertainties) as UncertaintyCode[],
          coordinates: parsed.coordinates,
        };
      });

      const placeReader = await conn.runAndReadAll(`
        SELECT place_id, name, category, lat, lon, wikidata, wikipedia, heritage, source_attribution
        FROM places
        WHERE name IS NOT NULL AND trim(name) <> ''
          AND category IN ('viewpoint', 'heritage', 'village', 'water', 'peak')
      `);
      const rawPlaces = placeReader.getRowObjectsJS() as RawPlaceRow[];
      const places: CatalogPlace[] = [];
      for (const p of rawPlaces) {
        const parsedCategory = BonusStopCategorySchema.safeParse(p.category);
        if (!parsedCategory.success) continue;
        places.push({
          placeId: p.place_id,
          name: p.name.trim(),
          category: parsedCategory.data,
          location: { lat: p.lat, lng: p.lon },
          popularity: popularity({
            wikidata: p.wikidata ?? undefined,
            wikipedia: p.wikipedia ?? undefined,
            heritage: p.heritage ?? undefined,
          }),
          attribution: p.source_attribution ?? '© OpenStreetMap contributors (ODbL)',
        });
      }

      const data: LoadedCatalog = { meta, trails, places };
      if (!zone) this.cached = { mtimeMs: info.mtimeMs, data };
      return data;
    } finally {
      conn.closeSync();
    }
  }

  /**
   * Isochrone voiture via la Géoplateforme IGN (sans clé), en cache mémoire.
   * Retourne `null` en cas de panne réseau (le moteur bascule sur un rayon estimé).
   */
  async fetchIsochrone(origin: LatLng, maxDriveMin: number): Promise<IsochronePolygon | null> {
    const cacheKey = `${origin.lat.toFixed(3)},${origin.lng.toFixed(3)}:${Math.round(maxDriveMin)}`;
    const hit = this.isochroneCache.get(cacheKey);
    if (hit) return hit;

    const url = new URL('https://data.geopf.fr/navigation/isochrone');
    url.search = new URLSearchParams({
      point: `${origin.lng},${origin.lat}`,
      resource: 'bdtopo-valhalla',
      costValue: String(Math.round(maxDriveMin)),
      costType: 'time',
      timeUnit: 'minute',
      profile: 'car',
      direction: 'departure',
      geometryFormat: 'geojson',
    }).toString();

    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!response.ok) return null;
      const payload = (await response.json()) as { geometry?: IsochronePolygon };
      if (
        !payload.geometry ||
        (payload.geometry.type !== 'Polygon' && payload.geometry.type !== 'MultiPolygon')
      ) {
        return null;
      }
      this.isochroneCache.set(cacheKey, payload.geometry);
      return payload.geometry;
    } catch {
      return null;
    }
  }
}

/**
 * Source Overpass « live » : itinéraires OSM de la bbox de la requête,
 * sans catalogue local (TRAILS-API-PLAN.md, phase 1).
 */
export class OsmLiveCatalogSource implements CatalogSource {
  constructor(private readonly cacheDir: string) {}

  async load(zone?: DiscoveryZone): Promise<LoadedCatalog | null> {
    if (!zone) return null;
    const trails = await fetchLiveHikingTrails(zone.bbox, this.cacheDir);
    return {
      meta: { snapshotId: 'osm-live', regionName: 'live', demSource: '—' },
      trails,
    };
  }

  async fetchIsochrone(): Promise<IsochronePolygon | null> {
    return null; // pas d'isochrone sans catalogue local
  }
}

/**
 * Source Geotrek : treks des portails Geotrek-rando couvrant la bbox de la
 * requête (TRAILS-API-PLAN.md, phase 2).
 */
export class GeotrekCatalogSource implements CatalogSource {
  constructor(
    private readonly instances: GeotrekInstance[],
    private readonly cacheDir: string,
  ) {}

  async load(zone?: DiscoveryZone): Promise<LoadedCatalog | null> {
    if (!zone || this.instances.length === 0) return null;
    const trails = await fetchAllGeotrekTrails(this.instances, zone.bbox, this.cacheDir);
    return {
      meta: { snapshotId: 'geotrek-live', regionName: 'geotrek', demSource: '—' },
      trails,
    };
  }

  async fetchIsochrone(): Promise<IsochronePolygon | null> {
    return null;
  }
}

/**
 * Source PDIPR officielle (data.gouv.fr) : itinéraires inscrits aux plans
 * départementaux publiés en open data (TRAILS-API-PLAN.md, phase 3).
 */
export class PdiprCatalogSource implements CatalogSource {
  constructor(private readonly cacheDir: string) {}

  async load(zone?: DiscoveryZone): Promise<LoadedCatalog | null> {
    if (!zone) return null;
    const trails = await fetchPdiprTrails(zone, this.cacheDir);
    return {
      meta: { snapshotId: 'pdipr-live', regionName: 'pdipr', demSource: '—' },
      trails,
    };
  }

  async fetchIsochrone(): Promise<IsochronePolygon | null> {
    return null;
  }
}

/**
 * Agrège plusieurs sources, déduplique les itinéraires (la source la plus
 * prioritaire gagne : officiel > Geotrek > OSM local > OSM live > payant) et
 * fusionne les lieux. L'isochrone est déléguée à la première source qui la connaît.
 */
export class CompositeCatalogSource implements CatalogSource {
  constructor(private readonly sources: CatalogSource[]) {}

  async load(zone?: DiscoveryZone): Promise<LoadedCatalog | null> {
    // Timeout global par source : une source externe lente ne doit pas bloquer la réponse.
    const SOURCE_TIMEOUT_MS = 12_000;
    const withTimeout = (p: Promise<LoadedCatalog | null>) =>
      Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), SOURCE_TIMEOUT_MS))]);
    const loaded = await Promise.all(this.sources.map((s) => withTimeout(s.load(zone))));
    const present = loaded.filter((l): l is LoadedCatalog => l !== null);
    if (present.length === 0) return null;
    const local = present.find((l) => l.meta.snapshotId !== 'osm-live' && l.meta.snapshotId !== 'geotrek-live');
    const meta = local?.meta ?? present[0]!.meta;
    const trails = dedupeTrails(present.flatMap((l) => l.trails));
    const places = present.flatMap((l) => l.places ?? []);
    return { meta, trails, places: places.length > 0 ? places : undefined };
  }

  async fetchIsochrone(origin: LatLng, maxDriveMin: number): Promise<IsochronePolygon | null> {
    for (const source of this.sources) {
      const poly = await source.fetchIsochrone(origin, maxDriveMin);
      if (poly) return poly;
    }
    return null;
  }
}
