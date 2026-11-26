import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BASEMAP_MANIFEST_SCHEMA_SHA256, BasemapInfoSchema } from '../shared/schema';
import { createApp } from './app';
import {
  BASEMAP_SCHEMA_PATH,
  resolveBasemap,
  toBasemapHealth,
  toBasemapInfo,
  validateBasemapManifest,
} from './basemap';

const baseUrl = 'http://127.0.0.1:5174';

function sha256Hex(buf: Buffer | string): string {
  return createHash('sha256').update(buf).digest('hex');
}

type FixtureVersionOpts = {
  dataVersion?: string;
  worldBytes?: Buffer;
  regionalBytes?: Buffer;
  omitArchive?: 'base_world' | 'base_regional';
  overrideManifest?: (m: Record<string, unknown>) => void;
};

async function createVersionDir(
  baseDir: string,
  versionName: string,
  opts: FixtureVersionOpts = {},
): Promise<{
  versionDir: string;
  worldBytes: Buffer;
  regionalBytes: Buffer;
  dataVersion: string;
}> {
  const dataVersion = opts.dataVersion ?? versionName;
  const versionDir = path.join(baseDir, versionName);
  const worldBytes = opts.worldBytes ?? Buffer.from('PMTilesWorld-' + 'A'.repeat(1000));
  const regionalBytes = opts.regionalBytes ?? Buffer.from('PMTilesRegional-' + 'B'.repeat(2000));

  await mkdir(path.join(versionDir, 'glyphs', 'Noto Sans Regular'), { recursive: true });
  await mkdir(path.join(versionDir, 'sprites'), { recursive: true });
  await mkdir(path.join(versionDir, 'coverage'), { recursive: true });

  await writeFile(path.join(versionDir, 'base_world.pmtiles'), worldBytes);
  await writeFile(path.join(versionDir, 'base_regional.pmtiles'), regionalBytes);
  await writeFile(
    path.join(versionDir, 'glyphs', 'Noto Sans Regular', '0-255.pbf'),
    Buffer.from([0x0a, 0x0b, 0x0c]),
  );
  await writeFile(path.join(versionDir, 'sprites', 'light.json'), JSON.stringify({ icon: {} }));
  await writeFile(path.join(versionDir, 'sprites', 'light@2x.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  await writeFile(
    path.join(versionDir, 'coverage', 'regional.geojson'),
    JSON.stringify({ type: 'FeatureCollection', features: [] }),
  );
  await writeFile(path.join(versionDir, 'secret.txt'), 'do-not-serve');

  const archives = [
    ...(opts.omitArchive === 'base_world'
      ? []
      : [
          {
            id: 'base_world',
            path: 'base_world.pmtiles',
            kind: 'vector',
            schema: { name: 'protomaps-basemap', major: 4 },
            bbox: [-180, -85, 180, 85],
            minzoom: 0,
            maxzoom: 6,
            sha256: sha256Hex(worldBytes),
            bytes: worldBytes.length,
            attribution: '© OpenStreetMap contributors · Protomaps',
          },
        ]),
    ...(opts.omitArchive === 'base_regional'
      ? []
      : [
          {
            id: 'base_regional',
            path: 'base_regional.pmtiles',
            kind: 'vector',
            schema: { name: 'protomaps-basemap', major: 4 },
            bbox: [-5.7, 41.0, 10.0, 51.45],
            minzoom: 0,
            maxzoom: 15,
            coverage: 'coverage/regional.geojson',
            sha256: sha256Hex(regionalBytes),
            bytes: regionalBytes.length,
            attribution: '© OpenStreetMap contributors · Protomaps',
          },
        ]),
  ];

  const manifest: Record<string, unknown> = {
    manifestVersion: 1,
    dataVersion,
    builtAt: '2026-11-24T21:28:29Z',
    archives,
    glyphs: {
      urlTemplate: 'glyphs/{fontstack}/{range}.pbf',
      fontstacks: ['Noto Sans Regular', 'Noto Sans Medium'],
    },
    sprites: [{ id: 'light', path: 'sprites/light' }],
    inputs: [{ name: 'protomaps-build', version: '20261123', license: 'ODbL-1.0' }],
  };

  opts.overrideManifest?.(manifest);
  await writeFile(path.join(versionDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  return { versionDir, worldBytes, regionalBytes, dataVersion };
}

describe('basemap partagé geodata (ADR-0001)', () => {
  let dir: string;
  let basemapDir: string;
  let tripsDir: string;
  const roPaths: string[] = [];

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'itinera-basemap-'));
    basemapDir = path.join(dir, 'basemap');
    tripsDir = path.join(dir, 'trips');
  });

  afterEach(async () => {
    for (const p of roPaths.splice(0)) {
      await chmod(p, 0o755).catch(() => undefined);
    }
    await rm(dir, { recursive: true, force: true });
  });

  const makeApp = (overrideBasemapDir = basemapDir) =>
    createApp({
      tripsDir,
      basemapDir: overrideBasemapDir,
      health: () => ({
        ors: 'missing',
        obsidian: 'missing',
        assistant: 'missing',
        assistantProviders: [],
      }),
    });

  it('schéma vendored identique octet pour octet et manifest.example.json valide', async () => {
    const schemaBytes = await readFile(BASEMAP_SCHEMA_PATH);
    expect(sha256Hex(schemaBytes)).toBe(BASEMAP_MANIFEST_SCHEMA_SHA256);

    const examplePath = path.resolve(
      path.dirname(BASEMAP_SCHEMA_PATH),
      'manifest.example.json',
    );
    const example = JSON.parse(await readFile(examplePath, 'utf8'));
    expect(validateBasemapManifest(example).ok).toBe(true);
  });

  it('resolveBasemap : gère chaque cas d’erreur sans lever d’exception', async () => {
    // dir_absent
    expect(resolveBasemap(basemapDir)).toMatchObject({ available: false, reason: 'dir_absent' });

    // current_missing
    await mkdir(basemapDir, { recursive: true });
    expect(resolveBasemap(basemapDir)).toMatchObject({
      available: false,
      reason: 'current_missing',
    });

    // current_outside_base_dir
    const outside = path.join(dir, 'outside');
    await mkdir(outside, { recursive: true });
    await symlink(outside, path.join(basemapDir, 'current'));
    expect(resolveBasemap(basemapDir)).toMatchObject({
      available: false,
      reason: 'current_outside_base_dir',
    });
    await unlink(path.join(basemapDir, 'current'));

    // manifest_missing
    const v1 = path.join(basemapDir, '2026.11.0');
    await mkdir(v1, { recursive: true });
    await symlink('2026.11.0', path.join(basemapDir, 'current'));
    expect(resolveBasemap(basemapDir)).toMatchObject({
      available: false,
      reason: 'manifest_missing',
    });

    // manifest_unreadable
    await writeFile(path.join(v1, 'manifest.json'), '{not json');
    expect(resolveBasemap(basemapDir)).toMatchObject({
      available: false,
      reason: 'manifest_unreadable',
    });

    // manifest_invalid : champ requis manquant
    await writeFile(path.join(v1, 'manifest.json'), JSON.stringify({ manifestVersion: 1 }));
    const missingField = resolveBasemap(basemapDir);
    expect(missingField.available).toBe(false);
    expect(missingField.reason).toMatch(/^manifest_invalid:/);

    // manifest_invalid : date ISO débordante (2026-02-30)
    await createVersionDir(basemapDir, '2026.11.1', {
      overrideManifest: (m) => {
        m.builtAt = '2026-02-30T10:00:00Z';
      },
    });
    await unlink(path.join(basemapDir, 'current'));
    await symlink('2026.11.1', path.join(basemapDir, 'current'));
    expect(resolveBasemap(basemapDir)).toMatchObject({
      available: false,
      reason: 'manifest_invalid:builtAt',
    });

    // manifest_invalid : id d'archive inconnu
    await createVersionDir(basemapDir, '2026.11.2', {
      overrideManifest: (m) => {
        const archives = m.archives as Array<Record<string, unknown>>;
        archives[0]!.id = 'unknown_archive';
      },
    });
    await unlink(path.join(basemapDir, 'current'));
    await symlink('2026.11.2', path.join(basemapDir, 'current'));
    const badId = resolveBasemap(basemapDir);
    expect(badId.available).toBe(false);
    expect(badId.reason).toMatch(/^manifest_invalid:/);

    // archive_absent:base_regional
    await createVersionDir(basemapDir, '2026.11.3', { omitArchive: 'base_regional' });
    await unlink(path.join(basemapDir, 'current'));
    await symlink('2026.11.3', path.join(basemapDir, 'current'));
    expect(resolveBasemap(basemapDir)).toMatchObject({
      available: false,
      reason: 'archive_absent:base_regional',
    });

    // unsupported_schema:base_regional:protomaps-basemap@5
    await createVersionDir(basemapDir, '2026.11.4', {
      overrideManifest: (m) => {
        const archives = m.archives as Array<{ id: string; schema: { name: string; major: number } }>;
        const reg = archives.find((a) => a.id === 'base_regional')!;
        reg.schema.major = 5;
      },
    });
    await unlink(path.join(basemapDir, 'current'));
    await symlink('2026.11.4', path.join(basemapDir, 'current'));
    expect(resolveBasemap(basemapDir)).toMatchObject({
      available: false,
      reason: 'unsupported_schema:base_regional:protomaps-basemap@5',
    });

    // archive_missing:base_regional
    await createVersionDir(basemapDir, '2026.11.5');
    await unlink(path.join(basemapDir, '2026.11.5', 'base_regional.pmtiles'));
    await unlink(path.join(basemapDir, 'current'));
    await symlink('2026.11.5', path.join(basemapDir, 'current'));
    expect(resolveBasemap(basemapDir)).toMatchObject({
      available: false,
      reason: 'archive_missing:base_regional',
    });

    // archive_size_mismatch:base_regional
    await createVersionDir(basemapDir, '2026.11.6');
    await writeFile(path.join(basemapDir, '2026.11.6', 'base_regional.pmtiles'), Buffer.from('short'));
    await unlink(path.join(basemapDir, 'current'));
    await symlink('2026.11.6', path.join(basemapDir, 'current'));
    expect(resolveBasemap(basemapDir)).toMatchObject({
      available: false,
      reason: 'archive_size_mismatch:base_regional',
    });
  });

  it('resolveBasemap : lecture seule stricte même si le dossier est 0o555', async () => {
    await mkdir(basemapDir, { recursive: true });
    const { versionDir } = await createVersionDir(basemapDir, '2026.11.0');
    await symlink('2026.11.0', path.join(basemapDir, 'current'));

    await chmod(versionDir, 0o555);
    await chmod(basemapDir, 0o555);
    roPaths.push(basemapDir, versionDir);

    const state = resolveBasemap(basemapDir);
    expect(state.available).toBe(true);
    expect(state.dataVersion).toBe('2026.11.0');
    expect(toBasemapHealth(state)).toEqual({
      available: true,
      reason: null,
      dataVersion: '2026.11.0',
      terrain: false,
      terrainReason: 'archive_absent:terrain_regional',
    });

    const info = toBasemapInfo(state);
    expect(info.archives.map((a) => a.id)).toEqual(['base_world', 'base_regional']);
    expect(info.glyphsUrl).toBe('/basemap/2026.11.0/glyphs/{fontstack}/{range}.pbf');
    expect(info.spriteUrl).toBe('/basemap/2026.11.0/sprites/light');
  });

  it('routes /api/basemap, /api/health et /basemap/:dataVersion/* (200/206/416/If-Range/HEAD/404/403)', async () => {
    // 1. Indisponible → /api/basemap renvoie available: false et /basemap/* renvoie 404.
    const emptyApp = makeApp();
    const resUnavail = await emptyApp.request(`${baseUrl}/api/basemap`, {
      headers: { host: '127.0.0.1:5174' },
    });
    expect(resUnavail.status).toBe(200);
    expect(BasemapInfoSchema.parse(await resUnavail.json())).toMatchObject({
      available: false,
      reason: 'dir_absent',
    });
    const res404 = await emptyApp.request(`${baseUrl}/basemap/2026.11.0/base_world.pmtiles`, {
      headers: { host: '127.0.0.1:5174' },
    });
    expect(res404.status).toBe(404);

    // 2. Disponible → préparation des versions 2026.11.0 et 2026.12.0.
    await mkdir(basemapDir, { recursive: true });
    const v1 = await createVersionDir(basemapDir, '2026.11.0');
    await createVersionDir(basemapDir, '2026.12.0');
    await symlink('2026.11.0', path.join(basemapDir, 'current'));

    // Symlink piégé à l'intérieur du dossier de version pointant à l'extérieur.
    const secretOutside = path.join(dir, 'outside-secret.json');
    await writeFile(secretOutside, '{"secret":true}');
    await symlink(secretOutside, path.join(v1.versionDir, 'sprites', 'escape.json'));

    const app = makeApp();

    // Épinglage au démarrage : basculer `current` vers 2026.12.0 après createApp ne change rien.
    await unlink(path.join(basemapDir, 'current'));
    await symlink('2026.12.0', path.join(basemapDir, 'current'));

    const infoRes = await app.request(`${baseUrl}/api/basemap`, {
      headers: { host: '127.0.0.1:5174' },
    });
    expect(infoRes.status).toBe(200);
    const info = BasemapInfoSchema.parse(await infoRes.json());
    expect(info.available).toBe(true);
    expect(info.dataVersion).toBe('2026.11.0');

    const healthRes = await app.request(`${baseUrl}/api/health`, {
      headers: { host: '127.0.0.1:5174' },
    });
    expect(await healthRes.json()).toMatchObject({
      basemap: { available: true, dataVersion: '2026.11.0' },
    });

    // Version non épinglée → 404.
    const wrongVersion = await app.request(`${baseUrl}/basemap/2026.12.0/base_world.pmtiles`, {
      headers: { host: '127.0.0.1:5174' },
    });
    expect(wrongVersion.status).toBe(404);

    // 200 complet + headers immuables.
    const worldUrl = `${baseUrl}/basemap/2026.11.0/base_world.pmtiles`;
    const full = await app.request(worldUrl, { headers: { host: '127.0.0.1:5174' } });
    expect(full.status).toBe(200);
    expect(full.headers.get('content-type')).toBe('application/vnd.pmtiles');
    expect(full.headers.get('accept-ranges')).toBe('bytes');
    expect(full.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    const etag = full.headers.get('etag');
    expect(etag).toBeTruthy();
    expect(Buffer.from(await full.arrayBuffer())).toEqual(v1.worldBytes);

    // HEAD → 200 sans corps.
    const head = await app.request(worldUrl, {
      method: 'HEAD',
      headers: { host: '127.0.0.1:5174' },
    });
    expect(head.status).toBe(200);
    expect(head.headers.get('content-length')).toBe(String(v1.worldBytes.length));
    expect((await head.arrayBuffer()).byteLength).toBe(0);

    // 206 Range bytes=100-199.
    const partial = await app.request(worldUrl, {
      headers: { host: '127.0.0.1:5174', range: 'bytes=100-199' },
    });
    expect(partial.status).toBe(206);
    expect(partial.headers.get('content-range')).toBe(`bytes 100-199/${v1.worldBytes.length}`);
    expect(Buffer.from(await partial.arrayBuffer())).toEqual(v1.worldBytes.subarray(100, 200));

    // 206 Suffix Range bytes=-50.
    const suffix = await app.request(worldUrl, {
      headers: { host: '127.0.0.1:5174', range: 'bytes=-50' },
    });
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get('content-range')).toBe(
      `bytes ${v1.worldBytes.length - 50}-${v1.worldBytes.length - 1}/${v1.worldBytes.length}`,
    );

    // 416 Range hors bornes.
    const oob = await app.request(worldUrl, {
      headers: { host: '127.0.0.1:5174', range: 'bytes=50000-60000' },
    });
    expect(oob.status).toBe(416);
    expect(oob.headers.get('content-range')).toBe(`bytes */${v1.worldBytes.length}`);

    // If-Range correspondant → 206 ; non correspondant → 200 complet.
    const ifRangeMatch = await app.request(worldUrl, {
      headers: { host: '127.0.0.1:5174', range: 'bytes=0-9', 'if-range': etag! },
    });
    expect(ifRangeMatch.status).toBe(206);

    const ifRangeMismatch = await app.request(worldUrl, {
      headers: { host: '127.0.0.1:5174', range: 'bytes=0-9', 'if-range': '"stale-etag"' },
    });
    expect(ifRangeMismatch.status).toBe(200);
    expect((await ifRangeMismatch.arrayBuffer()).byteLength).toBe(v1.worldBytes.length);

    // Fichiers whitelistés (manifest, glyphs, sprites, coverage).
    const manifestRes = await app.request(`${baseUrl}/basemap/2026.11.0/manifest.json`, {
      headers: { host: '127.0.0.1:5174' },
    });
    expect(manifestRes.status).toBe(200);
    expect(manifestRes.headers.get('content-type')).toBe('application/json');

    const glyphRes = await app.request(
      `${baseUrl}/basemap/2026.11.0/glyphs/Noto%20Sans%20Regular/0-255.pbf`,
      { headers: { host: '127.0.0.1:5174' } },
    );
    expect(glyphRes.status).toBe(200);
    expect(glyphRes.headers.get('content-type')).toBe('application/x-protobuf');

    const spritePngRes = await app.request(`${baseUrl}/basemap/2026.11.0/sprites/light@2x.png`, {
      headers: { host: '127.0.0.1:5174' },
    });
    expect(spritePngRes.status).toBe(200);
    expect(spritePngRes.headers.get('content-type')).toBe('image/png');

    const coverageRes = await app.request(
      `${baseUrl}/basemap/2026.11.0/coverage/regional.geojson`,
      { headers: { host: '127.0.0.1:5174' } },
    );
    expect(coverageRes.status).toBe(200);
    expect(coverageRes.headers.get('content-type')).toBe('application/geo+json');

    // Rejets 404 : traversal, fichier hors whitelist, symlink sortant.
    for (const badPath of [
      '/basemap/2026.11.0/../2026.12.0/manifest.json',
      '/basemap/2026.11.0/%2e%2e/2026.12.0/manifest.json',
      '/basemap/2026.11.0/secret.txt',
      '/basemap/2026.11.0/sprites/escape.json',
    ]) {
      const r = await app.request(`${baseUrl}${badPath}`, {
        headers: { host: '127.0.0.1:5174' },
      });
      expect(r.status).toBe(404);
    }

    // Rejets 403 : Host non local ou Origin externe.
    const badHost = await app.request(worldUrl, { headers: { host: 'evil.example:5174' } });
    expect(badHost.status).toBe(403);

    const badOrigin = await app.request(worldUrl, {
      headers: { host: '127.0.0.1:5174', origin: 'https://evil.example' },
    });
    expect(badOrigin.status).toBe(403);
  });
});
