/** Cache disque JSON générique pour les appels externes (Overpass live, Geotrek…). */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { writeAtomic } from './fs-atomic';

/** Clé de cache stable à partir de parties lisibles. */
export function cacheKey(...parts: (string | number)[]): string {
  return createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 20);
}

/** Lit une entrée de cache si elle existe et n'est pas périmée, sinon null. */
export async function readCache<T>(dir: string, key: string, ttlMs: number): Promise<T | null> {
  const file = path.join(dir, `${key}.json`);
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(await readFile(file, 'utf8')) as { fetchedAt: number; data: T };
    if (typeof raw.fetchedAt !== 'number' || Date.now() - raw.fetchedAt > ttlMs) return null;
    return raw.data;
  } catch {
    return null;
  }
}

/** Écrit une entrée de cache (atomique). */
export async function writeCache<T>(dir: string, key: string, data: T): Promise<void> {
  await writeAtomic(path.join(dir, `${key}.json`), JSON.stringify({ fetchedAt: Date.now(), data }));
}
