import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * V6 — Sert le fond PMTiles hors-ligne (offline/tiles.pmtiles) avec support
 * HTTP Range, indispensable au protocole PMTiles (lectures par octets).
 */

export type OfflineStatus = {
  available: boolean;
  /** Taille du fichier en octets, 0 si absent. */
  bytes: number;
};

export function offlineStatus(rootDir: string): OfflineStatus {
  const file = path.join(rootDir, 'offline', 'tiles.pmtiles');
  if (!existsSync(file)) return { available: false, bytes: 0 };
  return { available: true, bytes: statSync(file).size };
}

/** Lit une plage d'octets [start, end] du PMTiles. Renvoie null si le fichier est absent. */
export async function readPmtileRange(
  rootDir: string,
  rangeHeader: string | undefined,
): Promise<{ stream: ReturnType<typeof createReadStream>; start: number; end: number; size: number } | null> {
  const file = path.join(rootDir, 'offline', 'tiles.pmtiles');
  if (!existsSync(file)) return null;
  const size = statSync(file).size;
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader ?? '');
  if (!match) {
    return { stream: createReadStream(file), start: 0, end: size - 1, size };
  }
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2] || 0));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start >= size || start > end) return null;
  return { stream: createReadStream(file, { start, end }), start, end, size };
}
