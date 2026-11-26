import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import {
  type BasemapArchiveId,
  type BasemapArchiveInfo,
  BasemapHealthSummarySchema,
  type BasemapHealthSummary,
  BasemapInfoSchema,
  type BasemapInfo,
  type BasemapInputInfo,
} from '../shared/schema';

/** Schéma vendored octet pour octet depuis `geodata/contracts/basemap-manifest.schema.json`. */
export const BASEMAP_SCHEMA_PATH = fileURLToPath(
  new URL('../shared/vendor/geodata/basemap-manifest.schema.json', import.meta.url),
);

export const REQUIRED_ARCHIVES: readonly BasemapArchiveId[] = ['base_world', 'base_regional'];
export const OPTIONAL_ARCHIVES: readonly BasemapArchiveId[] = ['terrain_regional'];

/** Versions de schéma supportées par Itinera (`@protomaps/basemaps` v5 ↔ `protomaps-basemap` v4). */
export const SUPPORTED_SCHEMAS: Readonly<Record<string, readonly number[]>> = {
  'protomaps-basemap': [4],
  'terrain-rgb': [1],
};

const ITINERA_SPRITE_ID = 'light';

export const BASEMAP_CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.pmtiles': 'application/vnd.pmtiles',
  '.pbf': 'application/x-protobuf',
  '.json': 'application/json',
  '.png': 'image/png',
  '.geojson': 'application/geo+json',
};

type RawArchive = {
  id: BasemapArchiveId;
  path: string;
  kind: 'vector' | 'raster-dem';
  schema: { name: string; major: number };
  encoding?: 'mapbox' | 'terrarium';
  tileSize?: 256 | 512;
  bbox: [number, number, number, number];
  coverage?: string;
  minzoom: number;
  maxzoom: number;
  sha256: string;
  bytes: number;
  attribution: string;
};

export type RawBasemapManifest = {
  manifestVersion: 1;
  dataVersion: string;
  builtAt: string;
  archives: RawArchive[];
  glyphs: { urlTemplate: string; fontstacks: string[] };
  sprites: Array<{ id: string; path: string }>;
  inputs: BasemapInputInfo[];
};

export type BasemapState = {
  readonly available: boolean;
  readonly reason: string | null;
  readonly dataVersion: string | null;
  /** Chemin réel épinglé du dossier de version au démarrage (`null` si indisponible). */
  readonly root: string | null;
  readonly manifest: RawBasemapManifest | null;
  readonly terrain: boolean;
  readonly terrainReason: string | null;
};

let cachedValidator: ValidateFunction<RawBasemapManifest> | null = null;

function getValidator(): ValidateFunction<RawBasemapManifest> {
  if (!cachedValidator) {
    const schema = JSON.parse(readFileSync(BASEMAP_SCHEMA_PATH, 'utf8'));
    const ajv = new Ajv2020({ allErrors: true });
    ajv.addFormat('date-time', isValidIsoDateTime);
    cachedValidator = ajv.compile<RawBasemapManifest>(schema);
  }
  return cachedValidator;
}

const ISO_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function isValidIsoDateTime(value: string): boolean {
  const m = ISO_DATETIME_RE.exec(value);
  if (!m) return false;
  const [, y, mo, d, h, mi, s] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(s);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 60) {
    return false;
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return false;
  // Rejette les dates qui débordent silencieusement en JS (ex. 2026-02-30).
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

function errorPath(err: ErrorObject): string {
  const instance = err.instancePath.replace(/^\//, '');
  if (instance) return instance;
  const missing = (err.params as { missingProperty?: unknown } | undefined)?.missingProperty;
  if (typeof missing === 'string' && missing.length > 0) return missing;
  return '(root)';
}

/** Valide un JSON quelconque contre le schéma vendored Draft 2020-12 + date `builtAt` ISO-8601. */
export function validateBasemapManifest(
  data: unknown,
): { ok: true; manifest: RawBasemapManifest } | { ok: false; reason: string } {
  const validate = getValidator();
  if (!validate(data)) {
    const errors = [...(validate.errors ?? [])].sort((a, b) =>
      a.instancePath.localeCompare(b.instancePath),
    );
    const where = errors[0] ? errorPath(errors[0]) : '(root)';
    return { ok: false, reason: `manifest_invalid:${where}` };
  }
  if (!isValidIsoDateTime(data.builtAt)) {
    return { ok: false, reason: 'manifest_invalid:builtAt' };
  }
  return { ok: true, manifest: data };
}

function unavailable(reason: string): BasemapState {
  return {
    available: false,
    reason,
    dataVersion: null,
    root: null,
    manifest: null,
    terrain: false,
    terrainReason: null,
  };
}

function isInside(parent: string, child: string): boolean {
  return child === parent || child.startsWith(parent + path.sep);
}

function checkArchive(root: string, archive: RawArchive): string | null {
  const supportedMajors = SUPPORTED_SCHEMAS[archive.schema.name] ?? [];
  if (!supportedMajors.includes(archive.schema.major)) {
    return `unsupported_schema:${archive.id}:${archive.schema.name}@${archive.schema.major}`;
  }
  const candidate = path.join(root, archive.path);
  let target: string;
  try {
    target = realpathSync(candidate);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return `archive_missing:${archive.id}`;
    throw err;
  }
  if (!isInside(root, target)) return `archive_missing:${archive.id}`;
  const info = statSync(target);
  if (!info.isFile()) return `archive_missing:${archive.id}`;
  if (info.size !== archive.bytes) return `archive_size_mismatch:${archive.id}`;
  return null;
}

/**
 * Résout et valide `ECO_BASEMAP_DIR/current` une seule fois au démarrage.
 * Strictement lecture seule, ne lève jamais d'exception.
 */
export function resolveBasemap(basemapDir: string): BasemapState {
  const base = path.resolve(basemapDir);
  try {
    if (!existsSync(base) || !statSync(base).isDirectory()) {
      return unavailable('dir_absent');
    }
    const current = path.join(base, 'current');
    if (!existsSync(current)) {
      return unavailable('current_missing');
    }
    const realBase = realpathSync(base);
    const root = realpathSync(current);
    if (!isInside(realBase, root)) {
      return unavailable('current_outside_base_dir');
    }
    if (!statSync(root).isDirectory()) {
      return unavailable('current_missing');
    }

    const manifestPath = path.join(root, 'manifest.json');
    if (!existsSync(manifestPath) || !statSync(manifestPath).isFile()) {
      return unavailable('manifest_missing');
    }

    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch {
      return unavailable('manifest_unreadable');
    }

    const checked = validateBasemapManifest(raw);
    if (!checked.ok) return unavailable(checked.reason);
    const { manifest } = checked;

    const byId = new Map<BasemapArchiveId, RawArchive>(manifest.archives.map((a) => [a.id, a]));
    for (const id of REQUIRED_ARCHIVES) {
      const archive = byId.get(id);
      if (!archive) return unavailable(`archive_absent:${id}`);
      const problem = checkArchive(root, archive);
      if (problem) return unavailable(problem);
    }

    let terrain = false;
    let terrainReason: string | null = null;
    for (const id of OPTIONAL_ARCHIVES) {
      const archive = byId.get(id);
      if (!archive) {
        terrainReason = `archive_absent:${id}`;
        continue;
      }
      const problem = checkArchive(root, archive);
      terrain = problem === null;
      terrainReason = problem;
    }

    return {
      available: true,
      reason: null,
      dataVersion: manifest.dataVersion,
      root,
      manifest,
      terrain,
      terrainReason,
    };
  } catch (err) {
    const code =
      (err as NodeJS.ErrnoException)?.code ?? (err instanceof Error ? err.name : 'UnknownError');
    return unavailable(`io_error:${code}`);
  }
}

/** Projette l'état épinglé vers le contrat Zod public `BasemapInfo`. */
export function toBasemapInfo(state: BasemapState): BasemapInfo {
  if (!state.available || !state.dataVersion || !state.manifest) {
    return BasemapInfoSchema.parse({
      available: false,
      reason: state.reason,
      dataVersion: null,
      terrain: false,
      terrainReason: null,
      archives: [],
      glyphsUrl: null,
      fontstacks: [],
      spriteUrl: null,
      inputs: [],
    });
  }

  const baseUrl = `/basemap/${state.dataVersion}/`;
  const used: BasemapArchiveId[] = [
    ...REQUIRED_ARCHIVES,
    ...(state.terrain ? OPTIONAL_ARCHIVES : []),
  ];
  const byId = new Map(state.manifest.archives.map((a) => [a.id, a]));
  const archives: BasemapArchiveInfo[] = [];
  for (const id of used) {
    const a = byId.get(id);
    if (!a) continue;
    archives.push({
      id: a.id,
      url: `${baseUrl}${a.path}`,
      kind: a.kind,
      schemaName: a.schema.name,
      schemaMajor: a.schema.major,
      minzoom: a.minzoom,
      maxzoom: a.maxzoom,
      bbox: a.bbox,
      attribution: a.attribution,
      ...(a.encoding !== undefined ? { encoding: a.encoding } : {}),
      ...(a.tileSize !== undefined ? { tileSize: a.tileSize } : {}),
    });
  }

  const sprite = state.manifest.sprites.find((s) => s.id === ITINERA_SPRITE_ID);

  return BasemapInfoSchema.parse({
    available: true,
    reason: null,
    dataVersion: state.dataVersion,
    terrain: state.terrain,
    terrainReason: state.terrainReason,
    archives,
    glyphsUrl: `${baseUrl}${state.manifest.glyphs.urlTemplate}`,
    fontstacks: state.manifest.glyphs.fontstacks,
    spriteUrl: sprite ? `${baseUrl}${sprite.path}` : null,
    inputs: state.manifest.inputs,
  });
}

/** Résumé compact inclus dans `GET /api/health`. */
export function toBasemapHealth(state: BasemapState): BasemapHealthSummary {
  return BasemapHealthSummarySchema.parse({
    available: state.available,
    reason: state.reason,
    dataVersion: state.dataVersion,
    terrain: state.terrain,
    terrainReason: state.terrainReason,
  });
}

/** Whitelist stricte des fichiers exposés par `GET|HEAD /basemap/:dataVersion/*`. */
export function isWhitelistedBasemapPath(
  rel: string,
  archivePaths: ReadonlySet<string>,
): boolean {
  if (!rel || rel.startsWith('/') || rel.includes('\\')) return false;
  const parts = rel.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return false;

  if (rel === 'manifest.json') return true;
  if (archivePaths.has(rel)) return true;

  if (parts[0] === 'glyphs' && parts.length >= 3 && rel.endsWith('.pbf')) return true;
  if (parts[0] === 'sprites' && parts.length === 2 && (rel.endsWith('.json') || rel.endsWith('.png'))) {
    return true;
  }
  if (parts[0] === 'coverage' && parts.length === 2 && rel.endsWith('.geojson')) return true;

  return false;
}

/** Parse un en-tête `Range: bytes=...` pour un fichier de taille `size`. */
export function parseByteRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | 'unsatisfiable' | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (!trimmed.startsWith('bytes=')) return null;
  const spec = trimmed.slice('bytes='.length).trim();
  // Multi-plages non supportées ici : on ignore ou on rejette proprement.
  if (spec.includes(',')) return null;
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;
  if (size <= 0) return 'unsatisfiable';

  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'unsatisfiable';
    const start = Math.max(0, size - suffix);
    return { start, end: size - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isSafeInteger(start) || start >= size) return 'unsatisfiable';

  if (!rawEnd) {
    return { start, end: size - 1 };
  }

  const end = Math.min(Number(rawEnd), size - 1);
  if (!Number.isSafeInteger(end) || start > end) return 'unsatisfiable';
  return { start, end };
}
