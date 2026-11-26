import { OfflinePackSchema, type OfflinePack } from '../../shared/schema';

/**
 * V6 — Pack d'escapade hors-ligne stocké dans l'OPFS (Origin Private File System).
 * Le navigateur garde ces fichiers même sans réseau ; le service worker met en
 * cache les plages PMTiles visitées pendant la préparation.
 */

export type { OfflinePack };

const DIR = 'offline-packs';

async function root(): Promise<FileSystemDirectoryHandle> {
  const opfs = await navigator.storage.getDirectory();
  return opfs.getDirectoryHandle(DIR, { create: true });
}

/** Écrit (ou remplace) le pack d'une escapade dans l'OPFS. */
export async function saveOfflinePack(pack: OfflinePack): Promise<void> {
  const dir = await root();
  const file = await dir.getFileHandle(`${pack.escapadeId}.json`, { create: true });
  const writable = await file.createWritable();
  await writable.write(JSON.stringify(pack));
  await writable.close();
}

/** Liste les packs hors-ligne disponibles (id + titre + date). */
export async function listOfflinePacks(): Promise<Array<{ escapadeId: string; title: string; savedAt: string }>> {
  try {
    const dir = await root();
    const packs: Array<{ escapadeId: string; title: string; savedAt: string }> = [];
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind === 'file' && name.endsWith('.json')) {
        const file = await handle.getFile();
        const parsed = OfflinePackSchema.safeParse(JSON.parse(await file.text()));
        if (parsed.success) {
          packs.push({
            escapadeId: parsed.data.escapadeId,
            title: parsed.data.title,
            savedAt: parsed.data.savedAt,
          });
        }
      }
    }
    return packs.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}

/** Lit un pack complet par id d'escapade. */
export async function readOfflinePack(escapadeId: string): Promise<OfflinePack | null> {
  try {
    const dir = await root();
    const handle = await dir.getFileHandle(`${escapadeId}.json`);
    const file = await handle.getFile();
    const parsed = OfflinePackSchema.safeParse(JSON.parse(await file.text()));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Supprime un pack. */
export async function deleteOfflinePack(escapadeId: string): Promise<void> {
  const dir = await root();
  await dir.removeEntry(`${escapadeId}.json`);
}

/** Préchauffe le cache du service worker en lisant l'en-tête des archives PMTiles partagées. */
export async function warmTileCache(
  coordinates: [number, number][],
  archiveUrls?: string[],
): Promise<void> {
  if (coordinates.length === 0) return;
  let urls = archiveUrls;
  if (!urls) {
    try {
      const res = await fetch('/api/basemap');
      if (!res.ok) return;
      const data = (await res.json()) as {
        available?: boolean;
        archives?: Array<{ url: string; kind: string }>;
      };
      if (!data.available || !Array.isArray(data.archives)) return;
      urls = data.archives.filter((a) => a.kind === 'vector').map((a) => a.url);
    } catch {
      return;
    }
  }
  await Promise.all(
    urls.map((url) =>
      fetch(url, {
        headers: { range: 'bytes=0-262143' },
      }).catch(() => undefined),
    ),
  );
}
