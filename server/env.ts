import os from 'node:os';
import path from 'node:path';
import { resolveHuginnConfig } from './huginn';

try {
  process.loadEnvFile();
} catch {
  // Pas de .env : l'app reste utilisable sans clés (SPEC §3).
}

const rootDir = path.resolve(import.meta.dirname, '..');

function expandTilde(filePath: string): string {
  if (filePath === '~') return os.homedir();
  if (filePath.startsWith('~/')) return path.join(os.homedir(), filePath.slice(2));
  return filePath;
}

export const env = {
  orsApiKey: process.env.ORS_API_KEY || undefined,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || undefined,
  openChargeMapKey: process.env.OPENCHARGEMAP_API_KEY || undefined,
  openaiApiKey: process.env.OPENAI_API_KEY || undefined,
  openaiModel: process.env.OPENAI_MODEL || undefined,
  mistralApiKey: process.env.MISTRAL_API_KEY || undefined,
  mistralModel: process.env.MISTRAL_MODEL || undefined,
  obsidianVaultDir: process.env.OBSIDIAN_VAULT_DIR || undefined,
  /** Huginn, serveur d'inférence local (`HUGINN_MODE=huginn`) — undefined = `inprocess`. */
  huginn: resolveHuginnConfig(process.env),
  catalogPath: path.resolve(
    rootDir,
    process.env.CATALOG_DB_PATH || './data-pipeline/data/catalog_v0.duckdb',
  ),
  /** Cache disque des appels externes (Overpass live, Geotrek). */
  cacheDir: path.resolve(rootDir, process.env.CACHE_DIR || './data-pipeline/data/cache'),
  /** Instances Geotrek supplémentaires, URLs séparées par des virgules. */
  geotrekInstances: process.env.GEOTREK_INSTANCES || undefined,
  /** URL du serveur GraphHopper local (V2) — undefined = non configuré, repli ORS/IGN. */
  graphhopperUrl: process.env.GRAPHHOPPER_URL || undefined,
  /** Dossier racine du fond hors-ligne partagé `geodata` (ADR-0001). */
  basemapDir: path.resolve(rootDir, expandTilde(process.env.ECO_BASEMAP_DIR || '~/geodata/basemap')),
  tripsDir: path.resolve(rootDir, process.env.TRIPS_DIR || './trips'),
  settingsFile: path.resolve(rootDir, process.env.SETTINGS_FILE || './settings.json'),
};
