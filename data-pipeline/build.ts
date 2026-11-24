/**
 * Construit le catalogue : `npm run catalog:build`.
 * Étapes : 01 ingestion OSM (un ou plusieurs extraits Geofabrik, téléchargés
 * si absents) → 02 grille H3 → 03 itinéraires (relations OSM uniquement).
 * Le catalogue est écrit dans un fichier temporaire puis renommé (atomique).
 *
 * Régions : France entière par défaut ; `ITINERA_REGIONS=haute-normandie,corse`
 * pour un build rapide (voir config.ts).
 */
import { existsSync } from 'node:fs';
import { createWriteStream } from 'node:fs';
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { buildH3Grid } from './02_build_h3_grid';
import { extractTrails } from './03_extract_loops';
import {
  BUILD_REPORT_PATH,
  CATALOG_PATH,
  H3_RESOLUTION,
  REGIONS,
  REGION_NAME,
} from './config';
import { openCatalog, rows, runSqlFile } from './lib/duck';
import { ElevationService } from './lib/elevation';

const only = process.argv[2];
const tmpPath = `${CATALOG_PATH}.building`;
const timings: Record<string, number> = {};

async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  const start = performance.now();
  console.log(`→ ${name}`);
  const result = await run();
  timings[name] = Math.round((performance.now() - start) / 1000);
  console.log(`  ${name} : ${timings[name]} s`);
  return result;
}

/** Télécharge un extrait Geofabrik s'il manque (streaming, pas de limite mémoire). */
async function ensurePbf(region: (typeof REGIONS)[number]): Promise<void> {
  if (existsSync(region.pbfPath)) return;
  console.log(`→ téléchargement ${region.pbfUrl} (${region.name})`);
  await mkdir(path.dirname(region.pbfPath), { recursive: true });
  const response = await fetch(region.pbfUrl);
  if (!response.ok || !response.body) {
    throw new Error(`Téléchargement de ${region.pbfUrl} échoué (HTTP ${response.status})`);
  }
  await pipeline(
    Readable.fromWeb(response.body as unknown as Parameters<typeof Readable.fromWeb>[0]),
    createWriteStream(region.pbfPath),
  );
}

// `--from 02` reprend un build interrompu (le `.building` s'il existe, sinon le
// catalogue existant) pour itérer sur une étape.
const resume = only === '--from-02' || only === '--from-03';
if (resume) {
  if (!existsSync(tmpPath)) await copyFile(CATALOG_PATH, tmpPath);
} else {
  await rm(tmpPath, { force: true });
  for (const region of REGIONS) {
    await step(`téléchargement ${region.name}`, () => ensurePbf(region));
  }
}

// ST_ReadOSM n'accepte qu'un seul fichier : on unionne un SELECT par extrait.
const pbfList = `(${REGIONS.map(
  (r) => `SELECT * FROM ST_ReadOSM('${r.pbfPath.replaceAll("'", "''")}')`,
).join(' UNION ALL BY NAME ')})`;

const db = await openCatalog(tmpPath);
const elevation = new ElevationService();
await elevation.load();

const start = performance.now();
if (!resume) {
  await step('01 ingestion OSM', () =>
    runSqlFile(db, '01_ingest_osm.sql', { pbf_list: pbfList, h3_resolution: H3_RESOLUTION }),
  );
}
if (only !== '--from-03') await step('02 grille H3', () => buildH3Grid(db, elevation));
await step('03 itinéraires', () => extractTrails(db, elevation));
await elevation.save();

const snapshotId = `${REGION_NAME}-${new Date().toISOString().slice(0, 10)}`;
await db.run(`
  CREATE OR REPLACE TABLE catalog_meta AS SELECT
    '${snapshotId}' AS snapshot_id,
    '${REGION_NAME}' AS region_name,
    TIMESTAMP '${new Date().toISOString().replace('T', ' ').slice(0, 19)}' AS osm_timestamp,
    'IGN RGE ALTI (Géoplateforme)' AS dem_source,
    current_timestamp AS created_at;
`);
const counts = await rows(
  db,
  `SELECT (SELECT count(*) FROM places) AS places, (SELECT count(*) FROM h3_cells) AS cells,
          (SELECT count(*) FROM reference_trails) AS trails`,
);

// Compactage final : seules les tables lues au runtime sont conservées dans le
// catalogue livré (reference_trails, places, catalog_meta ≈ 0,5 Go après checkpoint).
// Les tables intermédiaires du build (géométries OSM brutes, membres de relations,
// grille H3) alourdissaient le fichier à ~4,5 Go. Conséquence : un `--from-03`
// ultérieur repart du catalogue final compact et doit repartir d'un build complet.
await db.run(`
  DROP TABLE IF EXISTS ways;
  DROP TABLE IF EXISTS trail_members;
  DROP TABLE IF EXISTS trail_relations;
  DROP TABLE IF EXISTS landcover;
  DROP TABLE IF EXISTS lines;
  DROP TABLE IF EXISTS cells;
  DROP TABLE IF EXISTS cell_features;
  DROP TABLE IF EXISTS h3_cells;
`);
await db.run('CHECKPOINT');
db.closeSync();

await rename(tmpPath, CATALOG_PATH);
await rm(`${tmpPath}.wal`, { force: true });

const totalS = Math.round((performance.now() - start) / 1000);
const report = { snapshotId, regions: REGIONS.map((r) => r.name), totalS, timings, elevationRequests: elevation.requests, ...counts[0] };
await writeFile(BUILD_REPORT_PATH, JSON.stringify(report, null, 2));
console.log(report);
