import { rm } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  await rm('.e2e-trips', { recursive: true, force: true });
});

const MOCK_BASEMAP = {
  available: false,
  reason: 'dir_absent',
  dataVersion: null,
  terrain: false,
  terrainReason: null,
  archives: [],
  glyphsUrl: null,
  fontstacks: [],
  spriteUrl: null,
  inputs: [],
};

const MOCK_SUGGESTION = {
  trailId: 'osm-rel-99',
  osmRelationId: 99,
  sourceType: 'osm_relation',
  name: 'Boucle des Falaises',
  kind: 'loop',
  distanceMeters: 9200,
  elevationGainMeters: 185,
  elevationLossMeters: 185,
  estimatedDurationMin: 145,
  difficulty: 'moderate',
  pavedRatio: 0.08,
  surfaceUnknownRatio: 0.05,
  dogPolicy: 'leashed',
  inReserve: false,
  start: { lat: 49.51, lng: 1.18 },
  estimatedDriveMin: 24,
  geometry: {
    type: 'LineString',
    coordinates: [
      [1.18, 49.51],
      [1.2, 49.52],
      [1.19, 49.53],
      [1.18, 49.51],
    ] as [number, number][],
  },
  scores: {
    total: 0.86,
    scenic: 0.88,
    isolation: 0.78,
    heritage: 0.62,
    novelty: 1,
    pavedPenalty: 0.03,
  },
  noveltyStatus: 'new',
  explanation: {
    positives: ['Paysage marqué (forêt, relief ou eau)', 'Très peu de bitume (8 %)'],
    tradeoffs: [],
    uncertainties: ['DOG_ACCESS_UNKNOWN'],
  },
  provenance: {
    snapshotId: 'normandie-e2e',
    regionName: 'Normandie',
    sources: ['© OpenStreetMap contributors (ODbL)', 'IGN RGE ALTI'],
    sourceType: 'osm_relation',
    osmRelationId: 99,
  },
};

const MOCK_BONUS_STOP = {
  placeId: 'osm:node:555',
  name: 'Château-Gaillard',
  category: 'heritage',
  location: { lat: 49.485, lng: 1.14 },
  detourMin: 4,
  detourKm: 2.2,
  distanceFromTrailKm: 3.1,
  attribution: '© OpenStreetMap contributors (ODbL)',
};

async function mockGoAndDiscoverRoutes(page: import('@playwright/test').Page) {
  await page.route('**/api/basemap', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(MOCK_BASEMAP),
    });
  });

  await page.route('**/api/discover', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          totalMatching: 1,
          isochroneSource: 'radius-fallback',
          snapshotId: 'normandie-e2e',
          suggestions: [MOCK_SUGGESTION],
        }),
      });
    } else {
      await route.continue();
    }
  });

  await page.route('**/api/discover/bonus-stops*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([MOCK_BONUS_STOP]),
    });
  });
}

test('affiche l’état vide sur /go', async ({ page }) => {
  await mockGoAndDiscoverRoutes(page);
  await page.goto('/go');
  await expect(page.getByRole('heading', { name: 'Go — mode terrain' })).toBeVisible();
  await expect(page.getByText(/Aucune escapade préparée hors-ligne/)).toBeVisible();
});

test('prépare un pack hors-ligne, le consulte sur desktop et mobile, puis le supprime', async ({
  page,
}) => {
  await mockGoAndDiscoverRoutes(page);

  // 1. Préparer hors-ligne depuis /decouvrir.
  await page.goto('/decouvrir');
  await expect(page.getByText('Boucle des Falaises')).toBeVisible();
  await page.getByRole('button', { name: /Préparer l.escapade/ }).click();
  await expect(page.getByText('Chronologie porte-à-porte')).toBeVisible();

  await page.locator('button', { hasText: 'Préparer hors-ligne' }).click();
  await expect(page.getByText(/prête hors-ligne/)).toBeVisible();

  // 2. Navigation vers /go sur desktop : pack actif, Recentrer et Exporter le GPX visibles.
  await page.getByRole('link', { name: 'Go' }).click();
  await expect(page).toHaveURL(/\/go$/);
  await expect(page.getByRole('heading', { name: 'Go — mode terrain' })).toBeVisible();
  await expect(page.getByText('Escapade — Boucle des Falaises').first()).toBeVisible();

  const recenterButton = page.getByRole('button', { name: 'Recentrer sur la trace' });
  await expect(recenterButton).toBeVisible();
  await recenterButton.click();

  await expect(page.getByRole('button', { name: 'Exporter le GPX' })).toBeVisible();

  // 3. Responsive mobile (390×844) : carte plein écran + bottom sheet à 2 crans.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.maplibregl-map')).toBeVisible();

  const expandButton = page.getByRole('button', { name: 'Déplier le panneau' });
  await expect(expandButton).toBeVisible();
  await expect(expandButton).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Recentrer sur la trace' })).toBeVisible();

  await expandButton.click();
  const collapseButton = page.getByRole('button', { name: 'Replier le panneau' });
  await expect(collapseButton).toBeVisible();
  await expect(collapseButton).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Exporter le GPX' })).toBeVisible();

  await collapseButton.click();
  await expect(page.getByRole('button', { name: 'Déplier le panneau' })).toBeVisible();

  // 4. Re-déplier puis supprimer le pack via ConfirmationDialog et revenir à l'état vide.
  await page.getByRole('button', { name: 'Déplier le panneau' }).click();
  await page.getByRole('button', { name: /Supprimer le pack Escapade — Boucle des Falaises/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click();

  await expect(page.getByText(/Aucune escapade préparée hors-ligne/)).toBeVisible();
});
