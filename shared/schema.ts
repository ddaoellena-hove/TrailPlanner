import { z } from 'zod';

const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure attendue au format HH:mm');
const IsoDateSchema = z.iso.date();
const IsoDateTimeSchema = z.iso.datetime();

/** Un slug sert de nom de dossier : ce motif interdit toute sortie de TRIPS_DIR. */
export const SlugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Slug invalide');

export const LatLngSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type LatLng = z.infer<typeof LatLngSchema>;

export const PlaceTypeSchema = z.enum(['lodging', 'charging', 'food', 'parking', 'poi']);
export type PlaceType = z.infer<typeof PlaceTypeSchema>;

export const PlaceSchema = z.object({
  id: z.uuid(),
  type: PlaceTypeSchema,
  name: z.string().min(1),
  location: LatLngSchema,
  url: z.httpUrl().optional(),
  price: z.number().nonnegative().optional(),
  bookingStatus: z.enum(['idea', 'to-book', 'booked', 'cancelled']).optional(),
  dogPolicy: z.enum(['allowed', 'forbidden', 'unknown']).optional(),
  chargesOvernight: z.boolean().optional(),
  notes: z.string().optional(),
});
export type Place = z.infer<typeof PlaceSchema>;

export const HikeStatsSchema = z.object({
  distanceKm: z.number().nonnegative(),
  // null quand le GPX n'a pas d'altitude (SPEC §5.1).
  elevationGainM: z.number().nonnegative().nullable(),
  elevationLossM: z.number().nonnegative().nullable(),
  maxAltitudeM: z.number().nullable(),
  minAltitudeM: z.number().nullable(),
  estimatedDurationMin: z.number().nonnegative(),
  profile: z
    .array(
      z.object({
        distKm: z.number().nonnegative(),
        altM: z.number().nullable(),
        lat: z.number(),
        lng: z.number(),
      }),
    )
    .max(500),
});
export type HikeStats = z.infer<typeof HikeStatsSchema>;

export const HikeSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  // httpUrl : ce lien est rendu en href, un schéma javascript: serait exécutable.
  alltrailsUrl: z.httpUrl().optional(),
  gpxFile: z.string().min(1),
  kind: z.enum(['loop', 'out-and-back', 'point-to-point']),
  stats: HikeStatsSchema,
  start: LatLngSchema,
  end: LatLngSchema,
  dogPolicy: z.enum(['allowed', 'leash', 'forbidden', 'unknown']),
  notes: z.string().optional(),
  tags: z.array(z.string()).optional(),
});
export type Hike = z.infer<typeof HikeSchema>;

export const OutingSchema = z.object({
  id: z.uuid(),
  date: IsoDateSchema,
  durationMin: z.number().positive().optional(),
  tripSlug: SlugSchema.optional(),
  notes: z.string().optional(),
});
export type Outing = z.infer<typeof OutingSchema>;

export const NewOutingSchema = OutingSchema.omit({ id: true });
export type NewOuting = z.infer<typeof NewOutingSchema>;

/** Rando commune aux voyages. L'empreinte du GPX la relie aux copies dans les voyages. */
export const LibraryHikeSchema = HikeSchema.extend({
  gpxHash: z.string().min(1),
  rating: z.number().int().min(1).max(5).optional(),
  outings: z.array(OutingSchema),
  createdAt: IsoDateTimeSchema,
});
export type LibraryHike = z.infer<typeof LibraryHikeSchema>;

export const LibrarySchema = z.object({
  schemaVersion: z.literal(1),
  hikes: z.array(LibraryHikeSchema),
});
export type Library = z.infer<typeof LibrarySchema>;

/** Corps de PUT /api/library/:id : remplace ces champs, un champ absent est vidé. */
export const LibraryHikeFieldsSchema = LibraryHikeSchema.pick({
  name: true,
  alltrailsUrl: true,
  dogPolicy: true,
  notes: true,
  tags: true,
  rating: true,
});
export type LibraryHikeFields = z.infer<typeof LibraryHikeFieldsSchema>;

export const LibraryLinksSchema = z.record(z.string(), z.string());
export type LibraryLinks = z.infer<typeof LibraryLinksSchema>;

/** `calculated` : déduit de la trace par Itinera ; `source` : lu tel quel dans le fichier. */
export const MetricOriginSchema = z.enum(['calculated', 'source']);
export type MetricOrigin = z.infer<typeof MetricOriginSchema>;

/** `gpx` : fichier dont l'attribut `creator` n'indique pas AllTrails, sans autre provenance sûre. */
export const ActivitySourceSchema = z.enum(['alltrails', 'gpx']);
export type ActivitySource = z.infer<typeof ActivitySourceSchema>;

/**
 * Sortie enregistrée (trace GPS horodatée), distincte d'une rando prévue de la bibliothèque.
 * Unités : mètres, secondes. Une valeur inconnue vaut null, jamais une estimation.
 */
export const ActivityDraftSchema = z.object({
  title: z.string().min(1),
  source: ActivitySourceSchema,
  /** Identifiant chez la source ; les GPX AllTrails n'en portent pas. */
  sourceId: z.string().nullable(),
  /** Première heure de la trace, telle qu'écrite dans le fichier (précision et fuseau gardés). */
  activityDate: z.string().nullable(),
  /** Dernière heure de la trace, telle qu'écrite dans le fichier. */
  endedAt: z.string().nullable(),
  distanceMeters: z.number().nonnegative(),
  /** Durée écoulée entre la première et la dernière heure, pauses comprises. */
  durationSeconds: z.number().nonnegative().nullable(),
  elevationGainMeters: z.number().nonnegative().nullable(),
  elevationLossMeters: z.number().nonnegative().nullable(),
  metricsOrigin: z.object({
    distance: MetricOriginSchema,
    duration: MetricOriginSchema.nullable(),
    elevation: MetricOriginSchema.nullable(),
  }),
  pointCount: z.number().int().positive(),
  segmentCount: z.number().int().positive(),
  start: LatLngSchema,
  end: LatLngSchema,
  /** Profil échantillonné pour l'affichage ; la trace complète reste le GPX original. */
  profile: HikeStatsSchema.shape.profile,
  originalFileName: z.string(),
  /** SHA-256 du fichier original. */
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
});
export type ActivityDraft = z.infer<typeof ActivityDraftSchema>;

export const ActivitySchema = ActivityDraftSchema.extend({
  id: z.uuid(),
  /** Chemin relatif dans `.activities/`, copie octet pour octet, jamais modifiée. */
  originalFile: z.string().min(1),
  /** Rando prévue de la bibliothèque (`LibraryHike.id`), liée à la main. */
  linkedRouteId: z.uuid().nullable(),
  /** Escapade enregistrée (`Escapade.id`), liée à la main dans le Journal. */
  linkedEscapadeId: z.uuid().nullable().optional(),
  /** Note personnelle sur 5 (alimente aussi la nouveauté en découverte). */
  rating: z.number().int().min(1).max(5).nullable().optional(),
  importedAt: IsoDateTimeSchema,
  notes: z.string().optional(),
  /** Lien vers la note exportée dans `Sport/` du vault Obsidian. */
  obsidian: z
    .object({
      notePath: z.string().min(1),
      projectName: z.string().min(1).optional(),
      lastExportAt: IsoDateTimeSchema,
    })
    .optional(),
});
export type Activity = z.infer<typeof ActivitySchema>;

/** Corps de PUT /api/activities/:id/journal : note (1–5) et commentaire de la sortie. */
export const ActivityJournalUpdateSchema = z.object({
  rating: z.number().int().min(1).max(5).nullable(),
  notes: z.string().trim().max(4000).nullable(),
});
export type ActivityJournalUpdate = z.infer<typeof ActivityJournalUpdateSchema>;

export const ActivityStoreSchema = z.object({
  schemaVersion: z.literal(1),
  activities: z.array(ActivitySchema),
});
export type ActivityStoreFile = z.infer<typeof ActivityStoreSchema>;

export const DuplicateCheckSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('none') }),
  z.object({ status: z.literal('exact'), activityId: z.uuid() }),
  z.object({ status: z.literal('probable'), activityId: z.uuid() }),
]);
export type DuplicateCheck = z.infer<typeof DuplicateCheckSchema>;

export const ActivityPreviewSchema = z.object({
  draft: ActivityDraftSchema,
  duplicate: DuplicateCheckSchema,
});
export type ActivityPreview = z.infer<typeof ActivityPreviewSchema>;

/**
 * Fichier du dossier surveillé déjà traité, repéré par son SHA-256 : `imported` et
 * `duplicate` sont définitifs, `pending` attend un choix, `failed` est retenté.
 */
export const SyncFileSchema = z.object({
  fileName: z.string().min(1),
  status: z.enum(['imported', 'duplicate', 'pending', 'ignored', 'failed']),
  /** Sortie créée (`imported`), ou sortie déjà présente (`duplicate`, `pending`). */
  activityId: z.uuid().optional(),
  error: z.string().optional(),
  at: IsoDateTimeSchema,
});
export type SyncFile = z.infer<typeof SyncFileSchema>;

export const SyncReportSchema = z.object({
  startedAt: IsoDateTimeSchema,
  finishedAt: IsoDateTimeSchema,
  folder: z.string(),
  imported: z.array(z.string()),
  duplicates: z.array(z.string()),
  pending: z.array(z.string()),
  failed: z.array(z.object({ fileName: z.string(), error: z.string() })),
  /** Fichiers déjà traités lors d'un passage précédent. */
  alreadyHandled: z.number().int().nonnegative(),
});
export type SyncReport = z.infer<typeof SyncReportSchema>;

export const SyncErrorSchema = z.object({ at: IsoDateTimeSchema, message: z.string() });
export type SyncErrorInfo = z.infer<typeof SyncErrorSchema>;

export const SyncLedgerSchema = z.object({
  schemaVersion: z.literal(1),
  files: z.record(z.string().regex(/^[0-9a-f]{64}$/), SyncFileSchema),
  /**
   * Taille et date de modification de chaque fichier du dossier, avec son empreinte : un
   * fichier inchangé et déjà traité n'est plus relu.
   */
  seen: z
    .record(
      z.string(),
      z.object({ size: z.number().int().nonnegative(), mtimeMs: z.number(), hash: z.string() }),
    )
    .optional(),
  lastRun: SyncReportSchema.optional(),
  /** Dernier passage impossible (dossier absent, illisible…), effacé par un passage réussi. */
  lastError: SyncErrorSchema.optional(),
});
export type SyncLedger = z.infer<typeof SyncLedgerSchema>;

export const SyncStatusSchema = z.object({
  folder: z.string().nullable(),
  running: z.boolean(),
  autoSync: z.boolean(),
  lastRun: SyncReportSchema.nullable(),
  lastError: SyncErrorSchema.nullable(),
  pending: z.array(SyncFileSchema.extend({ hash: z.string() })),
});
export type SyncStatus = z.infer<typeof SyncStatusSchema>;

/** Version du contrat JSON d'export des sorties vers le Life OS (Obsidian). */
export const LIFE_OS_EXPORT_VERSION = 1 as const;

export const ExportedPlannedRouteSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  kind: HikeSchema.shape.kind,
  alltrailsUrl: z.httpUrl().nullable(),
  dogPolicy: HikeSchema.shape.dogPolicy,
  tags: z.array(z.string()),
  rating: z.number().int().min(1).max(5).nullable(),
  gpxHash: z.string().min(1),
  plannedMetrics: z.object({
    distanceMeters: z.number().int().nonnegative(),
    elevationGainMeters: z.number().nonnegative().nullable(),
    elevationLossMeters: z.number().nonnegative().nullable(),
    estimatedDurationSeconds: z.number().int().nonnegative(),
  }),
});
export type ExportedPlannedRoute = z.infer<typeof ExportedPlannedRouteSchema>;

export const ExportedActivitySchema = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  source: ActivitySourceSchema,
  sourceId: z.string().nullable(),
  /** Première heure de la trace telle qu'écrite dans le GPX (fuseau conservé). */
  activityDate: z.string().nullable(),
  /** Dernière heure de la trace telle qu'écrite dans le GPX. */
  endedAt: z.string().nullable(),
  /** Date et heures locales (dans `timeZone`), pratiques pour les notes Obsidian. */
  localDate: IsoDateSchema.nullable(),
  localStartTime: TimeSchema.nullable(),
  localEndTime: TimeSchema.nullable(),
  timeZone: z.string().min(1),
  metrics: z.object({
    distanceMeters: z.number().nonnegative(),
    /** Durée écoulée, pauses comprises (jamais un temps en mouvement). */
    durationSeconds: z.number().nonnegative().nullable(),
    elevationGainMeters: z.number().nonnegative().nullable(),
    elevationLossMeters: z.number().nonnegative().nullable(),
    pointCount: z.number().int().positive(),
    segmentCount: z.number().int().positive(),
    origin: ActivityDraftSchema.shape.metricsOrigin,
  }),
  start: LatLngSchema,
  end: LatLngSchema,
  provenance: z.object({
    originalFileName: z.string(),
    originalFile: z.string().min(1),
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
    importedAt: IsoDateTimeSchema,
  }),
  notes: z.string().nullable(),
});
export type ExportedActivity = z.infer<typeof ExportedActivitySchema>;

/** Une sortie et, séparément, la rando prévue éventuellement liée (jamais fusionnées). */
export const ActivityExportEntrySchema = z.object({
  activity: ExportedActivitySchema,
  plannedRoute: ExportedPlannedRouteSchema.nullable(),
});
export type ActivityExportEntry = z.infer<typeof ActivityExportEntrySchema>;

/** Contrat JSON versionné (v1) pour une sortie enregistrée, cible Life OS Obsidian. */
export const ActivityExportSchema = ActivityExportEntrySchema.extend({
  version: z.literal(LIFE_OS_EXPORT_VERSION),
  kind: z.literal('activity'),
  target: z.literal('obsidian'),
  exportedAt: IsoDateTimeSchema,
});
export type ActivityExport = z.infer<typeof ActivityExportSchema>;

/** Lot JSON versionné (v1) de sorties enregistrées, de la plus récente à la plus ancienne. */
export const ActivityExportBundleSchema = z.object({
  version: z.literal(LIFE_OS_EXPORT_VERSION),
  kind: z.literal('activity-export-bundle'),
  target: z.literal('obsidian'),
  exportedAt: IsoDateTimeSchema,
  count: z.number().int().nonnegative(),
  items: z.array(ActivityExportEntrySchema),
});
export type ActivityExportBundle = z.infer<typeof ActivityExportBundleSchema>;

export const StopSchema = z.discriminatedUnion('kind', [
  z.object({
    id: z.uuid(),
    kind: z.literal('hike'),
    hikeId: z.uuid(),
    startTime: TimeSchema.optional(),
    departurePlaceId: z.uuid().optional(),
    stayPlaceId: z.uuid().optional(),
  }),
  z.object({
    id: z.uuid(),
    kind: z.literal('place'),
    placeId: z.uuid(),
    durationMin: z.number().nonnegative().optional(),
    departurePlaceId: z.uuid().optional(),
  }),
]);
export type Stop = z.infer<typeof StopSchema>;

/** Départ et séjour d'une étape, tels que saisis. Sans départ : le séjour précédent. */
export type PlaceInput = Pick<Place, 'name' | 'location' | 'url'>;
export type StopPlaces = { departure: PlaceInput | null; stay: PlaceInput | null };

export const DaySchema = z.object({
  date: IsoDateSchema,
  index: z.number().int().positive(),
  title: z.string().optional(),
  stops: z.array(StopSchema),
  nightPlaceId: z.uuid().optional(),
  backupHikeIds: z.array(z.uuid()),
  notes: z.string().optional(),
});
export type Day = z.infer<typeof DaySchema>;

export const ExpenseSchema = z.object({
  id: z.uuid(),
  label: z.string().min(1),
  amount: z.number().nonnegative(),
  category: z.enum(['lodging', 'energy', 'toll', 'food', 'activity', 'other']),
});
export type Expense = z.infer<typeof ExpenseSchema>;

export const ChecklistItemSchema = z.object({
  id: z.uuid(),
  label: z.string().min(1),
  done: z.boolean(),
});
export type ChecklistItem = z.infer<typeof ChecklistItemSchema>;

export const VehicleSchema = z.object({
  batteryKwh: z.number().positive(),
  startPercent: z.number().min(0).max(100),
  consumptionKwhPer100km: z.number().positive(),
});
export type Vehicle = z.infer<typeof VehicleSchema>;

const endsAfterStart = (dates: { startDate: string; endDate: string }) =>
  dates.endDate >= dates.startDate;
const endsAfterStartError = {
  message: 'La date de fin doit être postérieure ou égale à la date de début',
  path: ['endDate'],
};

export const TripSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: z.uuid(),
    slug: SlugSchema,
    name: z.string().min(1),
    startDate: IsoDateSchema,
    endDate: IsoDateSchema,
    origin: PlaceSchema.optional(),
    destination: PlaceSchema.optional(),
    travelers: z.object({ withDog: z.boolean(), electricVehicle: z.boolean().optional() }),
    vehicle: VehicleSchema.optional(),
    hikes: z.array(HikeSchema),
    places: z.array(PlaceSchema),
    days: z.array(DaySchema),
    expenses: z.array(ExpenseSchema).optional(),
    checklist: z.array(ChecklistItemSchema).optional(),
    obsidian: z
      .object({
        projectName: z.string().min(1),
        carnetPath: z.string().min(1),
        lastExportAt: IsoDateTimeSchema,
      })
      .optional(),
    /** Champ hérité des voyages exportés avant l'abandon de Notion : conservé pour la lecture. */
    notion: z
      .object({
        projectPageId: z.string().optional(),
        itineraryPageId: z.string().optional(),
        lastExportAt: IsoDateTimeSchema.optional(),
      })
      .optional(),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  })
  .refine(endsAfterStart, endsAfterStartError);
export type Trip = z.infer<typeof TripSchema>;

/** Corps de POST /api/trips. */
export const NewTripSchema = z
  .object({
    name: z.string().trim().min(1, 'Nom du voyage requis'),
    startDate: IsoDateSchema,
    endDate: IsoDateSchema,
    withDog: z.boolean(),
    electricVehicle: z.boolean().optional(),
  })
  .refine(endsAfterStart, endsAfterStartError);
export type NewTrip = z.infer<typeof NewTripSchema>;

export const TripSummarySchema = z.object({
  slug: SlugSchema,
  name: z.string(),
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
  dayCount: z.number().int().positive(),
  totalKm: z.number().nonnegative(),
  totalElevationGainM: z.number().nonnegative(),
  lastExportAt: IsoDateTimeSchema.nullable(),
});
export type TripSummary = z.infer<typeof TripSummarySchema>;

export const DriveLegSchema = z.object({
  from: LatLngSchema,
  to: LatLngSchema,
  distanceKm: z.number().nonnegative(),
  durationMin: z.number().nonnegative(),
  geometry: z.object({
    type: z.literal('LineString'),
    coordinates: z.array(z.array(z.number())),
  }),
  source: z.enum(['graphhopper', 'ors', 'ign', 'straight-line-fallback']),
});
export type DriveLeg = z.infer<typeof DriveLegSchema>;

export const ItineraryLegSchema = DriveLegSchema.extend({
  fromName: z.string(),
  toName: z.string(),
  dayIndex: z.number().int().positive(),
  stopId: z.string().nullable(),
  phase: z.enum(['enter', 'stay', 'end']),
  trailToStay: z.boolean(),
});
export type ItineraryLeg = z.infer<typeof ItineraryLegSchema>;

export const ItinerarySchema = z.object({ legs: z.array(ItineraryLegSchema) });
export type Itinerary = z.infer<typeof ItinerarySchema>;

export const GeocodeResultSchema = z.object({ label: z.string(), location: LatLngSchema });
export type GeocodeResult = z.infer<typeof GeocodeResultSchema>;

export const MapLinkResultSchema = z.object({
  name: z.string(),
  location: LatLngSchema,
  url: z.string(),
  approximate: z.boolean(),
});
export type MapLinkResult = z.infer<typeof MapLinkResultSchema>;

/** `huginn` : Claude via Huginn, seul fournisseur en `HUGINN_MODE=huginn` (lot H3b). */
export const AssistantProviderIdSchema = z.enum(['anthropic', 'openai', 'mistral', 'huginn']);
export type AssistantProviderId = z.infer<typeof AssistantProviderIdSchema>;

export const ChargingStationSchema = z.object({
  id: z.string(),
  name: z.string(),
  address: z.string(),
  operator: z.string(),
  network: z.string().nullable().optional(),
  location: LatLngSchema,
  maxPowerKw: z.number().nonnegative(),
  points: z.number().int().nonnegative(),
  connectors: z.array(z.string()),
  hours: z.string().nullable(),
});
export type ChargingStation = z.infer<typeof ChargingStationSchema>;

/** Borne gardée d'un voyage à l'autre : issue de la base nationale, ou d'un lien Google Maps. */
export const FavoriteStationSchema = ChargingStationSchema.extend({ url: z.string().optional() });
export type FavoriteStation = z.infer<typeof FavoriteStationSchema>;

export const SettingsSchema = z.object({
  pace: z.object({
    flatKmh: z.number().positive(),
    ascentMPerH: z.number().positive(),
    descentMPerH: z.number().positive(),
    breakFactor: z.number().positive(),
  }),
  dayStartTime: TimeSchema,
  thresholds: z.object({
    maxHikingHoursPerDay: z.number().positive().optional(),
    maxElevationGainPerDay: z.number().positive().optional(),
    maxDrivingHoursPerDay: z.number().positive().optional(),
    maxTotalActiveHoursPerDay: z.number().positive().optional(),
    latestEndTime: TimeSchema.optional(),
  }),
  mapBaseLayer: z.enum(['ign-plan', 'ortho', 'osm']),
  mapBaseOpacity: z.number().min(0).max(1).optional(),
  mapOverlays: z.array(z.string()).optional(),
  mapHiddenLayers: z.array(z.string()).optional(),
  /** Coût par conversation au-delà duquel l'assistant prévient, en dollars. */
  assistantBudgetUsd: z.number().positive().optional(),
  assistantProvider: AssistantProviderIdSchema.optional(),
  favoriteNetworks: z.array(z.string()).optional(),
  favoriteNetworksOnly: z.boolean().optional(),
  favoriteStations: z.array(FavoriteStationSchema).optional(),
  /** Dossier où déposer les exports GPX d'AllTrails, importés par la synchronisation. */
  activityImportFolder: z.string().min(1).optional(),
  /** Synchronisation automatique du dossier, désactivée par défaut. */
  activityAutoSync: z.boolean().optional(),
  /** Chemin absolu du vault Obsidian (remplace OBSIDIAN_VAULT_DIR si renseigné). */
  obsidianVaultDir: z.string().min(1).optional(),
  /** Instances Geotrek supplémentaires (URLs de base d'API v2) pour la découverte. */
  geotrekInstances: z.array(z.string().url()).optional(),
});
export type Settings = z.infer<typeof SettingsSchema>;

/** `incomplete` : des zones n'ont pas répondu, la liste peut être partielle. */
export const ChargingSearchSchema = z.object({
  stations: z.array(ChargingStationSchema),
  incomplete: z.boolean(),
});
export type ChargingSearch = z.infer<typeof ChargingSearchSchema>;

export const DayWeatherSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('forecast'),
    tempMinC: z.number(),
    tempMaxC: z.number(),
    precipitationMm: z.number(),
    windKmh: z.number(),
    code: z.number(),
  }),
  z.object({ status: z.literal('later'), availableFrom: IsoDateSchema }),
  z.object({ status: z.literal('unavailable') }),
]);
export type DayWeather = z.infer<typeof DayWeatherSchema>;

export const PoiSchema = z.object({
  id: z.string(),
  kind: z.enum(['water', 'hut', 'camping', 'parking']),
  name: z.string(),
  location: LatLngSchema,
});
export type Poi = z.infer<typeof PoiSchema>;

export const ObsidianProjectSchema = z.object({
  name: z.string().min(1),
  path: z.string().min(1),
  area: z.string().nullable(),
  status: z.string().nullable(),
});
export type ObsidianProject = z.infer<typeof ObsidianProjectSchema>;

export const ObsidianTripExportRequestSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('create'),
    projectName: z.string().trim().min(1).optional(),
  }),
  z.object({
    mode: z.literal('link'),
    projectName: z.string().trim().min(1),
  }),
]);
export type ObsidianTripExportRequest = z.infer<typeof ObsidianTripExportRequestSchema>;

export const ObsidianTripPreviewSchema = z.object({
  markdown: z.string(),
  outcome: z.string(),
  carnetTitle: z.string(),
});
export type ObsidianTripPreview = z.infer<typeof ObsidianTripPreviewSchema>;

export const ObsidianActivityExportRequestSchema = z.object({
  projectName: z.string().trim().min(1).nullable().optional(),
});
export type ObsidianActivityExportRequest = z.infer<typeof ObsidianActivityExportRequestSchema>;

export const ObsidianActivityPreviewSchema = z.object({
  fileName: z.string().min(1),
  relativePath: z.string().min(1),
  markdown: z.string(),
});
export type ObsidianActivityPreview = z.infer<typeof ObsidianActivityPreviewSchema>;

export const DEFAULT_SETTINGS: Settings = {
  pace: { flatKmh: 4, ascentMPerH: 300, descentMPerH: 500, breakFactor: 1 },
  dayStartTime: '08:30',
  thresholds: {},
  mapBaseLayer: 'ign-plan',
};

export const BasemapArchiveIdSchema = z.enum([
  'base_world',
  'base_regional',
  'terrain_regional',
  'outdoor_regional',
]);
export type BasemapArchiveId = z.infer<typeof BasemapArchiveIdSchema>;

export const BasemapArchiveKindSchema = z.enum(['vector', 'raster-dem']);
export type BasemapArchiveKind = z.infer<typeof BasemapArchiveKindSchema>;

export const BasemapTerrainEncodingSchema = z.enum(['mapbox', 'terrarium']);
export type BasemapTerrainEncoding = z.infer<typeof BasemapTerrainEncodingSchema>;

/** Empreinte SHA-256 attendue du schéma vendored `shared/vendor/geodata/basemap-manifest.schema.json`. */
export const BASEMAP_MANIFEST_SCHEMA_SHA256 =
  'bd18caf7dc59b46d66f4aca9082dda9fd77969fa8a15bf7b902e79ea8142d416';

export const BasemapArchiveInfoSchema = z.object({
  id: BasemapArchiveIdSchema,
  url: z.string().min(1),
  kind: BasemapArchiveKindSchema,
  schemaName: z.string().min(1),
  schemaMajor: z.number().int().min(1),
  minzoom: z.number().int().min(0).max(22),
  maxzoom: z.number().int().min(0).max(22),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  attribution: z.string().min(1),
  encoding: BasemapTerrainEncodingSchema.optional(),
  tileSize: z.union([z.literal(256), z.literal(512)]).optional(),
});
export type BasemapArchiveInfo = z.infer<typeof BasemapArchiveInfoSchema>;

export const BasemapInputInfoSchema = z.object({
  name: z.string().min(1),
  version: z.string(),
  sha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  license: z.string().optional(),
});
export type BasemapInputInfo = z.infer<typeof BasemapInputInfoSchema>;

/** État du fond hors-ligne partagé `geodata` (ADR-0001), exposé par `GET /api/basemap`. */
export const BasemapInfoSchema = z.object({
  available: z.boolean(),
  reason: z.string().nullable(),
  dataVersion: z.string().nullable(),
  terrain: z.boolean(),
  terrainReason: z.string().nullable(),
  archives: z.array(BasemapArchiveInfoSchema),
  glyphsUrl: z.string().nullable(),
  fontstacks: z.array(z.string()),
  spriteUrl: z.string().nullable(),
  inputs: z.array(BasemapInputInfoSchema),
});
export type BasemapInfo = z.infer<typeof BasemapInfoSchema>;

/** Résumé compact du fond hors-ligne inclus dans `GET /api/health`. */
export const BasemapHealthSummarySchema = z.object({
  available: z.boolean(),
  reason: z.string().nullable(),
  dataVersion: z.string().nullable(),
  terrain: z.boolean(),
  terrainReason: z.string().nullable(),
});
export type BasemapHealthSummary = z.infer<typeof BasemapHealthSummarySchema>;

export const HealthSchema = z.object({
  ors: z.enum(['configured', 'missing', 'invalid']),
  obsidian: z.enum(['configured', 'missing', 'invalid']),
  assistant: z.enum(['configured', 'missing']),
  assistantProviders: z.array(AssistantProviderIdSchema),
  /** V2 — GraphHopper local : 'configured' si GRAPHHOPPER_URL renseigné et le serveur répond. */
  graphhopper: z.enum(['configured', 'missing', 'unreachable']).optional(),
  /** Fond hors-ligne partagé `geodata` (ADR-0001). */
  basemap: BasemapHealthSummarySchema.optional(),
});
export type Health = z.infer<typeof HealthSchema>;

/** Pondération de l'intention de découverte (tous les poids dans [0, 1]). */
export const DiscoveryIntentSchema = z.object({
  scenic: z.number().min(0).max(1).default(0.5),
  isolation: z.number().min(0).max(1).default(0.5),
  heritage: z.number().min(0).max(1).default(0.3),
  novelty: z.number().min(0).max(1).default(0.4),
});
export type DiscoveryIntent = z.infer<typeof DiscoveryIntentSchema>;

/** Requête de découverte de boucles autour d'une origine (Phase 3, sans LLM). */
export const DiscoveryQuerySchema = z
  .object({
    origin: LatLngSchema,
    maxDriveMin: z.number().min(5).max(180).default(45),
    minDistanceKm: z.number().min(0.5).max(100).default(5),
    maxDistanceKm: z.number().min(0.5).max(100).default(15),
    maxElevationGainM: z.number().nonnegative().optional(),
    maxDurationMin: z.number().positive().optional(),
    maxPavedRatio: z.number().min(0).max(1).optional(),
    withDog: z.boolean().default(false),
    loopsOnly: z.boolean().default(true),
    intent: DiscoveryIntentSchema.optional(),
    limit: z.number().int().min(1).max(30).default(10),
    diversityLambda: z.number().min(0).max(1).default(0.72),
  })
  .refine((q) => q.maxDistanceKm >= q.minDistanceKm, {
    message: 'La distance maximale doit être supérieure ou égale à la distance minimale',
    path: ['maxDistanceKm'],
  });
export type DiscoveryQuery = z.infer<typeof DiscoveryQuerySchema>;

export const UncertaintyCodeSchema = z.enum([
  'DOG_ACCESS_UNKNOWN',
  'RESERVE_REGULATION_CHECK',
  'OSM_SURFACE_INCOMPLETE',
  'OSM_GEOMETRY_INCOMPLETE',
  'ACCESS_RESTRICTED',
  'ELEVATION_MISSING',
]);

/** Origine d'un itinéraire proposé par la découverte (TRAILS-API-PLAN.md). */
export const TrailSourceTypeSchema = z.enum([
  'osm_relation',
  'osm_live',
  'geotrek',
  'pdipr',
  'ignrando',
  'outdooractive',
]);
export type TrailSourceType = z.infer<typeof TrailSourceTypeSchema>;

export const SuggestionResultSchema = z.object({
  trailId: z.string().min(1),
  osmRelationId: z.number().int().nullable(),
  sourceType: TrailSourceTypeSchema,
  /** Vrai pour les itinéraires officiels balisés (PDIPR, IGNrando'). */
  official: z.boolean().optional(),
  name: z.string().min(1),
  kind: z.enum(['loop', 'out-and-back', 'point-to-point']),
  distanceMeters: z.number().int().nonnegative(),
  elevationGainMeters: z.number().int().nonnegative().nullable(),
  elevationLossMeters: z.number().int().nonnegative().nullable(),
  estimatedDurationMin: z.number().nonnegative(),
  difficulty: z.enum(['easy', 'moderate', 'hard']),
  pavedRatio: z.number().min(0).max(1),
  surfaceUnknownRatio: z.number().min(0).max(1),
  dogPolicy: z.enum(['allowed', 'leashed', 'forbidden', 'unknown']),
  inReserve: z.boolean(),
  start: LatLngSchema,
  estimatedDriveMin: z.number().nonnegative(),
  geometry: z.object({
    type: z.literal('LineString'),
    coordinates: z.array(z.tuple([z.number(), z.number()])),
  }),
  scores: z.object({
    total: z.number().min(0).max(1),
    scenic: z.number().min(0).max(1),
    isolation: z.number().min(0).max(1),
    heritage: z.number().min(0).max(1),
    novelty: z.number().min(0).max(1),
    pavedPenalty: z.number().min(0).max(1),
  }),
  noveltyStatus: z.enum(['new', 'done_before', 'rejected_before']),
  explanation: z.object({
    positives: z.array(z.string()),
    tradeoffs: z.array(z.string()),
    uncertainties: z.array(UncertaintyCodeSchema),
  }),
  provenance: z.object({
    snapshotId: z.string(),
    regionName: z.string(),
    sources: z.array(z.string()),
    sourceType: TrailSourceTypeSchema,
    osmRelationId: z.number().int().nullable(),
    /** Nom lisible de la source externe, ex. « Geotrek — Parc national des Écrins ». */
    sourceName: z.string().optional(),
  }),
});
export type SuggestionResult = z.infer<typeof SuggestionResultSchema>;

export const DiscoveryResponseSchema = z.object({
  totalMatching: z.number().int().nonnegative(),
  isochroneSource: z.enum(['ign', 'radius-fallback']),
  snapshotId: z.string(),
  suggestions: z.array(SuggestionResultSchema),
});
export type DiscoveryResponse = z.infer<typeof DiscoveryResponseSchema>;

/** V7 — réponse de POST /api/discover/intent : la phrase traduite en query + les suggestions. */
export const DiscoveryIntentRequestSchema = z.object({
  origin: LatLngSchema,
  originName: z.string().optional(),
  message: z.string().trim().min(1).max(500),
  baseQuery: z
    .object({
      maxDriveMin: z.number().min(5).max(180).optional(),
      minDistanceKm: z.number().min(0.5).max(100).optional(),
      maxDistanceKm: z.number().min(0.5).max(100).optional(),
      maxElevationGainM: z.number().nonnegative().optional(),
      maxDurationMin: z.number().positive().optional(),
      maxPavedRatio: z.number().min(0).max(1).optional(),
      withDog: z.boolean().optional(),
      loopsOnly: z.boolean().optional(),
      intent: DiscoveryIntentSchema.partial().optional(),
      limit: z.number().int().min(1).max(30).optional(),
      diversityLambda: z.number().min(0).max(1).optional(),
    })
    .optional(),
});
export type DiscoveryIntentRequest = z.infer<typeof DiscoveryIntentRequestSchema>;

export const DiscoveryIntentResponseSchema = DiscoveryResponseSchema.extend({
  summary: z.string(),
  query: DiscoveryQuerySchema,
});
export type DiscoveryIntentResponse = z.infer<typeof DiscoveryIntentResponseSchema>;

/** V2 — requête d'isochrone GraphHopper local (budget temps en minutes). */
export const IsochroneRequestSchema = z.object({
  origin: LatLngSchema,
  timeLimitMin: z.number().int().min(5).max(180).default(45),
  profile: z.enum(['car', 'hike']).default('car'),
  buckets: z.number().int().min(1).max(10).default(5),
});
export type IsochroneRequest = z.infer<typeof IsochroneRequestSchema>;

/** V2 — polygone d'isochrone renvoyé par GraphHopper (GeoJSON Polygon). */
export const IsochroneResponseSchema = z.object({
  source: z.literal('graphhopper'),
  profile: z.enum(['car', 'hike']),
  timeLimitMin: z.number().int(),
  polygons: z.array(
    z.object({
      type: z.literal('Polygon'),
      /** GeoJSON Polygon : array de rings, chaque ring = array de positions [lng, lat]. */
      coordinates: z.array(z.array(z.tuple([z.number(), z.number()]))),
      bucket: z.number().int().nonnegative(),
    }),
  ),
});
export type IsochroneResponse = z.infer<typeof IsochroneResponseSchema>;

export const SuggestionFeedbackVerdictSchema = z.enum(['saved', 'liked', 'dismissed']);
export type SuggestionFeedbackVerdict = z.infer<typeof SuggestionFeedbackVerdictSchema>;

export const NewSuggestionFeedbackSchema = z.object({
  trailId: z.string().min(1),
  origin: LatLngSchema,
  verdict: SuggestionFeedbackVerdictSchema,
  reason: z.string().trim().max(200).optional(),
});
export type NewSuggestionFeedback = z.infer<typeof NewSuggestionFeedbackSchema>;

export const SuggestionFeedbackSchema = NewSuggestionFeedbackSchema.extend({
  id: z.uuid(),
  createdAt: IsoDateTimeSchema,
});
export type SuggestionFeedback = z.infer<typeof SuggestionFeedbackSchema>;

/** Catégorie d'une étape bonus issue du catalogue OSM (`places`). */
export const BonusStopCategorySchema = z.enum([
  'viewpoint',
  'heritage',
  'village',
  'water',
  'peak',
]);
export type BonusStopCategory = z.infer<typeof BonusStopCategorySchema>;

/** Étape bonus (< 15 min de détour) assemblable à une escapade. */
export const BonusStopSchema = z.object({
  placeId: z.string().min(1),
  name: z.string().min(1),
  category: BonusStopCategorySchema,
  location: LatLngSchema,
  detourMin: z.number().nonnegative(),
  detourKm: z.number().nonnegative(),
  distanceFromTrailKm: z.number().nonnegative(),
  attribution: z.string().min(1),
});
export type BonusStop = z.infer<typeof BonusStopSchema>;

/** Tronçon de la chronologie porte-à-porte d'une escapade. */
export const EscapadeTimelineItemSchema = z.object({
  kind: z.enum(['origin', 'approach', 'anchor', 'bonus-drive', 'bonus-visit', 'return']),
  label: z.string().min(1),
  startMin: z.number().int().nonnegative(),
  endMin: z.number().int().nonnegative(),
  durationMin: z.number().int().nonnegative(),
  distanceKm: z.number().nonnegative().optional(),
});
export type EscapadeTimelineItem = z.infer<typeof EscapadeTimelineItemSchema>;

export const EscapadeOriginSchema = z.object({
  name: z.string().trim().min(1),
  location: LatLngSchema,
});
export type EscapadeOrigin = z.infer<typeof EscapadeOriginSchema>;

/** V6 — pack d'escapade hors-ligne stocké dans l'OPFS du navigateur. */
export const OfflinePackSchema = z.object({
  escapadeId: z.string().min(1),
  title: z.string().min(1),
  savedAt: IsoDateTimeSchema,
  /** Contenu GPX 1.1 de la trace. */
  gpx: z.string().min(1),
  suggestion: SuggestionResultSchema,
  origin: EscapadeOriginSchema,
});
export type OfflinePack = z.infer<typeof OfflinePackSchema>;

/** Corps de POST/PUT /api/escapades : la chronologie est recalculée de façon déterministe. */
export const NewEscapadeSchema = z.object({
  title: z.string().trim().min(1, 'Titre requis'),
  origin: EscapadeOriginSchema,
  startTime: TimeSchema.default('09:00'),
  suggestion: SuggestionResultSchema,
  bonusStop: BonusStopSchema.nullable().default(null),
  bonusDurationMin: z.number().int().min(10).max(240).default(45),
  notes: z.string().trim().max(2000).optional(),
});
export type NewEscapade = z.infer<typeof NewEscapadeSchema>;

export const EscapadeSchema = NewEscapadeSchema.extend({
  id: z.uuid(),
  timeline: z.array(EscapadeTimelineItemSchema),
  totalDriveMin: z.number().int().nonnegative(),
  totalDurationMin: z.number().int().nonnegative(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Escapade = z.infer<typeof EscapadeSchema>;

export const AddEscapadeToTripRequestSchema = z.object({
  tripSlug: SlugSchema,
  dayIndex: z.number().int().positive().default(1),
});
export type AddEscapadeToTripRequest = z.infer<typeof AddEscapadeToTripRequestSchema>;

export const AddEscapadeToTripResponseSchema = z.object({
  trip: TripSchema,
  hike: HikeSchema,
});
export type AddEscapadeToTripResponse = z.infer<typeof AddEscapadeToTripResponseSchema>;
