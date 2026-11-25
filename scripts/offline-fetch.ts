/**
 * Télécharge le fond de carte PMTiles hors-ligne dans offline/tiles.pmtiles.
 *
 *   npm run offline:fetch
 *   npm run offline:fetch -- --url https://.../ma-region.pmtiles
 *
 * Par défaut : build quotidien Protomaps de la France métropolitaine.
 * Le fichier est servi par l'API avec support HTTP Range (voir server/app.ts).
 */
import { createWriteStream, existsSync, statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_URL =
  'https://build.protomaps.com/20250601/france.pmtiles';

async function main() {
  const urlArg = process.argv.find((arg) => arg.startsWith('--url='));
  const url = urlArg ? urlArg.slice('--url='.length) : DEFAULT_URL;
  const root = path.resolve(import.meta.dirname, '..');
  const dir = path.join(root, 'offline');
  const target = path.join(dir, 'tiles.pmtiles');
  await mkdir(dir, { recursive: true });
  if (existsSync(target) && statSync(target).size > 0) {
    console.log(`Déjà présent : ${target} (${(statSync(target).size / 1e6).toFixed(0)} Mo)`);
    return;
  }
  console.log(`Téléchargement de ${url} ...`);
  const response = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000) });
  if (!response.ok || !response.body) {
    throw new Error(`Échec ${response.status} pour ${url}`);
  }
  const file = createWriteStream(target);
  let received = 0;
  const total = Number(response.headers.get('content-length') ?? 0);
  for await (const chunk of response.body as ReadableStream<Uint8Array>) {
    received += chunk.byteLength;
    file.write(chunk);
    if (total > 0 && received % (50 * 1e6) < chunk.byteLength) {
      process.stdout.write(`\r${(received / 1e6).toFixed(0)} / ${(total / 1e6).toFixed(0)} Mo`);
    }
  }
  await new Promise((resolve) => file.end(resolve));
  console.log(`\nOK : ${target} (${(received / 1e6).toFixed(0)} Mo)`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
