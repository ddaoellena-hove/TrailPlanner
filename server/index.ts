import { serve } from '@hono/node-server';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { createApp } from './app';
import { env } from './env';
import { checkKeys } from './health';
import { anthropicProvider } from './assistant-anthropic';
import { openaiProvider } from './assistant-openai';
import { CompositeCatalogSource, DuckDbCatalogSource, GeotrekCatalogSource, OsmLiveCatalogSource, PdiprCatalogSource } from './catalog-reader';
import { resolveGeotrekInstances } from './geotrek-instances';

const assistants = [
  ...(env.anthropicApiKey
    ? [anthropicProvider(new Anthropic({ apiKey: env.anthropicApiKey }))]
    : []),
  ...(env.openaiApiKey && env.openaiModel
    ? [openaiProvider(new OpenAI({ apiKey: env.openaiApiKey }), env.openaiModel)]
    : []),
];

// Une seule vérification par démarrage : celle d'ORS consomme une requête du quota.
let health: ReturnType<typeof checkKeys> | undefined;

const app = createApp({
  tripsDir: env.tripsDir,
  settingsFile: env.settingsFile,
  orsApiKey: env.orsApiKey,
  openChargeMapKey: env.openChargeMapKey,
  obsidianVaultDir: env.obsidianVaultDir,
  catalog: new CompositeCatalogSource([
    new DuckDbCatalogSource(env.catalogPath),
    new PdiprCatalogSource(env.cacheDir),
    new OsmLiveCatalogSource(env.cacheDir),
    new GeotrekCatalogSource(resolveGeotrekInstances(env.geotrekInstances), env.cacheDir),
  ]),
  health: () =>
    (health ??= checkKeys(
      env.orsApiKey,
      env.obsidianVaultDir,
      assistants.map(({ id }) => id),
    )),
  assistants,
  autoSync: true,
});

const port = Number(process.env.API_PORT ?? 5174);

serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, ({ address, port }) => {
  console.log(`API Itinera sur http://${address}:${port} (voyages : ${env.tripsDir})`);
});
