import { z } from 'zod';
import type { Proposal } from '../../shared/plan-impact';
import { ProposalSchema } from '../../shared/plan-impact';
import { downloadBlob } from './utils';
import {
  type Activity,
  type ActivityExport,
  type ActivityExportBundle,
  ActivityExportBundleSchema,
  ActivityExportSchema,
  type ActivityJournalUpdate,
  type ActivityPreview,
  ActivityPreviewSchema,
  ActivitySchema,
  type AddEscapadeToTripRequest,
  type AddEscapadeToTripResponse,
  AddEscapadeToTripResponseSchema,
  type BasemapInfo,
  BasemapInfoSchema,
  type BonusStop,
  BonusStopSchema,
  type ChargingSearch,
  type SyncFile,
  SyncFileSchema,
  type SyncReport,
  SyncReportSchema,
  type SyncStatus,
  SyncStatusSchema,
  ChargingSearchSchema,
  type DayWeather,
  DayWeatherSchema,
  type DiscoveryIntentResponse,
  DiscoveryIntentResponseSchema,
  type DiscoveryQuery,
  type DiscoveryResponse,
  DiscoveryResponseSchema,
  type Escapade,
  EscapadeSchema,
  type GeocodeResult,
  GeocodeResultSchema,
  type Health,
  HealthSchema,
  type Hike,
  HikeSchema,
  type LatLng,
  type MapLinkResult,
  MapLinkResultSchema,
  type Itinerary,
  ItinerarySchema,
  type LibraryHike,
  type LibraryHikeFields,
  LibraryHikeSchema,
  type LibraryLinks,
  LibraryLinksSchema,
  type NewEscapade,
  type NewOuting,
  type NewSuggestionFeedback,
  type SuggestionResult,
  type NewTrip,
  type ObsidianActivityExportRequest,
  type ObsidianActivityPreview,
  ObsidianActivityPreviewSchema,
  type ObsidianProject,
  ObsidianProjectSchema,
  type ObsidianTripExportRequest,
  type ObsidianTripPreview,
  ObsidianTripPreviewSchema,
  type Poi,
  PoiSchema,
  type Settings,
  SettingsSchema,
  type SuggestionFeedback,
  SuggestionFeedbackSchema,
  type Trip,
  TripSchema,
  type TripSummary,
  TripSummarySchema,
} from '../../shared/schema';

const AssistantEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('status'), text: z.string() }),
  z.object({ type: z.literal('proposal'), proposal: ProposalSchema }),
  z.object({ type: z.literal('error'), message: z.string() }),
  z.object({
    type: z.literal('done'),
    usage: z.object({ costUsd: z.number().nullable() }).loose(),
  }),
]);
export type AssistantEvent = z.infer<typeof AssistantEventSchema>;
export type { Proposal };

async function request(route: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`/api${route}`, init);
  if (response.ok) return response;
  const body: unknown = await response.json().catch(() => null);
  const parsed = z.object({ error: z.string() }).safeParse(body);
  throw new Error(parsed.success ? parsed.data.error : `Erreur ${response.status}`);
}

/** Extrait le nom de fichier de `Content-Disposition` et déclenche le téléchargement navigateur. */
async function downloadFromResponse(response: Response, fallbackName: string): Promise<void> {
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = /filename="([^"]+)"/.exec(disposition);
  downloadBlob(blob, match?.[1] ?? fallbackName);
}

export const api = {
  async listTrips(): Promise<TripSummary[]> {
    const response = await request('/trips');
    return z.array(TripSummarySchema).parse(await response.json());
  },

  async getTrip(slug: string): Promise<Trip> {
    return TripSchema.parse(await (await request(`/trips/${slug}`)).json());
  },

  async createTrip(input: NewTrip): Promise<Trip> {
    const response = await request('/trips', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    return TripSchema.parse(await response.json());
  },

  async saveTrip(trip: Trip): Promise<Trip> {
    const response = await request(`/trips/${trip.slug}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(trip),
    });
    return TripSchema.parse(await response.json());
  },

  async uploadGpx(
    slug: string,
    file: File,
    fields: { name: string; alltrailsUrl: string } = { name: '', alltrailsUrl: '' },
  ): Promise<Hike> {
    const body = new FormData();
    body.set('file', file);
    body.set('name', fields.name);
    body.set('alltrailsUrl', fields.alltrailsUrl);
    const response = await request(`/trips/${slug}/gpx`, { method: 'POST', body });
    return HikeSchema.parse(await response.json());
  },

  async listActivities(): Promise<Activity[]> {
    return z.array(ActivitySchema).parse(await (await request('/activities')).json());
  },

  /** Lit et calcule la sortie sans rien enregistrer. */
  async previewActivity(file: File): Promise<ActivityPreview> {
    const body = new FormData();
    body.set('file', file);
    const response = await request('/activities/preview', { method: 'POST', body });
    return ActivityPreviewSchema.parse(await response.json());
  },

  async importActivity(
    file: File,
    options: { title: string; confirmProbableDuplicate: boolean },
  ): Promise<Activity> {
    const body = new FormData();
    body.set('file', file);
    body.set('title', options.title);
    body.set('confirmProbableDuplicate', String(options.confirmProbableDuplicate));
    const response = await request('/activities', { method: 'POST', body });
    return ActivitySchema.parse(await response.json());
  },

  /** Trace complète, un tracé par segment, en [lng, lat]. */
  async activityTrack(id: string): Promise<number[][][]> {
    const response = await request(`/activities/${id}/track`);
    const feature = z
      .object({ geometry: z.object({ coordinates: z.array(z.array(z.array(z.number()))) }) })
      .parse(await response.json());
    return feature.geometry.coordinates;
  },

  /** Lie une sortie à une rando prévue, ou retire le lien avec `null`. */
  async linkActivity(id: string, routeId: string | null): Promise<Activity> {
    const response = await request(`/activities/${id}/link`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ routeId }),
    });
    return ActivitySchema.parse(await response.json());
  },

  async routeSuggestions(id: string): Promise<{ routeId: string; share: number }[]> {
    const response = await request(`/activities/${id}/route-suggestions`);
    return z
      .array(z.object({ routeId: z.string(), share: z.number() }))
      .parse(await response.json());
  },

  /** Lie une sortie à une escapade enregistrée, ou retire le lien avec `null`. */
  async linkActivityEscapade(id: string, escapadeId: string | null): Promise<Activity> {
    const response = await request(`/activities/${id}/escapade-link`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ escapadeId }),
    });
    return ActivitySchema.parse(await response.json());
  },

  async escapadeSuggestions(id: string): Promise<{ escapadeId: string; share: number }[]> {
    const response = await request(`/activities/${id}/escapade-suggestions`);
    return z
      .array(z.object({ escapadeId: z.string(), share: z.number() }))
      .parse(await response.json());
  },

  /** Enregistre la note (1–5) et le commentaire du Journal d'une sortie. */
  async updateActivityJournal(id: string, update: ActivityJournalUpdate): Promise<Activity> {
    const response = await request(`/activities/${id}/journal`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(update),
    });
    return ActivitySchema.parse(await response.json());
  },

  async exportActivity(id: string): Promise<ActivityExport> {
    return ActivityExportSchema.parse(await (await request(`/activities/${id}/export`)).json());
  },

  async exportActivities(): Promise<ActivityExportBundle> {
    return ActivityExportBundleSchema.parse(await (await request('/activities/export')).json());
  },

  async syncStatus(): Promise<SyncStatus> {
    return SyncStatusSchema.parse(await (await request('/activities/sync')).json());
  },

  /** Importe les nouveaux GPX du dossier surveillé. */
  async runSync(): Promise<SyncReport> {
    const response = await request('/activities/sync', { method: 'POST' });
    return SyncReportSchema.parse(await response.json());
  },

  async decideSync(hash: string, action: 'import' | 'ignore'): Promise<SyncFile> {
    const response = await request('/activities/sync/decisions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hash, action }),
    });
    return SyncFileSchema.parse(await response.json());
  },

  async library(): Promise<LibraryHike[]> {
    return z.array(LibraryHikeSchema).parse(await (await request('/library')).json());
  },

  async updateLibraryHike(id: string, fields: LibraryHikeFields): Promise<LibraryHike> {
    const response = await request(`/library/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(fields),
    });
    return LibraryHikeSchema.parse(await response.json());
  },

  async deleteLibraryHike(id: string): Promise<void> {
    await request(`/library/${id}`, { method: 'DELETE' });
  },

  async addOuting(id: string, outing: NewOuting): Promise<LibraryHike> {
    const response = await request(`/library/${id}/outings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(outing),
    });
    return LibraryHikeSchema.parse(await response.json());
  },

  async deleteOuting(id: string, outingId: string): Promise<LibraryHike> {
    const response = await request(`/library/${id}/outings/${outingId}`, { method: 'DELETE' });
    return LibraryHikeSchema.parse(await response.json());
  },

  async libraryLinks(slug: string): Promise<LibraryLinks> {
    return LibraryLinksSchema.parse(await (await request(`/trips/${slug}/library-links`)).json());
  },

  async copyLibraryHike(slug: string, id: string): Promise<Hike> {
    const response = await request(`/trips/${slug}/library-hikes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    return HikeSchema.parse(await response.json());
  },

  async getSettings(): Promise<Settings> {
    return SettingsSchema.parse(await (await request('/settings')).json());
  },

  async saveSettings(settings: Settings): Promise<Settings> {
    const response = await request('/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(settings),
    });
    return SettingsSchema.parse(await response.json());
  },

  async getHealth(): Promise<Health> {
    return HealthSchema.parse(await (await request('/health')).json());
  },

  async obsidianTripPreview(slug: string): Promise<ObsidianTripPreview> {
    const response = await request(`/trips/${slug}/obsidian/preview`, { method: 'POST' });
    return ObsidianTripPreviewSchema.parse(await response.json());
  },

  async obsidianTripExport(slug: string, body: ObsidianTripExportRequest): Promise<Trip> {
    const response = await request(`/trips/${slug}/obsidian/export`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return TripSchema.parse(await response.json());
  },

  async obsidianActivityPreview(
    id: string,
    body: ObsidianActivityExportRequest,
  ): Promise<ObsidianActivityPreview> {
    const response = await request(`/activities/${id}/obsidian/preview`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return ObsidianActivityPreviewSchema.parse(await response.json());
  },

  async obsidianActivityExport(
    id: string,
    body: ObsidianActivityExportRequest,
  ): Promise<Activity> {
    const response = await request(`/activities/${id}/obsidian/export`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return ActivitySchema.parse(await response.json());
  },

  async obsidianProjects(query: string): Promise<ObsidianProject[]> {
    const response = await request(`/obsidian/projects?q=${encodeURIComponent(query)}`);
    return z.array(ObsidianProjectSchema).parse(await response.json());
  },

  async chargingStations(slug: string, minKw: number): Promise<ChargingSearch> {
    const response = await request(`/trips/${slug}/charging?minKw=${minKw}`);
    return ChargingSearchSchema.parse(await response.json());
  },

  async resolveMapLink(url: string): Promise<MapLinkResult> {
    const response = await request('/map-link', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    return MapLinkResultSchema.parse(await response.json());
  },

  async weather(slug: string): Promise<Record<string, DayWeather>> {
    const response = await request(`/trips/${slug}/weather`);
    return z.record(z.string(), DayWeatherSchema).parse(await response.json());
  },

  async pois(slug: string): Promise<Poi[]> {
    return z.array(PoiSchema).parse(await (await request(`/trips/${slug}/poi`)).json());
  },

  /** Lit la réponse ligne par ligne, au fil de l'eau. */
  async assistant(
    slug: string,
    body: { conversationId: string; message: string },
    onEvent: (event: AssistantEvent) => void,
  ): Promise<void> {
    const response = await request(`/trips/${slug}/assistant`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
    let pending = '';
    while (reader) {
      const { done, value } = await reader.read();
      pending += value ?? '';
      const lines = pending.split('\n');
      pending = done ? '' : (lines.pop() ?? '');
      for (const line of lines.filter(Boolean)) {
        onEvent(AssistantEventSchema.parse(JSON.parse(line)));
      }
      if (done) break;
    }
  },

  async geocode(query: string): Promise<GeocodeResult[]> {
    const response = await request(`/geocode?q=${encodeURIComponent(query)}`);
    return z.array(GeocodeResultSchema).parse(await response.json());
  },

  async computeItinerary(slug: string, refresh = false): Promise<Itinerary> {
    const route = `/trips/${slug}/itinerary${refresh ? '?refresh=1' : ''}`;
    const response = await request(route, { method: 'POST' });
    return ItinerarySchema.parse(await response.json());
  },

  async duplicateTrip(slug: string): Promise<Trip> {
    const response = await request(`/trips/${slug}/duplicate`, { method: 'POST' });
    return TripSchema.parse(await response.json());
  },

  async deleteTrip(slug: string): Promise<void> {
    await request(`/trips/${slug}`, { method: 'DELETE' });
  },

  /** Fond de carte hors-ligne partagé `geodata` (ADR-0001). */
  async basemap(): Promise<BasemapInfo> {
    const response = await request('/basemap');
    return BasemapInfoSchema.parse(await response.json());
  },

  async discover(query: Partial<DiscoveryQuery> & Pick<DiscoveryQuery, 'origin'>): Promise<DiscoveryResponse> {
    const response = await request('/discover', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(query),
    });
    return DiscoveryResponseSchema.parse(await response.json());
  },

  /** V7 — traduit une phrase libre en filtres via le LLM, puis lance la découverte. */
  async discoverIntent(input: {
    origin: LatLng;
    originName?: string;
    message: string;
    baseQuery?: Partial<DiscoveryQuery>;
  }): Promise<DiscoveryIntentResponse> {
    const response = await request('/discover/intent', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    return DiscoveryIntentResponseSchema.parse(await response.json());
  },

  /** Télécharge le GPX d'une suggestion de découverte (déclenche le téléchargement navigateur). */
  async downloadSuggestionGpx(suggestion: SuggestionResult): Promise<void> {
    const response = await request('/discover/gpx', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(suggestion),
    });
    await downloadFromResponse(response, 'trace.gpx');
  },

  /** Télécharge le fichier GPX original d'une rando d'un voyage. */
  async downloadHikeGpx(slug: string, hikeId: string): Promise<void> {
    await downloadFromResponse(
      await request(`/trips/${slug}/gpx/${hikeId}/download`),
      'trace.gpx',
    );
  },

  /** V2 — Télécharge le GPX du voyage complet (fusionné) ou d'un jour donné. */
  async downloadTripGpx(
    slug: string,
    options: { dayIndex?: number; includeBackups?: boolean; includeDrives?: boolean } = {},
  ): Promise<void> {
    const params = new URLSearchParams();
    if (options.dayIndex !== undefined) params.set('day', String(options.dayIndex));
    if (options.includeBackups) params.set('backups', '1');
    if (options.includeDrives) params.set('drives', '1');
    const query = params.toString();
    const fallback = options.dayIndex ? `${slug}-J${options.dayIndex}.gpx` : `${slug}.gpx`;
    await downloadFromResponse(
      await request(`/trips/${slug}/export/gpx${query ? `?${query}` : ''}`),
      fallback,
    );
  },

  /** V2 — Télécharge le roadbook PDF A4 du voyage. */
  async downloadTripRoadbook(slug: string): Promise<void> {
    await downloadFromResponse(
      await request(`/trips/${slug}/export/roadbook.pdf`),
      `Roadbook-${slug}.pdf`,
    );
  },

  async listDiscoveryFeedback(): Promise<SuggestionFeedback[]> {
    return z
      .array(SuggestionFeedbackSchema)
      .parse(await (await request('/discover/feedback')).json());
  },

  async addDiscoveryFeedback(input: NewSuggestionFeedback): Promise<SuggestionFeedback> {
    const response = await request('/discover/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    return SuggestionFeedbackSchema.parse(await response.json());
  },

  async bonusStops(trailStart: LatLng, origin: LatLng): Promise<BonusStop[]> {
    const params = new URLSearchParams({
      lat: String(trailStart.lat),
      lng: String(trailStart.lng),
      originLat: String(origin.lat),
      originLng: String(origin.lng),
    });
    const response = await request(`/discover/bonus-stops?${params.toString()}`);
    return z.array(BonusStopSchema).parse(await response.json());
  },

  async listEscapades(): Promise<Escapade[]> {
    return z.array(EscapadeSchema).parse(await (await request('/escapades')).json());
  },

  async createEscapade(input: NewEscapade): Promise<Escapade> {
    const response = await request('/escapades', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    return EscapadeSchema.parse(await response.json());
  },

  async updateEscapade(id: string, input: NewEscapade): Promise<Escapade> {
    const response = await request(`/escapades/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    return EscapadeSchema.parse(await response.json());
  },

  async deleteEscapade(id: string): Promise<void> {
    await request(`/escapades/${id}`, { method: 'DELETE' });
  },

  async addEscapadeToTrip(
    id: string,
    body: AddEscapadeToTripRequest,
  ): Promise<AddEscapadeToTripResponse> {
    const response = await request(`/escapades/${id}/add-to-trip`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return AddEscapadeToTripResponseSchema.parse(await response.json());
  },
};
