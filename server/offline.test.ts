import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { offlineStatus, readPmtileRange } from './offline';

const baseUrl = 'http://127.0.0.1:5174';

describe('V6 — fond PMTiles hors-ligne', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'itinera-offline-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const makeApp = () =>
    createApp({
      tripsDir: path.join(dir, 'trips'), // offline/ est à côté de trips/
      health: () => ({
        ors: 'missing',
        obsidian: 'missing',
        assistant: 'missing',
        assistantProviders: [],
      }),
    });

  it('offlineStatus : absent par défaut', async () => {
    expect(offlineStatus(dir)).toEqual({ available: false, bytes: 0 });
    const app = makeApp();
    const res = await app.request(`${baseUrl}/api/offline/status`, {
      headers: { host: '127.0.0.1:5174' },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ available: false, bytes: 0 });
  });

  it('sert le PMTiles en entier (200) et par plage (206) avec content-range', async () => {
    // Écrit un faux PMTiles de 10 000 octets à côté de trips/.
    await mkdir(path.join(dir, 'offline'), { recursive: true });
    const content = Buffer.alloc(10_000, 7);
    await writeFile(path.join(dir, 'offline', 'tiles.pmtiles'), content);
    expect(offlineStatus(dir)).toEqual({ available: true, bytes: 10_000 });

    const app = makeApp();

    // 1. Requête sans Range → 200 + fichier complet.
    const full = await app.request(`${baseUrl}/offline/tiles.pmtiles`, {
      headers: { host: '127.0.0.1:5174' },
    });
    expect(full.status).toBe(200);
    expect(full.headers.get('accept-ranges')).toBe('bytes');
    expect(full.headers.get('content-length')).toBe('10000');
    expect(Buffer.from(await full.arrayBuffer())).toEqual(content);

    // 2. Requête Range bytes=100-199 → 206 + content-range + 100 octets.
    const partial = await app.request(`${baseUrl}/offline/tiles.pmtiles`, {
      headers: { host: '127.0.0.1:5174', range: 'bytes=100-199' },
    });
    expect(partial.status).toBe(206);
    expect(partial.headers.get('content-range')).toBe('bytes 100-199/10000');
    expect(partial.headers.get('content-length')).toBe('100');
    expect(Buffer.from(await partial.arrayBuffer())).toEqual(content.subarray(100, 200));

    // 3. Suffix range bytes=-500 → derniers 500 octets.
    const suffix = await app.request(`${baseUrl}/offline/tiles.pmtiles`, {
      headers: { host: '127.0.0.1:5174', range: 'bytes=-500' },
    });
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get('content-range')).toBe('bytes 9500-9999/10000');

    // 4. Statut exposé par l'API.
    const status = await app.request(`${baseUrl}/api/offline/status`, {
      headers: { host: '127.0.0.1:5174' },
    });
    expect(await status.json()).toEqual({ available: true, bytes: 10_000 });
  });

  it('renvoie 404 si le PMTiles est absent', async () => {
    const app = makeApp();
    const res = await app.request(`${baseUrl}/offline/tiles.pmtiles`, {
      headers: { host: '127.0.0.1:5174' },
    });
    expect(res.status).toBe(404);
  });

  it('readPmtileRange : gère les plages invalides', async () => {
    await mkdir(path.join(dir, 'offline'), { recursive: true });
    await writeFile(path.join(dir, 'offline', 'tiles.pmtiles'), Buffer.alloc(100, 1));
    // Range au-delà de la taille → null
    expect(await readPmtileRange(dir, 'bytes=500-600')).toBeNull();
    // Range valide
    const ok = await readPmtileRange(dir, 'bytes=0-49');
    expect(ok?.start).toBe(0);
    expect(ok?.end).toBe(49);
    expect(ok?.size).toBe(100);
  });
});
