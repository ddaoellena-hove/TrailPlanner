import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { type Context, Hono, type Next } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { stream } from 'hono/streaming';
import { z } from 'zod';
import {
  ActivityJournalUpdateSchema,
  AddEscapadeToTripRequestSchema,
  DEFAULT_SETTINGS,
  DiscoveryIntentRequestSchema,
  DiscoveryQuerySchema,
  type Health,
  IsochroneRequestSchema,
  LibraryHikeFieldsSchema,
  NewEscapadeSchema,
  NewOutingSchema,
  NewSuggestionFeedbackSchema,
  NewTripSchema,
  ObsidianActivityExportRequestSchema,
  ObsidianTripExportRequestSchema,
  type Place,
  SettingsSchema,
  SlugSchema,
  SuggestionResultSchema,
  type Stop,
  TripSchema,
} from '../shared/schema';
import { gpxFileName } from '../shared/format';
import { computeAlerts } from '../shared/alerts';
import { buildTripGpxXml, type HikeTrackPoints } from '../shared/gpx-export';
import { buildRoadbook, roadbookFileName } from '../shared/roadbook';
import { discoverTrails, zoneAround } from '../shared/discovery';
import { mergeIntentQuery } from '../shared/intent';
import { translateIntent, type IntentProviderConfig } from './intent';
import type { HuginnConfig } from './huginn';
import {
  BONUS_CATEGORY_LABELS,
  findBonusStops,
  mapCatalogDogPolicy,
  suggestionToGpxXml,
} from '../shared/escapade';
import { LibraryHikeNotFoundError, LibraryStore } from './library-store';
import { describeTrip } from '../shared/assistant-context';
import { CARNET_TITLE, buildCarnet, carnetOutcome, carnetToMarkdown } from '../shared/carnet';
import { plannedStops } from '../shared/itinerary';
import { ConversationStore, runAssistantTurn } from './assistant';
import type { AssistantProvider } from './assistant-provider';
import { findStations } from './charging';
import { findPois } from './poi';
import { tripWeather } from './weather';
import { geocode } from './geocode';
import { ActivityNotFoundError, ActivityStore, DuplicateActivityError } from './activity-store';
import { ConnectorError, FolderConnector } from './activity-connector';
import { ActivitySync, SyncError } from './activity-sync';
import { suggestEscapades, suggestRoutes } from '../shared/activity';
import {
  buildActivityExport,
  buildActivityExportBundle,
  buildActivityExportEntry,
} from '../shared/lifeos-export';
import {
  activitySportFileName,
  activitySportRelativePath,
  renderActivitySportNote,
} from '../shared/obsidian';
import { AutoSync } from './auto-sync';
import { extractGpxTrackPoints, GpxError, MAX_GPX_BYTES, parseGpx, parseRecordedGpx } from './gpx';
import { renderRoadbookPdf } from './roadbook-pdf';
import { MapLinkError, resolveMapLink } from './map-link';
import {
  ObsidianExportError,
  checkObsidianVault,
  exportActivityToObsidian,
  exportTripToObsidian,
  listObsidianProjects,
} from './obsidian';
import { computeItinerary } from './routing';
import type { GraphHopperClient } from './graphhopper';
import {
  BASEMAP_CONTENT_TYPES,
  isWhitelistedBasemapPath,
  parseByteRange,
  resolveBasemap,
  toBasemapHealth,
  toBasemapInfo,
} from './basemap';
import { env } from './env';
import { SettingsStore } from './settings-store';
import { TripNotFoundError, TripStore } from './trip-store';
import { mountUiStatic } from './ui-static';
import type { CatalogSource } from './catalog-reader';
import { UserDb } from './db';
import { EscapadeNotFoundError, EscapadeStore } from './escapade-store';
import { FeedbackStore } from './feedback-store';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

function isLocal(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname);
}

function isLocalOrigin(origin: string): boolean {
  return URL.canParse(origin) && isLocal(new URL(origin).hostname);
}

type AppOptions = {
  tripsDir: string;
  settingsFile?: string;
  health: () => Promise<Health> | Health;
  orsApiKey?: string;
  openChargeMapKey?: string;
  obsidianVaultDir?: string;
  catalog?: CatalogSource;
  assistants?: AssistantProvider[];
  /** V2 — serveur GraphHopper local (routage + isochrones). */
  graphhopper?: GraphHopperClient;
  /** V7 — fournisseur LLM pour la traduction d'intention (phrase → filtres de découverte). */
  intentProvider?: IntentProviderConfig;
  /** Huginn (`HUGINN_MODE=huginn`) — utilisé seul pour l'intention (sans repli vers `intentProvider`). */
  huginn?: HuginnConfig;
  /** Dossier racine du fond hors-ligne partagé `geodata` (défaut : `env.basemapDir`). */
  basemapDir?: string;
  /** Démarre les passages automatiques du dossier surveillé (le serveur, pas les tests). */
  autoSync?: boolean;
  /** Dossier `dist/` compilé à servir en mode port unique (null pour API seule / tests). */
  webDistDir?: string | null;
};

export function createApp({
  tripsDir,
  settingsFile,
  health,
  orsApiKey,
  openChargeMapKey,
  obsidianVaultDir,
  catalog,
  assistants = [],
  graphhopper,
  intentProvider,
  huginn,
  basemapDir,
  autoSync = false,
  webDistDir = null,
}: AppOptions) {
  const userDb = new UserDb(tripsDir, settingsFile ?? path.join(tripsDir, 'settings.json'));
  const store = new TripStore(userDb);
  const library = new LibraryStore(userDb, store);
  const activities = new ActivityStore(userDb);
  const sync = new ActivitySync(userDb, activities);
  const settings = new SettingsStore(userDb);
  const feedbacks = new FeedbackStore(userDb);
  const escapades = new EscapadeStore(userDb);
  const basemap = resolveBasemap(basemapDir ?? env.basemapDir);
  const basemapArchivePaths = new Set(basemap.manifest?.archives.map((a) => a.path) ?? []);
  if (autoSync) new AutoSync(sync, () => settings.read()).start();
  const app = new Hono();
  /** V2 — fournisseurs de routage : GraphHopper local d'abord, ORS/IGN en repli. */
  const routeProviders = { graphhopper, orsApiKey };

  // Écouter sur 127.0.0.1 ne suffit pas : un site ouvert dans le navigateur peut viser
  // cette adresse (requête cross-site ou DNS rebinding).
  const requireLocalRequest = async (c: Context, next: Next) => {
    const hostname = c.req.header('host')?.replace(/:\d+$/, '');
    const origin = c.req.header('origin');
    if (!hostname || !isLocal(hostname) || (origin && !isLocalOrigin(origin))) {
      return c.json({ error: 'Requête non locale refusée' }, 403);
    }
    await next();
  };
  app.use('/api/*', requireLocalRequest);
  app.use('/basemap/*', requireLocalRequest);

  // Le slug devient un chemin disque : il est validé ici pour toutes les routes d'un voyage.
  app.use('/api/trips/:slug/*', async (c, next) => {
    if (!SlugSchema.safeParse(c.req.param('slug')).success) {
      return c.json({ error: 'Voyage introuvable' }, 404);
    }
    await next();
  });

  // Limite lue avant le décodage multipart : un fichier trop gros n'est jamais chargé.
  const gpxUploadLimit = bodyLimit({
    maxSize: MAX_GPX_BYTES,
    onError: (c) =>
      c.json({ error: `Fichier trop volumineux (${MAX_GPX_BYTES / 1024 / 1024} Mo maximum)` }, 413),
  });
  app.post('/api/trips/:slug/gpx', gpxUploadLimit);
  app.post('/api/activities', gpxUploadLimit);
  app.post('/api/activities/preview', gpxUploadLimit);

  app.onError((error, c) => {
    if (error instanceof ActivityNotFoundError) return c.json({ error: 'Activité introuvable' }, 404);
    if (error instanceof ConnectorError || error instanceof SyncError) {
      return c.json({ error: error.message }, 400);
    }
    if (error instanceof DuplicateActivityError) {
      return c.json({ error: error.message, duplicate: error.duplicate }, 409);
    }
    if (error instanceof TripNotFoundError) return c.json({ error: 'Voyage introuvable' }, 404);
    if (error instanceof EscapadeNotFoundError) {
      return c.json({ error: 'Escapade introuvable' }, 404);
    }
    if (error instanceof LibraryHikeNotFoundError) {
      return c.json({ error: 'Rando introuvable' }, 404);
    }
    if (error instanceof GpxError) return c.json({ error: error.message }, 400);
    if (error instanceof MapLinkError) return c.json({ error: error.message }, 400);
    if (error instanceof ObsidianExportError) return c.json({ error: error.message }, 400);
    console.error(error);
    return c.json({ error: 'Erreur interne du serveur' }, 500);
  });

  const resolveVaultDir = async (): Promise<string | undefined> =>
    (await settings.read()).obsidianVaultDir ?? obsidianVaultDir;

  app.get('/api/health', async (c) => {
    const base = await health();
    const vaultDir = await resolveVaultDir();
    // Si un dossier est réglé dans settings.json ou en option, son état est vérifié à chaud.
    const obsidian = vaultDir ? await checkObsidianVault(vaultDir) : base.obsidian;
    return c.json({ ...base, obsidian, basemap: toBasemapHealth(basemap) });
  });

  app.get('/api/settings', async (c) => c.json(await settings.read()));

  app.put('/api/settings', async (c) => {
    const body = SettingsSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Réglages invalides' }, 400);
    const folder = body.data.activityImportFolder;
    if (folder !== undefined && !path.isAbsolute(folder)) {
      return c.json({ error: 'Le dossier de synchronisation doit être un chemin absolu' }, 400);
    }
    const vault = body.data.obsidianVaultDir;
    if (vault !== undefined && !path.isAbsolute(vault)) {
      return c.json({ error: 'Le dossier du vault Obsidian doit être un chemin absolu' }, 400);
    }
    const { pace } = await settings.read();
    await settings.write(body.data);
    // Réécrire tous les voyages n'a de sens que si le rythme change, pas pour une couche.
    if (JSON.stringify(pace) !== JSON.stringify(body.data.pace)) {
      await store.applyPace(body.data.pace);
      await library.applyPace(body.data.pace);
    }
    return c.json(body.data);
  });

  app.get('/api/geocode', async (c) => {
    try {
      return c.json(await geocode(c.req.query('q') ?? ''));
    } catch (error) {
      console.warn('Géocodage indisponible :', error);
      return c.json({ error: "Recherche d'adresse indisponible" }, 502);
    }
  });

  app.post('/api/map-link', async (c) => {
    const body = z.object({ url: z.string() }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Lien manquant' }, 400);
    return c.json(await resolveMapLink(body.data.url));
  });

  /** État et URLs du fond de carte hors-ligne partagé `geodata` (ADR-0001). */
  app.get('/api/basemap', (c) => {
    return c.json(toBasemapInfo(basemap));
  });

  /**
   * Sert en lecture seule les fichiers immuables de la version épinglée (`geodata`)
   * avec support HTTP Range / 206 / 416 / If-Range et HEAD.
   */
  app.on(['GET', 'HEAD'], '/basemap/:dataVersion/*', async (c) => {
    const dataVersion = c.req.param('dataVersion');
    if (
      !basemap.available ||
      !basemap.root ||
      !basemap.dataVersion ||
      dataVersion !== basemap.dataVersion
    ) {
      return c.json({ error: 'Fond hors-ligne indisponible' }, 404);
    }

    const prefix = `/basemap/${dataVersion}/`;
    const rawPath = new URL(c.req.url).pathname;
    if (!rawPath.startsWith(prefix)) {
      return c.json({ error: 'Fichier introuvable' }, 404);
    }

    let rel: string;
    try {
      rel = decodeURIComponent(rawPath.slice(prefix.length));
    } catch {
      return c.json({ error: 'Chemin invalide' }, 400);
    }

    if (!isWhitelistedBasemapPath(rel, basemapArchivePaths)) {
      return c.json({ error: 'Fichier introuvable' }, 404);
    }

    const contentType = BASEMAP_CONTENT_TYPES[path.extname(rel)];
    if (!contentType) {
      return c.json({ error: 'Fichier introuvable' }, 404);
    }

    let target: string;
    let info: Awaited<ReturnType<typeof stat>>;
    try {
      target = await realpath(path.join(basemap.root, rel));
      if (!target.startsWith(basemap.root + path.sep)) {
        return c.json({ error: 'Fichier introuvable' }, 404);
      }
      info = await stat(target);
      if (!info.isFile()) {
        return c.json({ error: 'Fichier introuvable' }, 404);
      }
    } catch {
      return c.json({ error: 'Fichier introuvable' }, 404);
    }

    const size = info.size;
    const etag = `"${basemap.dataVersion}-${size.toString(16)}"`;
    const ifRange = c.req.header('if-range');
    const rangeHeader = ifRange && ifRange !== etag ? undefined : c.req.header('range');
    const range = parseByteRange(rangeHeader, size);

    if (range === 'unsatisfiable') {
      return new Response(null, {
        status: 416,
        headers: {
          'accept-ranges': 'bytes',
          'content-range': `bytes */${size}`,
        },
      });
    }

    const { start, end } = range ?? { start: 0, end: size - 1 };
    const length = size === 0 ? 0 : end - start + 1;
    const headers: Record<string, string> = {
      'content-type': contentType,
      'accept-ranges': 'bytes',
      etag,
      'cache-control': 'public, max-age=31536000, immutable',
      'content-length': String(length),
    };
    const status = range ? 206 : 200;
    if (range) {
      headers['content-range'] = `bytes ${start}-${end}/${size}`;
    }

    if (c.req.method === 'HEAD' || length === 0) {
      return new Response(null, { status, headers });
    }
    const stream = Readable.toWeb(createReadStream(target, { start, end })) as unknown as BodyInit;
    return new Response(stream, { status, headers });
  });

  app.post('/api/isochrone', async (c) => {
    if (!graphhopper) {
      return c.json({ error: 'GraphHopper non configuré (GRAPHHOPPER_URL)' }, 503);
    }
    const body = IsochroneRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: body.error.issues[0]?.message ?? 'Requête invalide' }, 400);
    }
    try {
      return c.json(await graphhopper.isochrone(body.data));
    } catch (error) {
      console.warn('Isochrone GraphHopper indisponible :', error);
      return c.json({ error: 'GraphHopper indisponible (vérifiez docker compose up)' }, 503);
    }
  });

  app.get('/api/trips', async (c) => c.json(await store.list()));

  app.post('/api/trips', async (c) => {
    const body = NewTripSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: body.error.issues[0]?.message }, 400);
    return c.json(await store.create(body.data), 201);
  });

  app.get('/api/trips/:slug', async (c) => {
    return c.json(await store.get(c.req.param('slug')));
  });

  app.put('/api/trips/:slug', async (c) => {
    const body = TripSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: body.error.issues[0]?.message }, 400);
    if (body.data.slug !== c.req.param('slug')) {
      return c.json({ error: "Le slug ne correspond pas à l'URL" }, 400);
    }
    return c.json(await store.save(body.data));
  });

  app.delete('/api/trips/:slug', async (c) => {
    await store.trash(c.req.param('slug'));
    return c.body(null, 204);
  });

  app.post('/api/trips/:slug/gpx', async (c) => {
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) return c.json({ error: 'Fichier GPX manquant' }, 400);
    const fields = z
      .object({
        name: z.string().trim().optional(),
        alltrailsUrl: z.union([z.literal(''), z.httpUrl()]).optional(),
      })
      .safeParse({ name: body.name, alltrailsUrl: body.alltrailsUrl });
    if (!fields.success) return c.json({ error: 'Lien AllTrails invalide' }, 400);
    const bytes = Buffer.from(await file.arrayBuffer());
    const hike = await store.importGpx(c.req.param('slug'), {
      pace: (await settings.read()).pace,
      bytes,
      fileName: file.name,
      ...fields.data,
    });
    try {
      await library.add(hike, bytes);
    } catch (error) {
      // La rando est bien dans le voyage : la bibliothèque ne doit pas faire échouer l'import.
      console.warn('Rando non ajoutée à la bibliothèque :', error);
    }
    return c.json(hike, 201);
  });

  app.get('/api/activities', async (c) => c.json(await activities.list()));

  /** Contrat JSON versionné (v1) de toutes les sorties pour le Life OS (lecture seule). */
  app.get('/api/activities/export', async (c) =>
    c.json(
      buildActivityExportBundle(await activities.list(), await library.list(), {
        exportedAt: new Date().toISOString(),
      }),
    ),
  );

  /** Dossier surveillé, réglé dans les réglages ; sans lui, rien n'est lu. */
  const syncFolder = async (): Promise<FolderConnector> => {
    const folder = (await settings.read()).activityImportFolder;
    if (!folder) throw new SyncError('Aucun dossier de synchronisation réglé');
    return new FolderConnector(folder);
  };

  app.get('/api/activities/sync', async (c) => {
    const { activityImportFolder, activityAutoSync } = await settings.read();
    return c.json(await sync.status(activityImportFolder ?? null, activityAutoSync === true));
  });

  /** Importe les nouveaux GPX du dossier. Un passage déjà en cours est partagé, pas doublé. */
  app.post('/api/activities/sync', async (c) => c.json(await sync.run(await syncFolder())));

  /** Doublon probable trouvé par la synchronisation : l'importer quand même, ou l'écarter. */
  app.post('/api/activities/sync/decisions', async (c) => {
    const body = z
      .object({ hash: z.string().regex(/^[0-9a-f]{64}$/), action: z.enum(['import', 'ignore']) })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Choix invalide' }, 400);
    return c.json(await sync.decide(await syncFolder(), body.data.hash, body.data.action));
  });

  /** Lit et calcule l'activité sans rien enregistrer, avec l'état de doublon. */
  app.post('/api/activities/preview', async (c) => {
    const file = (await c.req.parseBody()).file;
    if (!(file instanceof File)) return c.json({ error: 'Fichier GPX manquant' }, 400);
    return c.json(await activities.preview(Buffer.from(await file.arrayBuffer()), file.name));
  });

  /** Le fichier est renvoyé à la confirmation : le serveur ne garde aucun import en attente. */
  app.post('/api/activities', async (c) => {
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) return c.json({ error: 'Fichier GPX manquant' }, 400);
    const fields = z
      .object({
        title: z.string().trim().max(200).optional(),
        confirmProbableDuplicate: z.enum(['true', 'false']).optional(),
      })
      .safeParse({ title: body.title, confirmProbableDuplicate: body.confirmProbableDuplicate });
    if (!fields.success) return c.json({ error: 'Import invalide' }, 400);
    const activity = await activities.add(Buffer.from(await file.arrayBuffer()), file.name, {
      title: fields.data.title,
      confirmProbableDuplicate: fields.data.confirmProbableDuplicate === 'true',
    });
    return c.json(activity, 201);
  });

  /** Lien manuel vers une rando prévue de la bibliothèque, ou `null` pour le retirer. */
  app.put('/api/activities/:id/link', async (c) => {
    const body = z
      .object({ routeId: z.uuid().nullable() })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Lien invalide' }, 400);
    const { routeId } = body.data;
    if (routeId !== null && !(await library.list()).some(({ id }) => id === routeId)) {
      return c.json({ error: 'Rando prévue introuvable dans la bibliothèque' }, 400);
    }
    return c.json(await activities.setLink(c.req.param('id'), routeId));
  });

  /** Randos prévues que la sortie semble avoir suivies. Une proposition, jamais un lien. */
  app.get('/api/activities/:id/route-suggestions', async (c) =>
    c.json(suggestRoutes(await activities.get(c.req.param('id')), await library.list())),
  );

  /** Lien manuel vers une escapade enregistrée, ou `null` pour le retirer. */
  app.put('/api/activities/:id/escapade-link', async (c) => {
    const body = z
      .object({ escapadeId: z.uuid().nullable() })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Lien escapade invalide' }, 400);
    const { escapadeId } = body.data;
    if (escapadeId !== null) {
      await escapades.get(escapadeId);
    }
    return c.json(await activities.setEscapadeLink(c.req.param('id'), escapadeId));
  });

  /** Escapades enregistrées que la sortie semble avoir suivies (proposition uniquement). */
  app.get('/api/activities/:id/escapade-suggestions', async (c) =>
    c.json(suggestEscapades(await activities.get(c.req.param('id')), await escapades.list())),
  );

  /** Note (1–5) et commentaire du Journal pour une sortie (alimentent nouveauté et suivi). */
  app.put('/api/activities/:id/journal', async (c) => {
    const body = ActivityJournalUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: body.error.issues[0]?.message ?? 'Entrée de journal invalide' }, 400);
    }
    return c.json(await activities.setJournal(c.req.param('id'), body.data));
  });

  /** Contrat JSON versionné (v1) d'une sortie pour le Life OS (lecture seule). */
  app.get('/api/activities/:id/export', async (c) => {
    const activity = await activities.get(c.req.param('id'));
    const route = activity.linkedRouteId
      ? (await library.list()).find(({ id }) => id === activity.linkedRouteId)
      : null;
    return c.json(buildActivityExport(activity, route, { exportedAt: new Date().toISOString() }));
  });

  // L'id ne sert qu'à chercher dans l'index, jamais à construire un chemin disque.
  app.get('/api/activities/:id', async (c) => c.json(await activities.get(c.req.param('id'))));

  /** Trace complète, segment par segment, relue depuis le GPX original. */
  app.get('/api/activities/:id/track', async (c) => {
    const id = c.req.param('id');
    const { segments } = parseRecordedGpx(await activities.readGpx(id));
    return c.json({
      type: 'Feature',
      properties: { activityId: id },
      geometry: {
        type: 'MultiLineString',
        coordinates: segments.map((points) => points.map(({ lng, lat }) => [lng, lat])),
      },
    });
  });

  app.get('/api/library', async (c) => c.json(await library.list()));

  app.put('/api/library/:id', async (c) => {
    const body = LibraryHikeFieldsSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Rando invalide' }, 400);
    return c.json(await library.updateFields(c.req.param('id'), body.data));
  });

  app.delete('/api/library/:id', async (c) => {
    await library.remove(c.req.param('id'));
    return c.body(null, 204);
  });

  app.post('/api/library/:id/outings', async (c) => {
    const body = NewOutingSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Sortie invalide' }, 400);
    return c.json(await library.addOuting(c.req.param('id'), body.data), 201);
  });

  app.delete('/api/library/:id/outings/:outingId', async (c) =>
    c.json(await library.removeOuting(c.req.param('id'), c.req.param('outingId'))),
  );

  app.get('/api/trips/:slug/library-links', async (c) =>
    c.json(await library.links(c.req.param('slug'))),
  );

  app.post('/api/trips/:slug/library-hikes', async (c) => {
    const body = z.object({ id: z.string() }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Rando invalide' }, 400);
    const { hike, bytes } = await library.read(body.data.id);
    return c.json(await store.copyHike(c.req.param('slug'), hike, bytes), 201);
  });

  app.get('/api/trips/:slug/gpx/:hikeId', async (c) => {
    const xml = await store.readGpx(c.req.param('slug'), c.req.param('hikeId'));
    if (xml === null) return c.json({ error: 'Rando introuvable' }, 404);
    const { name, coordinates } = parseGpx(xml, DEFAULT_SETTINGS.pace);
    return c.json({
      type: 'Feature',
      properties: { name },
      geometry: { type: 'LineString', coordinates },
    });
  });

  /** Télécharge le fichier GPX original d'une rando du voyage (depuis le coffre). */
  app.get('/api/trips/:slug/gpx/:hikeId/download', async (c) => {
    const slug = c.req.param('slug');
    const hikeId = c.req.param('hikeId');
    const xml = await store.readGpx(slug, hikeId);
    if (xml === null) return c.json({ error: 'Rando introuvable' }, 404);
    const trip = await store.get(slug);
    const hike = trip.hikes.find(({ id }) => id === hikeId);
    return new Response(xml, {
      headers: {
        'content-type': 'application/gpx+xml; charset=utf-8',
        'content-disposition': `attachment; filename="${gpxFileName(hike?.name ?? hikeId)}"`,
      },
    });
  });

  /** V2 — Export GPX du voyage complet (fusionné) ou d'un jour donné (`?day=N`). */
  app.get('/api/trips/:slug/export/gpx', async (c) => {
    const slug = c.req.param('slug');
    const trip = await store.get(slug);
    const rawDay = c.req.query('day');
    let dayIndex: number | undefined;
    if (rawDay !== undefined && rawDay !== '') {
      const parsed = Number(rawDay);
      if (!Number.isInteger(parsed) || parsed < 1 || !trip.days.some((d) => d.index === parsed)) {
        return c.json({ error: 'Jour invalide' }, 400);
      }
      dayIndex = parsed;
    }
    const includeBackups = c.req.query('backups') === '1';
    const includeDrives = c.req.query('drives') === '1';

    const targetDays =
      dayIndex === undefined ? trip.days : trip.days.filter((d) => d.index === dayIndex);
    const hikeIds = new Set<string>();
    for (const day of targetDays) {
      for (const stop of day.stops) {
        if (stop.kind === 'hike') hikeIds.add(stop.hikeId);
      }
      if (includeBackups) {
        for (const id of day.backupHikeIds) hikeIds.add(id);
      }
    }

    const tracksByHikeId: Record<string, ReturnType<typeof extractGpxTrackPoints>> = {};
    for (const hikeId of hikeIds) {
      const xml = await store.readGpx(slug, hikeId);
      if (xml !== null) {
        tracksByHikeId[hikeId] = extractGpxTrackPoints(xml);
      }
    }

    const legs = includeDrives
      ? (await computeItinerary(store, slug, routeProviders)).legs
      : [];
    const result = buildTripGpxXml(trip, tracksByHikeId as HikeTrackPoints, legs, {
      dayIndex,
      includeBackups,
      includeDrives,
    });
    return new Response(result.xml, {
      headers: {
        'content-type': 'application/gpx+xml; charset=utf-8',
        'content-disposition': `attachment; filename="${result.fileName}"`,
      },
    });
  });

  /** V2 — Export du roadbook complet du voyage au format PDF A4. */
  app.get('/api/trips/:slug/export/roadbook.pdf', async (c) => {
    const slug = c.req.param('slug');
    const trip = await store.get(slug);
    const current = await settings.read();
    const { legs } = await computeItinerary(store, slug, routeProviders);
    const alerts = computeAlerts(trip, legs, current);
    const weather = await tripWeather(trip, new Date().toISOString().slice(0, 10)).catch(
      () => undefined,
    );
    const roadbook = buildRoadbook(trip, legs, alerts, current, weather);
    const pdf = await renderRoadbookPdf(roadbook);
    return new Response(Buffer.from(pdf), {
      headers: {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="${roadbookFileName(trip)}"`,
      },
    });
  });

  app.post('/api/trips/:slug/itinerary', async (c) => {
    const refresh = c.req.query('refresh') === '1';
    return c.json(await computeItinerary(store, c.req.param('slug'), routeProviders, { refresh }));
  });

  app.get('/api/trips/:slug/charging', async (c) => {
    const slug = c.req.param('slug');
    const minKw = Number(c.req.query('minKw') ?? 0);
    if (!Number.isFinite(minKw) || minKw < 0) return c.json({ error: 'Puissance invalide' }, 400);
    const trip = await store.get(slug);
    const { legs } = await computeItinerary(store, slug, routeProviders);
    const lines = legs.map((leg) => leg.geometry.coordinates);
    const stops = plannedStops(trip).map(({ location }) => location);
    try {
      return c.json(await findStations(lines, stops, minKw, openChargeMapKey));
    } catch (error) {
      console.warn('Bornes indisponibles :', error);
      return c.json({ error: 'Service des bornes indisponible' }, 502);
    }
  });

  app.get('/api/trips/:slug/weather', async (c) => {
    const trip = await store.get(c.req.param('slug'));
    return c.json(await tripWeather(trip, new Date().toISOString().slice(0, 10)));
  });

  app.get('/api/trips/:slug/poi', async (c) => {
    const trip = await store.get(c.req.param('slug'));
    try {
      return c.json(await findPois(store, trip));
    } catch (error) {
      console.warn('Points utiles indisponibles :', error);
      return c.json({ error: 'OpenStreetMap est saturé pour le moment, réessayez plus tard' }, 502);
    }
  });

  app.post('/api/trips/:slug/duplicate', async (c) => {
    return c.json(await store.duplicate(c.req.param('slug')), 201);
  });

  const conversations = new ConversationStore();

  app.post('/api/trips/:slug/assistant', async (c) => {
    const current = await settings.read();
    const provider =
      assistants.find(({ id }) => id === current.assistantProvider) ?? assistants[0];
    if (!provider) {
      return c.json({ error: 'Assistant désactivé : renseignez une clé dans .env' }, 503);
    }
    const body = z
      .object({ conversationId: z.string().min(1), message: z.string().trim().min(1) })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Demande invalide' }, 400);

    const slug = c.req.param('slug');
    const trip = await store.get(slug);
    const { legs } = await computeItinerary(store, slug, routeProviders);
    const today = new Date().toISOString().slice(0, 10);
    const context = describeTrip(
      trip,
      legs,
      computeAlerts(trip, legs, current),
      current,
      await tripWeather(trip, today),
    );
    const turn = runAssistantTurn({
      provider,
      conversation: conversations.get(body.data.conversationId, provider),
      trip,
      context,
      message: body.data.message,
      routeCache: await store.readRouteCache(slug),
      settings: current,
    });
    c.header('content-type', 'application/x-ndjson');
    return stream(c, async (output) => {
      for await (const event of turn) await output.writeln(JSON.stringify(event));
    });
  });

  const OBSIDIAN_MISSING =
    'Export désactivé : renseignez le dossier du vault dans les Réglages (ou OBSIDIAN_VAULT_DIR dans .env)';

  const buildTripExport = async (slug: string) => {
    const trip = await store.get(slug);
    const { legs } = await computeItinerary(store, slug, routeProviders);
    const current = await settings.read();
    const alerts = computeAlerts(trip, legs, current);
    const blocks = buildCarnet(trip, legs, alerts, new Date(), current.dayStartTime);
    return { trip, blocks, outcome: carnetOutcome(trip) };
  };

  app.get('/api/obsidian/projects', async (c) => {
    const vaultDir = await resolveVaultDir();
    if (!vaultDir) return c.json({ error: OBSIDIAN_MISSING }, 503);
    return c.json(await listObsidianProjects(vaultDir, c.req.query('q') ?? ''));
  });

  app.post('/api/trips/:slug/obsidian/preview', async (c) => {
    const { blocks, outcome } = await buildTripExport(c.req.param('slug'));
    return c.json({ markdown: carnetToMarkdown(blocks), outcome, carnetTitle: CARNET_TITLE });
  });

  app.post('/api/trips/:slug/obsidian/export', async (c) => {
    const vaultDir = await resolveVaultDir();
    if (!vaultDir) return c.json({ error: OBSIDIAN_MISSING }, 503);
    const body = ObsidianTripExportRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Demande invalide' }, 400);
    const { trip, blocks, outcome } = await buildTripExport(c.req.param('slug'));
    const exported = await exportTripToObsidian(vaultDir, trip, body.data, blocks, outcome);
    return c.json(await store.setObsidian(trip.slug, exported));
  });

  const buildActivityEntry = async (id: string) => {
    const activity = await activities.get(id);
    const route = activity.linkedRouteId
      ? (await library.list()).find(({ id: routeId }) => routeId === activity.linkedRouteId)
      : null;
    return { activity, entry: buildActivityExportEntry(activity, route) };
  };

  app.post('/api/activities/:id/obsidian/preview', async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const body = ObsidianActivityExportRequestSchema.safeParse(raw);
    if (!body.success) return c.json({ error: 'Demande invalide' }, 400);
    const { activity, entry } = await buildActivityEntry(c.req.param('id'));
    const projectName =
      body.data.projectName === undefined
        ? (activity.obsidian?.projectName ?? null)
        : body.data.projectName;
    const fileName = activity.obsidian?.notePath
      ? path.basename(activity.obsidian.notePath)
      : activitySportFileName(entry);
    const today = new Date().toISOString().slice(0, 10);
    return c.json({
      fileName,
      relativePath: activitySportRelativePath(fileName),
      markdown: renderActivitySportNote(entry, { createdDate: today, projectName }),
    });
  });

  app.post('/api/activities/:id/obsidian/export', async (c) => {
    const vaultDir = await resolveVaultDir();
    if (!vaultDir) return c.json({ error: OBSIDIAN_MISSING }, 503);
    const raw = await c.req.json().catch(() => ({}));
    const body = ObsidianActivityExportRequestSchema.safeParse(raw);
    if (!body.success) return c.json({ error: 'Demande invalide' }, 400);
    const { activity, entry } = await buildActivityEntry(c.req.param('id'));
    const projectName =
      body.data.projectName === undefined
        ? (activity.obsidian?.projectName ?? null)
        : body.data.projectName;
    const exported = await exportActivityToObsidian(vaultDir, activity, entry, projectName);
    return c.json(await activities.setObsidian(activity.id, exported));
  });

  /** Lance le pipeline de découverte (filtre → nouveauté → score → MMR → explication). */
  async function runDiscovery(query: z.infer<typeof DiscoveryQuerySchema>) {
    if (!catalog) {
      return { error: 'Catalogue de découverte non configuré', status: 503 as const };
    }
    // La zone (bbox) ne sert qu'aux sources externes (Overpass live, Geotrek).
    const zone = zoneAround(query.origin, query.maxDriveMin);
    const loaded = await catalog.load(zone);
    if (!loaded) {
      return {
        error: 'Catalogue absent : construisez-le d’abord avec `npm run catalog:build`',
        status: 503 as const,
      };
    }
    const [isochrone, doneActivities, pastFeedbacks, savedEscapades] = await Promise.all([
      catalog.fetchIsochrone(query.origin, query.maxDriveMin),
      activities.list(),
      feedbacks.list(),
      escapades.list(),
    ]);
    const result = discoverTrails(loaded.trails, query, {
      meta: loaded.meta,
      activities: doneActivities,
      feedbacks: pastFeedbacks,
      escapades: savedEscapades,
      isochrone,
    });
    return {
      totalMatching: result.totalMatching,
      isochroneSource: (isochrone ? 'ign' : 'radius-fallback') as 'ign' | 'radius-fallback',
      snapshotId: loaded.meta.snapshotId,
      suggestions: result.suggestions,
    };
  }

  /** Découverte de boucles autour d'une origine : filtre → nouveauté → score → MMR → explication (sans LLM). */
  app.post('/api/discover', async (c) => {
    if (!catalog) {
      return c.json({ error: 'Catalogue de découverte non configuré' }, 503);
    }
    const body = DiscoveryQuerySchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: body.error.issues[0]?.message ?? 'Requête de découverte invalide' }, 400);
    }
    const response = await runDiscovery(body.data);
    if ('error' in response) return c.json({ error: response.error }, response.status);
    return c.json(response);
  });

  /**
   * V7 — Traduit une phrase libre en filtres de découverte via le LLM configuré,
   * puis lance le pipeline classique. Le LLM ne fournit que des filtres validés par zod.
   */
  app.post('/api/discover/intent', async (c) => {
    if (!catalog) {
      return c.json({ error: 'Catalogue de découverte non configuré' }, 503);
    }
    const body = DiscoveryIntentRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: body.error.issues[0]?.message ?? 'Requête invalide' }, 400);
    }
    const translated = await translateIntent(
      intentProvider,
      body.data.message,
      body.data.origin,
      body.data.originName,
      huginn,
    );
    if (!translated.ok) {
      return c.json({ error: translated.error }, 503);
    }
    const query = DiscoveryQuerySchema.parse(
      mergeIntentQuery({ origin: body.data.origin, ...body.data.baseQuery }, translated.result),
    );
    const response = await runDiscovery(query);
    if ('error' in response) return c.json({ error: response.error }, response.status);
    return c.json({ ...response, summary: translated.result.summary, query });
  });

  /** Télécharge le GPX d'une suggestion de découverte (géométrie → GPX 1.1). */
  app.post('/api/discover/gpx', async (c) => {
    const body = SuggestionResultSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: body.error.issues[0]?.message ?? 'Suggestion invalide' }, 400);
    }
    const xml = suggestionToGpxXml(body.data);
    return new Response(xml, {
      headers: {
        'content-type': 'application/gpx+xml; charset=utf-8',
        'content-disposition': `attachment; filename="${gpxFileName(body.data.name)}"`,
      },
    });
  });

  app.get('/api/discover/feedback', async (c) => c.json(await feedbacks.list()));

  app.post('/api/discover/feedback', async (c) => {
    const body = NewSuggestionFeedbackSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: body.error.issues[0]?.message ?? 'Avis invalide' }, 400);
    }
    return c.json(await feedbacks.add(body.data), 201);
  });

  /** Étapes bonus (< 15 min de détour) issues des lieux du catalogue autour d'une boucle. */
  app.get('/api/discover/bonus-stops', async (c) => {
    const params = z
      .object({
        lat: z.coerce.number().min(-90).max(90),
        lng: z.coerce.number().min(-180).max(180),
        originLat: z.coerce.number().min(-90).max(90),
        originLng: z.coerce.number().min(-180).max(180),
      })
      .safeParse({
        lat: c.req.query('lat'),
        lng: c.req.query('lng'),
        originLat: c.req.query('originLat'),
        originLng: c.req.query('originLng'),
      });
    if (!params.success) return c.json({ error: 'Coordonnées invalides' }, 400);
    if (!catalog) return c.json([]);
    const loaded = await catalog.load();
    if (!loaded || !loaded.places?.length) return c.json([]);
    const stops = findBonusStops(
      { lat: params.data.lat, lng: params.data.lng },
      { lat: params.data.originLat, lng: params.data.originLng },
      loaded.places,
    );
    return c.json(stops);
  });

  app.get('/api/escapades', async (c) => c.json(await escapades.list()));

  app.post('/api/escapades', async (c) => {
    const body = NewEscapadeSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: body.error.issues[0]?.message ?? 'Escapade invalide' }, 400);
    }
    const created = await escapades.create(body.data);
    try {
      await feedbacks.add({
        trailId: created.suggestion.trailId,
        origin: created.origin.location,
        verdict: 'saved',
      });
    } catch {
      // L'escapade est bien enregistrée : l'avis ne doit pas faire échouer la sauvegarde.
    }
    return c.json(created, 201);
  });

  app.get('/api/escapades/:id', async (c) => c.json(await escapades.get(c.req.param('id'))));

  app.put('/api/escapades/:id', async (c) => {
    const body = NewEscapadeSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: body.error.issues[0]?.message ?? 'Escapade invalide' }, 400);
    }
    return c.json(await escapades.update(c.req.param('id'), body.data));
  });

  app.delete('/api/escapades/:id', async (c) => {
    await escapades.remove(c.req.param('id'));
    return c.body(null, 204);
  });

  /** Convertit une escapade enregistrée en rando (+ étape bonus éventuelle) dans un voyage existant. */
  app.post('/api/escapades/:id/add-to-trip', async (c) => {
    const body = AddEscapadeToTripRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: body.error.issues[0]?.message ?? 'Requête invalide' }, 400);
    }
    const escapade = await escapades.get(c.req.param('id'));
    const trip = await store.get(body.data.tripSlug);
    const day = trip.days.find((d) => d.index === body.data.dayIndex);
    if (!day) {
      return c.json({ error: `Jour ${body.data.dayIndex} introuvable dans ce voyage` }, 400);
    }

    const gpxXml = suggestionToGpxXml(escapade.suggestion);
    const bytes = Buffer.from(gpxXml, 'utf8');
    const imported = await store.importGpx(trip.slug, {
      pace: (await settings.read()).pace,
      bytes,
      fileName: `${escapade.suggestion.trailId}.gpx`,
      name: escapade.suggestion.name,
    });

    const noteParts = [
      `Importée depuis l'escapade « ${escapade.title} » (${escapade.suggestion.provenance.sources.join(' · ')})`,
      ...(escapade.notes ? [escapade.notes] : []),
    ];
    const hike = {
      ...imported,
      dogPolicy: mapCatalogDogPolicy(escapade.suggestion.dogPolicy),
      // Conserve le D+/D− mesuré sur IGN RGE ALTI quand le GPX synthétisé n'a pas d'altitude.
      stats: {
        ...imported.stats,
        elevationGainM:
          imported.stats.elevationGainM ?? escapade.suggestion.elevationGainMeters,
        elevationLossM:
          imported.stats.elevationLossM ?? escapade.suggestion.elevationLossMeters,
      },
      notes: noteParts.join('\n\n'),
    };
    try {
      await library.add(hike, bytes);
    } catch (error) {
      console.warn('Rando d’escapade non ajoutée à la bibliothèque :', error);
    }

    const newStops: Stop[] = [
      {
        id: randomUUID(),
        kind: 'hike',
        hikeId: hike.id,
        startTime: escapade.startTime,
      },
    ];
    const newPlaces: Place[] = [];

    if (escapade.bonusStop) {
      const bonusPlace: Place = {
        id: randomUUID(),
        type: 'poi',
        name: escapade.bonusStop.name,
        location: escapade.bonusStop.location,
        notes: `${BONUS_CATEGORY_LABELS[escapade.bonusStop.category]} (+${escapade.bonusStop.detourMin} min de détour) — ${escapade.bonusStop.attribution}`,
      };
      newPlaces.push(bonusPlace);
      newStops.push({
        id: randomUUID(),
        kind: 'place',
        placeId: bonusPlace.id,
        durationMin: escapade.bonusDurationMin,
      });
    }

    const updatedTrip = {
      ...trip,
      hikes: [...trip.hikes, hike],
      places: [...trip.places, ...newPlaces],
      days: trip.days.map((d) =>
        d.index === day.index ? { ...d, stops: [...d.stops, ...newStops] } : d,
      ),
    };
    const saved = await store.save(updatedTrip);
    return c.json({ trip: saved, hike }, 201);
  });

  mountUiStatic(app, webDistDir);

  return app;
}
