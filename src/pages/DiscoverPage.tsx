import { Button, Card, Chip, Input, Skeleton, Tabs, toast } from '@heroui/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Bookmark,
  CalendarPlus,
  Car,
  Clock,
  Compass,
  Landmark,
  Route,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AddEscapadeToTripDialog } from '@/components/AddEscapadeToTripDialog';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import {
  DiscoverFilters,
  ORIGIN_PRESETS,
  type DiscoverFilterState,
} from '@/components/DiscoverFilters';
import { DiscoverMap } from '@/components/DiscoverMap';
import {
  EscapadePreparePanel,
  type EscapadeDraft,
} from '@/components/EscapadePreparePanel';
import { SuggestionCard } from '@/components/SuggestionCard';
import { api } from '@/lib/api';
import { useEscapades, useSettings } from '@/lib/hooks';
import { saveOfflinePack, warmTileCache } from '@/lib/offline-pack';
import { suggestionToGpxXml } from '../../shared/escapade';
import { formatDuration, formatMeters } from '../../shared/format';
import type {
  DiscoveryQuery,
  DiscoveryResponse,
  Escapade,
  NewEscapade,
  SuggestionResult,
} from '../../shared/schema';

const DEFAULT_FILTERS: DiscoverFilterState = {
  origin: ORIGIN_PRESETS[0]!,
  maxDriveMin: 45,
  minDistanceKm: 5,
  maxDistanceKm: 15,
  maxElevationGainM: null,
  maxPavedPercent: null,
  withDog: false,
  loopsOnly: true,
  intent: {
    scenic: 0.6,
    isolation: 0.5,
    heritage: 0.3,
    novelty: 0.5,
  },
};

function toDiscoveryQuery(
  filters: DiscoverFilterState,
  overrides?: Partial<DiscoveryQuery>,
): Partial<DiscoveryQuery> & Pick<DiscoveryQuery, 'origin'> {
  return {
    origin: filters.origin.location,
    maxDriveMin: filters.maxDriveMin,
    minDistanceKm: filters.minDistanceKm,
    maxDistanceKm: filters.maxDistanceKm,
    maxElevationGainM: filters.maxElevationGainM ?? undefined,
    maxPavedRatio:
      filters.maxPavedPercent !== null ? filters.maxPavedPercent / 100 : undefined,
    withDog: filters.withDog,
    loopsOnly: filters.loopsOnly,
    intent: filters.intent,
    limit: 12,
    ...overrides,
  };
}

function draftToPayload(draft: EscapadeDraft): NewEscapade {
  return {
    title: draft.title.trim(),
    origin: draft.origin,
    startTime: draft.startTime,
    suggestion: draft.suggestion,
    bonusStop: draft.bonusStop,
    bonusDurationMin: draft.bonusDurationMin,
    ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
  };
}

function escapadeToDraft(escapade: Escapade): EscapadeDraft {
  return {
    id: escapade.id,
    title: escapade.title,
    origin: escapade.origin,
    startTime: escapade.startTime,
    suggestion: escapade.suggestion,
    bonusStop: escapade.bonusStop,
    bonusDurationMin: escapade.bonusDurationMin,
    notes: escapade.notes ?? '',
  };
}

export function DiscoverPage() {
  const queryClient = useQueryClient();
  const settings = useSettings();
  const escapades = useEscapades();

  const [activeTab, setActiveTab] = useState<'discover' | 'saved'>('discover');
  const [filters, setFilters] = useState<DiscoverFilterState>(DEFAULT_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [pickOriginMode, setPickOriginMode] = useState(false);
  const [result, setResult] = useState<DiscoveryResponse | null>(null);
  const [activeTrailId, setActiveTrailId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EscapadeDraft | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, 'liked' | 'dismissed'>>({});
  const [addDialogTarget, setAddDialogTarget] = useState<{
    title: string;
    hasBonusStop: boolean;
    savedId?: string;
  } | null>(null);
  const [intentText, setIntentText] = useState('');
  const [intentSummary, setIntentSummary] = useState<string | null>(null);
  const [deletingEscapade, setDeletingEscapade] = useState<Escapade | null>(null);
  const lastSurpriseId = useRef<string | null>(null);

  const openPrepare = useCallback(
    (suggestion: SuggestionResult, origin = filters.origin) => {
      setActiveTrailId(suggestion.trailId);
      setActiveTab('discover');
      setDraft({
        title: `Escapade — ${suggestion.name}`,
        origin,
        startTime: settings.dayStartTime || '09:00',
        suggestion,
        bonusStop: null,
        bonusDurationMin: 45,
        notes: '',
      });
    },
    [filters.origin, settings.dayStartTime],
  );

  const searchMutation = useMutation({
    mutationFn: (query: Partial<DiscoveryQuery> & Pick<DiscoveryQuery, 'origin'>) =>
      api.discover(query),
    onSuccess: (data) => {
      setResult(data);
      setActiveTrailId(data.suggestions[0]?.trailId ?? null);
    },
    onError: (error) => {
      toast.danger(`Découverte impossible : ${error.message}`);
    },
  });

  const surpriseMutation = useMutation({
    mutationFn: () =>
      api.discover(
        toDiscoveryQuery(filters, {
          intent: {
            scenic: 0.7,
            isolation: 0.6,
            heritage: 0.4,
            novelty: 1,
          },
          diversityLambda: 0.55,
          limit: 10,
        }),
      ),
    onSuccess: (data) => {
      setResult(data);
      if (data.suggestions.length === 0) {
        toast.info('Aucune boucle disponible pour ces critères.');
        return;
      }
      const candidates = data.suggestions.filter(
        (s) => s.trailId !== lastSurpriseId.current && feedbackMap[s.trailId] !== 'dismissed',
      );
      const pool = candidates.length > 0 ? candidates : data.suggestions;
      const pick = pool[Math.floor(Math.random() * Math.min(pool.length, 4))] ?? pool[0]!;
      lastSurpriseId.current = pick.trailId;
      openPrepare(pick);
      toast.success(`Idée surprise : ${pick.name}`);
    },
    onError: (error) => {
      toast.danger(`Surprenez-moi indisponible : ${error.message}`);
    },
  });

  /** V7 — phrase libre → filtres via le LLM → suggestions. */
  const intentMutation = useMutation({
    mutationFn: (message: string) =>
      api.discoverIntent({
        origin: filters.origin.location,
        originName: filters.origin.name,
        message,
        baseQuery: toDiscoveryQuery(filters),
      }),
    onSuccess: (data) => {
      setResult(data);
      setIntentSummary(data.summary);
      setActiveTrailId(data.suggestions[0]?.trailId ?? null);
      // Synchronise les filtres avec la query interprétée pour que l'UI reflète le résultat.
      setFilters((prev) => ({
        ...prev,
        maxDriveMin: data.query.maxDriveMin,
        minDistanceKm: data.query.minDistanceKm,
        maxDistanceKm: data.query.maxDistanceKm,
        maxElevationGainM: data.query.maxElevationGainM ?? null,
        maxPavedPercent:
          data.query.maxPavedRatio !== undefined ? Math.round(data.query.maxPavedRatio * 100) : null,
        withDog: data.query.withDog,
        loopsOnly: data.query.loopsOnly,
        intent: data.query.intent ?? prev.intent,
      }));
    },
    onError: (error) => {
      toast.danger(`Intention indisponible : ${error.message}`);
    },
  });

  /** V6 — enregistre l'escapade en pack hors-ligne (OPFS) + préchauffe les tuiles. */
  const offlineMutation = useMutation({
    mutationFn: async (current: EscapadeDraft) => {
      const gpx = suggestionToGpxXml(current.suggestion);
      await saveOfflinePack({
        escapadeId: current.id ?? `draft-${Date.now()}`,
        title: current.title.trim() || current.suggestion.name,
        savedAt: new Date().toISOString(),
        gpx,
        suggestion: current.suggestion,
        origin: current.origin,
      });
      await warmTileCache(current.suggestion.geometry.coordinates);
      return current;
    },
    onSuccess: (saved) => {
      toast.success(`« ${saved.title} » prête hors-ligne — retrouvez-la dans Go`);
    },
    onError: (error) => {
      toast.danger(`Préparation hors-ligne impossible : ${error.message}`);
    },
  });

  const feedbackMutation = useMutation({
    mutationFn: (params: { trailId: string; verdict: 'liked' | 'dismissed' }) =>
      api.addDiscoveryFeedback({
        trailId: params.trailId,
        origin: filters.origin.location,
        verdict: params.verdict,
      }),
    onSuccess: (saved) => {
      if (saved.verdict === 'liked' || saved.verdict === 'dismissed') {
        setFeedbackMap((prev) => ({ ...prev, [saved.trailId]: saved.verdict as 'liked' | 'dismissed' }));
      }
      toast.success(
        saved.verdict === 'liked'
          ? 'Boucle marquée comme appréciée'
          : 'Boucle écartée pour les prochaines découvertes',
      );
    },
    onError: (error) => {
      toast.danger(`Avis non enregistré : ${error.message}`);
    },
  });

  const saveEscapadeMutation = useMutation({
    mutationFn: async (current: EscapadeDraft) => {
      const payload = draftToPayload(current);
      return current.id ? api.updateEscapade(current.id, payload) : api.createEscapade(payload);
    },
    onSuccess: (saved) => {
      setDraft(escapadeToDraft(saved));
      void queryClient.invalidateQueries({ queryKey: ['escapades'] });
      toast.success(`Escapade « ${saved.title} » enregistrée`);
    },
    onError: (error) => {
      toast.danger(`Enregistrement impossible : ${error.message}`);
    },
  });

  const deleteEscapadeMutation = useMutation({
    mutationFn: api.deleteEscapade,
    onSuccess: (_, id) => {
      if (draft?.id === id) setDraft(null);
      void queryClient.invalidateQueries({ queryKey: ['escapades'] });
      toast.success('Escapade supprimée');
    },
    onError: (error) => {
      toast.danger(`Suppression impossible : ${error.message}`);
    },
  });

  // Lancement initial au montage pour afficher tout de suite des boucles réelles sur la carte.
  const initialTriggered = useRef(false);
  useEffect(() => {
    if (initialTriggered.current) return;
    initialTriggered.current = true;
    searchMutation.mutate(toDiscoveryQuery(DEFAULT_FILTERS));
  }, [searchMutation]);

  const mapSuggestions = useMemo(() => {
    const list = result?.suggestions ?? [];
    if (draft && !list.some((s) => s.trailId === draft.suggestion.trailId)) {
      return [draft.suggestion, ...list];
    }
    return list;
  }, [result, draft]);

  const mapOrigin = draft ? draft.origin : filters.origin;
  const mapActiveTrailId = draft ? draft.suggestion.trailId : activeTrailId;

  const ensureCurrentDraftSaved = async (): Promise<string> => {
    if (addDialogTarget?.savedId) return addDialogTarget.savedId;
    if (!draft) throw new Error('Aucune escapade en préparation');
    const saved = await saveEscapadeMutation.mutateAsync(draft);
    return saved.id;
  };

  return (
    <main className="mx-auto max-w-[1600px]">
      <div className="grid lg:grid-cols-[minmax(380px,500px)_1fr]">
        {/* Carte en haut sur mobile, collée à droite sur grand écran */}
        <div className="order-1 h-[38vh] min-h-[260px] border-b lg:order-2 lg:sticky lg:top-0 lg:h-[calc(100vh-3.5rem)] lg:border-b-0 lg:border-l">
          <DiscoverMap
            origin={mapOrigin.location}
            originName={mapOrigin.name}
            suggestions={mapSuggestions}
            activeTrailId={mapActiveTrailId}
            bonusStop={draft?.bonusStop ?? null}
            pickOriginMode={pickOriginMode}
            onSelectTrail={(trailId) => {
              setActiveTrailId(trailId);
              if (draft) {
                const picked = mapSuggestions.find((s) => s.trailId === trailId);
                if (picked) {
                  setDraft({
                    ...draft,
                    suggestion: picked,
                    title: `Escapade — ${picked.name}`,
                    bonusStop: null,
                  });
                }
              }
            }}
            onPickOrigin={(location) => {
              const label = `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}`;
              const nextFilters: DiscoverFilterState = {
                ...filters,
                origin: { name: label, location },
              };
              setFilters(nextFilters);
              setPickOriginMode(false);
              setDraft(null);
              searchMutation.mutate(toDiscoveryQuery(nextFilters));
            }}
          />
        </div>

        {/* Panneau gauche : Découvrir / Préparer / Mes escapades */}
        <div className="order-2 p-4 sm:p-5 lg:order-1">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Découvrir & Préparer</h1>
              <p className="text-xs text-muted">
                Boucles autour de vous, étape bonus &lt; 15 min et passerelle vers vos voyages.
              </p>
            </div>
          </div>

          <Tabs
            selectedKey={activeTab}
            onSelectionChange={(next) => setActiveTab(next === 'saved' ? 'saved' : 'discover')}
          >
            <Tabs.ListContainer className="mb-2">
              <Tabs.List aria-label="Découverte et escapades" className="grid w-full grid-cols-2">
                <Tabs.Tab id="discover" className="gap-1.5">
                  <Compass className="size-4" aria-hidden />
                  Découvrir
                  <Tabs.Indicator />
                </Tabs.Tab>
                <Tabs.Tab id="saved" className="gap-1.5">
                  <Bookmark className="size-4" aria-hidden />
                  Mes escapades
                  {Boolean(escapades.data?.length) && (
                    <Chip variant="secondary" className="ml-1 px-1.5 py-0 text-[11px]">
                      {escapades.data?.length}
                    </Chip>
                  )}
                  <Tabs.Indicator />
                </Tabs.Tab>
              </Tabs.List>
            </Tabs.ListContainer>

            <Tabs.Panel id="discover" className="grid gap-3">
              {draft ? (
                <EscapadePreparePanel
                  draft={draft}
                  variants={result?.suggestions ?? []}
                  isSaving={saveEscapadeMutation.isPending}
                  isPreparingOffline={offlineMutation.isPending}
                  onChange={setDraft}
                  onPrepareOffline={() => offlineMutation.mutate(draft)}
                  onSelectVariant={(variant) => {
                    setActiveTrailId(variant.trailId);
                    setDraft({
                      ...draft,
                      suggestion: variant,
                      title: `Escapade — ${variant.name}`,
                      bonusStop: null,
                    });
                  }}
                  onBack={() => setDraft(null)}
                  onSave={() => saveEscapadeMutation.mutate(draft)}
                  onOpenAddToTrip={() =>
                    setAddDialogTarget({
                      title: draft.title,
                      hasBonusStop: Boolean(draft.bonusStop),
                    })
                  }
                />
              ) : (
                <>
                  {/* V7 — saisie d'intention en langage naturel */}
                  <div className="grid gap-1.5 rounded-lg border border-accent/30 bg-accent/5 p-3">
                    <label
                      htmlFor="discover-intent"
                      className="flex items-center gap-1.5 text-xs font-medium"
                    >
                      <Sparkles className="size-3.5 text-accent" aria-hidden />
                      Décrivez votre sortie idéale
                    </label>
                    <div className="flex gap-2">
                      <Input
                        id="discover-intent"
                        className="flex-1"
                        placeholder="ex. 3 h au calme avec le chien, peu de bitume, joli point de vue…"
                        value={intentText}
                        onChange={(event) => setIntentText(event.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && intentText.trim()) {
                            intentMutation.mutate(intentText.trim());
                          }
                        }}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        isDisabled={!intentText.trim() || intentMutation.isPending}
                        onPress={() => intentMutation.mutate(intentText.trim())}
                      >
                        {intentMutation.isPending ? 'Réflexion…' : 'Suggérer'}
                      </Button>
                    </div>
                    {intentSummary && (
                      <p className="text-xs text-muted">
                        <strong className="text-foreground">Interprété :</strong> {intentSummary}
                      </p>
                    )}
                  </div>

                  {/* Barre compacte de résumé et accès rapide aux filtres */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-surface p-2.5">
                    <div className="flex flex-wrap items-center gap-1.5" aria-label="Critères actifs">
                      <Chip variant="secondary" className="text-xs">
                        {filters.origin.name}
                      </Chip>
                      <Chip variant="tertiary" className="text-xs tabular-nums">
                        ≤ {filters.maxDriveMin} min
                      </Chip>
                      <Chip variant="tertiary" className="text-xs tabular-nums">
                        {filters.minDistanceKm}–{filters.maxDistanceKm} km
                      </Chip>
                      {filters.loopsOnly && (
                        <Chip variant="tertiary" className="text-xs">
                          Boucles
                        </Chip>
                      )}
                      {filters.withDog && (
                        <Chip variant="secondary" className="text-xs">
                          Avec chien
                        </Chip>
                      )}
                      {filters.maxElevationGainM !== null && (
                        <Chip variant="tertiary" className="text-xs tabular-nums">
                          D+ ≤ {filters.maxElevationGainM} m
                        </Chip>
                      )}
                      {filters.maxPavedPercent !== null && (
                        <Chip variant="tertiary" className="text-xs tabular-nums">
                          Bitume ≤ {filters.maxPavedPercent} %
                        </Chip>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant={filtersOpen ? 'secondary' : 'outline'}
                        aria-expanded={filtersOpen}
                        aria-controls="discover-filters-panel"
                        onPress={() => setFiltersOpen((open) => !open)}
                      >
                        <SlidersHorizontal className="size-3.5" aria-hidden />
                        Filtres
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        isDisabled={
                          searchMutation.isPending ||
                          surpriseMutation.isPending ||
                          intentMutation.isPending
                        }
                        onPress={() => surpriseMutation.mutate()}
                      >
                        <Sparkles className="size-3.5" aria-hidden />
                        Surprenez-moi
                      </Button>
                    </div>
                  </div>

                  {filtersOpen && (
                    <div id="discover-filters-panel">
                      <DiscoverFilters
                        value={filters}
                        pickOriginMode={pickOriginMode}
                        isSearching={
                          searchMutation.isPending ||
                          surpriseMutation.isPending ||
                          intentMutation.isPending
                        }
                        onChange={setFilters}
                        onTogglePickOrigin={() => setPickOriginMode((v) => !v)}
                        onSearch={() => searchMutation.mutate(toDiscoveryQuery(filters))}
                        onSurprise={() => surpriseMutation.mutate()}
                      />
                    </div>
                  )}

                  {(searchMutation.isPending || intentMutation.isPending) && (
                    <div className="grid gap-3">
                      <Skeleton className="h-40 w-full" />
                      <Skeleton className="h-40 w-full" />
                    </div>
                  )}

                  {(searchMutation.isError || intentMutation.isError) && (
                    <div
                      role="alert"
                      className="rounded-lg border border-danger/40 bg-danger/10 p-4 text-sm text-danger"
                    >
                      {searchMutation.error?.message ?? intentMutation.error?.message}
                    </div>
                  )}

                  {result && !searchMutation.isPending && !intentMutation.isPending && (
                    <div className="grid gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                        <span>
                          <strong className="text-foreground">{result.suggestions.length}</strong>{' '}
                          suggestion{result.suggestions.length > 1 ? 's' : ''} diversifiée
                          {result.suggestions.length > 1 ? 's' : ''} ({result.totalMatching}{' '}
                          compatible{result.totalMatching > 1 ? 's' : ''})
                        </span>
                        <span>
                          Portée :{' '}
                          {result.isochroneSource === 'ign'
                            ? 'isochrone IGN'
                            : 'rayon estimé'}
                        </span>
                      </div>

                      {result.suggestions.length === 0 ? (
                        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted">
                          Aucune boucle ne correspond à ces critères. Essayez d’élargir la durée de
                          route ou la fourchette de distance.
                        </div>
                      ) : (
                        result.suggestions.map((suggestion) => (
                          <SuggestionCard
                            key={suggestion.trailId}
                            suggestion={suggestion}
                            active={suggestion.trailId === activeTrailId}
                            feedbackVerdict={feedbackMap[suggestion.trailId]}
                            onSelect={() => setActiveTrailId(suggestion.trailId)}
                            onPrepare={() => openPrepare(suggestion)}
                            onFeedback={(verdict) =>
                              feedbackMutation.mutate({ trailId: suggestion.trailId, verdict })
                            }
                            onDownloadGpx={async () => {
                              try {
                                await api.downloadSuggestionGpx(suggestion);
                                toast.success(`GPX « ${suggestion.name} » téléchargé`);
                              } catch (error) {
                                toast.danger(`Téléchargement impossible : ${(error as Error).message}`);
                              }
                            }}
                          />
                        ))
                      )}
                    </div>
                  )}
                </>
              )}
            </Tabs.Panel>

            <Tabs.Panel id="saved" className="grid gap-3">
              {escapades.isPending && <Skeleton className="h-32 w-full" />}

              {escapades.data?.length === 0 && (
                <div className="rounded-lg border border-dashed p-8 text-center text-sm">
                  <p className="font-medium">Aucune escapade enregistrée</p>
                  <p className="mt-1 text-muted">
                    Ouvrez une suggestion dans « Découvrir », assemblez votre chronologie et
                    enregistrez-la ici.
                  </p>
                </div>
              )}

              {escapades.data?.map((item) => (
                <Card key={item.id}>
                  <Card.Header className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <Card.Title className="text-base">{item.title}</Card.Title>
                      <Chip variant="tertiary" className="shrink-0 tabular-nums">
                        Départ {item.startTime}
                      </Chip>
                    </div>
                    <p className="text-xs text-muted">
                      Depuis {item.origin.name} · {item.suggestion.name}
                    </p>
                  </Card.Header>
                  <Card.Content className="grid gap-3 pt-0 text-xs">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
                      <span className="inline-flex items-center gap-1 font-medium text-foreground">
                        <Route className="size-3.5" aria-hidden />
                        {formatMeters(item.suggestion.distanceMeters)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Car className="size-3.5" aria-hidden />
                        {formatDuration(item.totalDriveMin)} de route
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3.5" aria-hidden />
                        {formatDuration(item.totalDurationMin)} porte-à-porte
                      </span>
                    </div>

                    {item.bonusStop && (
                      <div className="inline-flex items-center gap-1.5 rounded bg-amber-500/10 px-2 py-1 text-amber-800 dark:text-amber-300">
                        <Landmark className="size-3.5 shrink-0" aria-hidden />
                        <span>
                          Étape bonus : <strong>{item.bonusStop.name}</strong> (+
                          {item.bonusStop.detourMin} min)
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 border-t pt-2.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          setDraft(escapadeToDraft(item));
                          setActiveTrailId(item.suggestion.trailId);
                          setActiveTab('discover');
                        }}
                      >
                        Ouvrir
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onPress={() =>
                          setAddDialogTarget({
                            title: item.title,
                            hasBonusStop: Boolean(item.bonusStop),
                            savedId: item.id,
                          })
                        }
                      >
                        <CalendarPlus className="size-3.5" aria-hidden />
                        Ajouter à un voyage
                      </Button>
                      <Button
                        type="button"
                        isIconOnly
                        className="ml-auto size-8 text-muted hover:text-danger"
                        variant="ghost"
                        aria-label={`Supprimer ${item.title}`}
                        onPress={() => setDeletingEscapade(item)}
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </Button>
                    </div>
                  </Card.Content>
                </Card>
              ))}
            </Tabs.Panel>
          </Tabs>
        </div>
      </div>

      <AddEscapadeToTripDialog
        open={Boolean(addDialogTarget)}
        escapadeTitle={addDialogTarget?.title ?? ''}
        hasBonusStop={addDialogTarget?.hasBonusStop ?? false}
        ensureSaved={ensureCurrentDraftSaved}
        onClose={() => setAddDialogTarget(null)}
      />

      <ConfirmationDialog
        isOpen={Boolean(deletingEscapade)}
        onOpenChange={(open) => {
          if (!open) setDeletingEscapade(null);
        }}
        title={deletingEscapade ? `Supprimer « ${deletingEscapade.title} » ?` : ''}
        description="Cette escapade enregistrée sera supprimée définitivement."
        confirmLabel="Supprimer"
        onConfirm={() => {
          if (deletingEscapade) {
            deleteEscapadeMutation.mutate(deletingEscapade.id);
            setDeletingEscapade(null);
          }
        }}
      />
    </main>
  );
}
