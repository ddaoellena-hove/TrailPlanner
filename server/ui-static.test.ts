import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app';

describe('static dist/ serving on single port', () => {
  let tripsDir: string;
  let distDir: string;

  beforeAll(() => {
    tripsDir = mkdtempSync(join(tmpdir(), 'itinera-trips-'));
    distDir = mkdtempSync(join(tmpdir(), 'itinera-dist-'));
    mkdirSync(join(distDir, 'assets'), { recursive: true });
    writeFileSync(join(distDir, 'index.html'), '<!doctype html><title>Itinera</title><div id="root"></div>');
    writeFileSync(join(distDir, 'assets', 'app.js'), 'console.log("itinera");');
  });

  afterAll(() => {
    rmSync(tripsDir, { recursive: true, force: true });
    rmSync(distDir, { recursive: true, force: true });
  });

  it('serves index.html, static assets, SPA fallback, JSON 404 on /api/*, and 403 on foreign Host', async () => {
    const app = createApp({
      tripsDir,
      health: () => ({
        ors: 'missing',
        obsidian: 'missing',
        assistant: 'missing',
        assistantProviders: [],
      }),
      webDistDir: distDir,
    });
    const localHeaders = { host: '127.0.0.1:5181' };

    const root = await app.request('http://127.0.0.1:5181/', { headers: localHeaders });
    expect(root.status).toBe(200);
    expect(root.headers.get('content-type')).toContain('text/html');
    expect(await root.text()).toContain('<title>Itinera</title>');

    const asset = await app.request('http://127.0.0.1:5181/assets/app.js', { headers: localHeaders });
    expect(asset.status).toBe(200);
    expect(await asset.text()).toContain('console.log("itinera")');

    const spa = await app.request('http://127.0.0.1:5181/voyages/alpes', { headers: localHeaders });
    expect(spa.status).toBe(200);
    expect(await spa.text()).toContain('<title>Itinera</title>');

    const missingApi = await app.request('http://127.0.0.1:5181/api/unknown-route', { headers: localHeaders });
    expect(missingApi.status).toBe(404);
    expect(missingApi.headers.get('content-type')).toContain('application/json');

    const badHost = await app.request('http://evil.example:5181/', { headers: { host: 'evil.example:5181' } });
    expect(badHost.status).toBe(403);
  });
});
