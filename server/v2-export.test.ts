import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Hike, NewTrip, Trip } from '../shared/schema';
import { createApp } from './app';
import { parseGpx } from './gpx';
import { DEFAULT_SETTINGS } from '../shared/schema';

const baseUrl = 'http://127.0.0.1:5174';

const sampleGpx = (name: string) => `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${name}</name>
    <trkseg>
      <trkpt lat="44.7000" lon="5.9000"><ele>1200</ele></trkpt>
      <trkpt lat="44.7100" lon="5.9100"><ele>1450</ele></trkpt>
      <trkpt lat="44.7005" lon="5.9005"><ele>1205</ele></trkpt>
    </trkseg>
  </trk>
</gpx>`;

describe('V2 — Export GPX (par jour / fusionné) & Roadbook PDF', () => {
  let dir: string;
  let app: ReturnType<typeof createApp>;

  const request = (route: string, init: RequestInit = {}) =>
    app.request(`${baseUrl}${route}`, {
      ...init,
      headers: { host: '127.0.0.1:5174', ...init.headers },
    });

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'itinera-v2-'));
    app = createApp({
      tripsDir: dir,
      basemapDir: path.join(dir, 'no-basemap'),
      health: () => ({
        ors: 'missing',
        obsidian: 'missing',
        assistant: 'missing',
        assistantProviders: [],
      }),
    });
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function seedTrip(): Promise<{ trip: Trip; gpxPath: string; originalXml: string }> {
    const newTrip: NewTrip = {
      name: 'Dévoluy & Champsaur',
      startDate: '2027-07-01',
      endDate: '2027-07-02',
      withDog: true,
    };
    const created = (await (
      await request('/api/trips', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(newTrip),
      })
    ).json()) as Trip;

    const upload = async (name: string) => {
      const form = new FormData();
      form.append('file', new File([sampleGpx(name)], `${name}.gpx`, { type: 'application/gpx+xml' }));
      return (await (await request(`/api/trips/${created.slug}/gpx`, { method: 'POST', body: form })).json()) as Hike;
    };

    const h1 = await upload('Col du Festre');
    const h2 = await upload('Lac du Vallon');
    const updated: Trip = {
      ...created,
      origin: {
        id: '00000000-0000-4000-8000-000000000090',
        type: 'poi',
        name: 'Lyon 🏔️',
        location: { lat: 45.75, lng: 4.85 },
      },
      destination: {
        id: '00000000-0000-4000-8000-000000000091',
        type: 'poi',
        name: 'Lyon 🏔️',
        location: { lat: 45.75, lng: 4.85 },
      },
      hikes: [h1, h2],
      places: [
        {
          id: '00000000-0000-4000-8000-000000000099',
          type: 'lodging',
          name: 'Gîte de l’Œil',
          location: { lat: 44.71, lng: 5.92 },
          price: 90,
          bookingStatus: 'to-book',
          dogPolicy: 'allowed',
          notes: 'Pensez aux croquettes 🐕',
        },
      ],
      days: [
        {
          ...created.days[0]!,
          title: 'Première étape',
          stops: [{ id: randomUUID(), kind: 'hike', hikeId: h1.id }],
          nightPlaceId: '00000000-0000-4000-8000-000000000099',
          notes: 'Départ tôt le matin',
        },
        {
          ...created.days[1]!,
          stops: [{ id: randomUUID(), kind: 'hike', hikeId: h2.id }],
        },
      ],
      expenses: [{ id: randomUUID(), category: 'toll', label: 'Péage', amount: 18 }],
      checklist: [{ id: randomUUID(), label: 'Crème solaire', done: false }],
    };

    const putRes = await request(`/api/trips/${created.slug}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(updated),
    });
    expect(putRes.status).toBe(200);
    const saved = (await putRes.json()) as Trip;

    const gpxPath = path.join(dir, created.slug, h1.gpxFile);
    return { trip: saved, gpxPath, originalXml: await readFile(gpxPath, 'utf8') };
  }

  it('exporte le GPX fusionné et par jour sans altérer le GPX original', async () => {
    const { trip, gpxPath, originalXml } = await seedTrip();

    const merged = await request(`/api/trips/${trip.slug}/export/gpx`);
    expect(merged.status).toBe(200);
    expect(merged.headers.get('content-type')).toBe('application/gpx+xml; charset=utf-8');
    expect(merged.headers.get('content-disposition')).toBe(
      'attachment; filename="Devoluy-Champsaur.gpx"',
    );
    const mergedXml = await merged.text();
    expect(mergedXml).toContain('J1 · Col du Festre');
    expect(mergedXml).toContain('J2 · Lac du Vallon');
    expect(() => parseGpx(mergedXml, DEFAULT_SETTINGS.pace)).not.toThrow();

    const day1 = await request(`/api/trips/${trip.slug}/export/gpx?day=1&drives=1`);
    expect(day1.status).toBe(200);
    expect(day1.headers.get('content-disposition')).toBe(
      'attachment; filename="Devoluy-Champsaur-J1.gpx"',
    );
    const day1Xml = await day1.text();
    expect(day1Xml).toContain('J1 · Col du Festre');
    expect(day1Xml).toContain('J1 · Route :');
    expect(day1Xml).not.toContain('Lac du Vallon');

    const badDay = await request(`/api/trips/${trip.slug}/export/gpx?day=99`);
    expect(badDay.status).toBe(400);

    expect(await readFile(gpxPath, 'utf8')).toBe(originalXml);
  });

  it('génère un roadbook PDF A4 valide même avec accents, œ, € et emojis', async () => {
    const { trip } = await seedTrip();

    const res = await request(`/api/trips/${trip.slug}/export/roadbook.pdf`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe(
      'attachment; filename="Roadbook-Devoluy-Champsaur.pdf"',
    );

    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Buffer.from(bytes.subarray(0, 5)).toString('ascii')).toBe('%PDF-');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
  });
});
