import path from 'node:path';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
export const DATA_DIR = path.join(ROOT, 'data');

export type Region = {
  name: string;
  pbfUrl: string;
  pbfPath: string;
};

function geofabrikRegion(name: string): Region {
  return {
    name,
    pbfUrl: `https://download.geofabrik.de/europe/france/${name}-latest.osm.pbf`,
    pbfPath: path.join(DATA_DIR, `${name}-latest.osm.pbf`),
  };
}

/**
 * Régions à ingérer. Par défaut : le PBF France entière Geofabrik (~1,5 Go).
 * `ITINERA_REGIONS` permet de restreindre : csv de régions Geofabrik
 * (ex. `ITINERA_REGIONS=haute-normandie,corse`) ou `france` pour le PBF complet.
 * Utile pour les tests rapides : `ITINERA_REGIONS=haute-normandie npm run catalog:build`.
 */
function resolveRegions(): Region[] {
  const fromEnv = process.env.ITINERA_REGIONS;
  if (!fromEnv || fromEnv === 'france') return [geofabrikRegion('france')];
  return fromEnv
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(geofabrikRegion);
}

export const REGIONS = resolveRegions();

/** Nom de la zone du catalogue (métadonnée), ex. « france » ou « haute-normandie+corse ». */
export const REGION_NAME = REGIONS.map((r) => r.name).join('+');

export const CATALOG_PATH = path.join(DATA_DIR, 'catalog_v0.duckdb');
export const ELEVATION_CACHE_PATH = path.join(DATA_DIR, 'elevation-cache.json');
export const RATINGS_PATH = path.join(DATA_DIR, 'ratings.json');
export const BUILD_REPORT_PATH = path.join(DATA_DIR, 'build-report.json');
export const BENCHMARK_REPORT_PATH = path.join(DATA_DIR, 'benchmarks.json');

/** Résolution H3 des cellules de paysage (≈ 0,7 km²). */
export const H3_RESOLUTION = 8;
/** Pas d'échantillonnage des altitudes le long d'un itinéraire, en km (50 m : suffisant pour le D+ lissé). */
export const TRAIL_ELEVATION_STEP_KM = 0.05;
/** Au-delà, pas d'altitude : les grands itinéraires (GR) ne sont pas des boucles d'une journée. */
export const TRAIL_ELEVATION_MAX_KM = 30;

/**
 * Origines de test des benchmarks B1 et B2. Provisoires : trois villes de la
 * région pilote, à remplacer par les vraies origines de David.
 */
export const ORIGINS = [
  { id: 'rouen', label: 'Rouen', lat: 49.4431, lng: 1.0993 },
  { id: 'le-havre', label: 'Le Havre', lat: 49.4944, lng: 0.1079 },
  { id: 'evreux', label: 'Évreux', lat: 49.0241, lng: 1.1508 },
] as const;

/** Budget de route aller des benchmarks (B1). */
export const MAX_DRIVE_MIN = 45;
/** Boucles « d'une demi-journée » comptées par B1. */
export const LOOP_KM_RANGE = { min: 5, max: 15 } as const;
