import path from 'node:path';
import { serve } from '@hono/node-server';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { createApp } from './app';
import { env } from './env';
import { checkKeys } from './health';
import { anthropicProvider } from './assistant-anthropic';
import { openaiProvider } from './assistant-openai';
import { mistralProvider } from './assistant-mistral';
import { selectAssistants } from './assistant-huginn';
import type { IntentProviderConfig } from './intent';
import { graphhopperFromUrl } from './graphhopper';
import { CompositeCatalogSource, DuckDbCatalogSource, GeotrekCatalogSource, OsmLiveCatalogSource, PdiprCatalogSource } from './catalog-reader';
import { resolveGeotrekInstances } from './geotrek-instances';

// Mode huginn : Huginn seul (pas de repli direct, le routage de confidentialité reste à Huginn).
const assistants = selectAssistants(env.huginn, () => [
  ...(env.anthropicApiKey
    ? [anthropicProvider(new Anthropic({ apiKey: env.anthropicApiKey }))]
    : []),
  ...(env.openaiApiKey && env.openaiModel
    ? [openaiProvider(new OpenAI({ apiKey: env.openaiApiKey }), env.openaiModel)]
    : []),
  ...(env.mistralApiKey
    ? [mistralProvider(env.mistralApiKey, env.mistralModel || 'mistral-medium-latest')]
    : []),
]);

/** Fournisseur LLM direct pour la V7 (traduction d'intention) — construit uniquement en mode `inprocess`. */
const intentProvider: IntentProviderConfig | undefined = env.huginn
  ? undefined
  : (() => {
      if (env.mistralApiKey) {
        return { id: 'mistral', apiKey: env.mistralApiKey, model: env.mistralModel || 'mistral-medium-latest' };
      }
      if (env.anthropicApiKey) {
        return { id: 'anthropic', apiKey: env.anthropicApiKey, model: 'claude-opus-5-5' };
      }
      if (env.openaiApiKey && env.openaiModel) {
        return { id: 'openai', apiKey: env.openaiApiKey, model: env.openaiModel };
      }
      return undefined;
    })();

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
      graphhopperFromUrl(env.graphhopperUrl),
    )),
  assistants,
  graphhopper: graphhopperFromUrl(env.graphhopperUrl),
  intentProvider,
  huginn: env.huginn,
  basemapDir: env.basemapDir,
  autoSync: true,
  webDistDir:
    process.env.ITINERA_API_ONLY === '1'
      ? null
      : path.resolve(import.meta.dirname, '..', 'dist'),
});

const port = Number(process.env.API_PORT ?? 5181);

serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, ({ address, port }) => {
  console.log(`API Itinera sur http://${address}:${port} (voyages : ${env.tripsDir})`);
});
