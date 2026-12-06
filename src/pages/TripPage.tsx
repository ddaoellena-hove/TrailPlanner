import { Button, Dropdown, Input, Skeleton, Tooltip, toast } from '@heroui/react';
import { buttonVariants } from '@heroui/styles';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookOpenText,
  ChevronDown,
  Download,
  FileText,
  Footprints,
  Pencil,
  Redo2,
  Trash2,
  Undo2,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { AlertBadges, AlertsPanel } from '@/components/AlertsPanel';
import { AssistantPanel } from '@/components/AssistantPanel';
import { ChargeDialog, type ChargeTarget } from '@/components/ChargeDialog';
import { DayBoard } from '@/components/DayBoard';
import { DaySummary } from '@/components/DaySummary';
import { ExportDialog } from '@/components/ExportDialog';
import { GpxExportDialog } from '@/components/GpxExportDialog';
import { HikeSheet } from '@/components/HikeSheet';
import { ImportDialog } from '@/components/ImportDialog';
import { ItineraryPanel } from '@/components/ItineraryPanel';
import { LegRows } from '@/components/LegRows';
import { LibraryPanel } from '@/components/LibraryPanel';
import { LibraryPickerDialog } from '@/components/LibraryPickerDialog';
import { OutingsSection } from '@/components/OutingsSection';
import { PlaceDialog } from '@/components/PlaceDialog';
import { PlaceIcon } from '@/components/PlaceIcon';
import { PreparationPanel } from '@/components/PreparationPanel';
import { HikeBadges, StopDetails } from '@/components/StopDetails';
import { StopDialog, type StopValues } from '@/components/StopDialog';
import { TripFields } from '@/components/TripFields';
import { TripStatsCard } from '@/components/TripStatsCard';
import type { MapFocus } from '@/components/TripMap';
import { api } from '@/lib/api';
import {
  useItinerary,
  useLibrary,
  useLibraryLinks,
  useSettings,
  useWeather,
} from '@/lib/hooks';
import { PLACE_TYPE_LABELS } from '@/lib/labels';
import { type Alert, computeAlerts } from '../../shared/alerts';
import { batteryPlan } from '../../shared/battery';
import { type AssistantOp, applyOps } from '../../shared/assistant-ops';
import { formatClock } from '../../shared/format';
import { emptyHistory, record, redo, undo } from '../../shared/history';
import type {
  Day,
  FavoriteStation,
  Hike,
  LatLng,
  Place,
  Poi,
  Stop,
  Trip,
} from '../../shared/schema';
import { daySchedule } from '../../shared/schedule';
import { daySun, sunTimes } from '../../shared/sun';
import { dayTotals } from '../../shared/totals';
import {
  addHikes,
  addHikeStop,
  addPlace,
  addPlaceStop,
  addRecoveryStop,
  convertToOutAndBack,
  insertChargeStop,
  moveStop,
  planHike,
  planPlace,
  removeHike,
  removePlace,
  removeStop,
  replaceHikeTrack,
  setDogPolicies,
  setStopDuration,
  setStopStartTime,
  setStopPlaces,
  updateDay,
  updateHike,
  updatePlace,
} from '../../shared/trip';

type Editing = { kind: 'add'; day: Day } | { kind: 'edit'; stop: Stop };
type PlaceEditing = { place?: Place; location?: LatLng };

function TripWorkspace({ trip, slug }: { trip: Trip; slug: string }) {
  const queryClient = useQueryClient();
  const queryKey = ['trip', slug];
  const settings = useSettings();
  const itinerary = useItinerary(trip);
  const library = useLibrary();
  const libraryLinks = useLibraryLinks(trip);
  const weather = useWeather(trip);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [openHikeId, setOpenHikeId] = useState<string | null>(null);
  const [importing, setImporting] = useState<Hike[] | null>(null);
  const [pickingFromLibrary, setPickingFromLibrary] = useState(false);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [profileTitle, setProfileTitle] = useState<string | null>(null);
  const [dayFilter, setDayFilter] = useState<number | null>(null);
  const [placeEditing, setPlaceEditing] = useState<PlaceEditing | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportingGpx, setExportingGpx] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [chargingMinKw, setChargingMinKw] = useState(50);
  const [charging, setCharging] = useState<ChargeTarget | null>(null);
  const [poiRequested, setPoiRequested] = useState(false);
  const [history, setHistory] = useState(emptyHistory<Trip>);

  // Mise à jour optimiste pour qu'une étape déposée ne revienne pas à sa place en attendant le
  // serveur. Le scope sérialise les sauvegardes, pour qu'une ancienne n'écrase pas une récente.
  const saveTrip = useMutation({
    mutationFn: api.saveTrip,
    scope: { id: `trip-${slug}` },
    onMutate: (next: Trip) => {
      void queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<Trip>(queryKey);
      queryClient.setQueryData(queryKey, next);
      return { previous };
    },
    onError: (_error, _next, context) => {
      queryClient.setQueryData(queryKey, context?.previous);
    },
    onSuccess: async (saved) => {
      queryClient.setQueryData<Trip>(
        queryKey,
        (current) => current && { ...current, updatedAt: saved.updatedAt },
      );
      await queryClient.invalidateQueries({ queryKey: ['trips'] });
    },
  });

  const mutateTrip = saveTrip.mutate;

  /** Enregistre une modification annulable. */
  const commit = (next: Trip) => {
    setHistory((current) => record(current, trip));
    return saveTrip.mutateAsync(next);
  };

  const save = (next: Trip) => {
    commit(next).catch((error: Error) =>
      toast.danger(`Enregistrement impossible : ${error.message}`),
    );
  };

  const stepHistory = useCallback(
    (step: typeof undo) => {
      const result = step(history, trip);
      if (!result) return;
      setHistory(result.history);
      mutateTrip(result.value);
    },
    [history, trip, mutateTrip],
  );

  useEffect(() => {
    document.title = `${trip.name} · Itinera`;
    return () => {
      document.title = 'Itinera';
    };
  }, [trip.name]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key === 's') {
        event.preventDefault();
        // Quitter le champ en cours enregistre sa saisie avant la sauvegarde forcée.
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        mutateTrip(trip);
      } else if (key === 'z') {
        const target = event.target;
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
        event.preventDefault();
        stepHistory(event.shiftKey ? redo : undo);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [trip, stepHistory, mutateTrip]);

  const addStop = async (day: Day, values: StopValues) => {
    let next: Trip;
    if (values.withTrail) {
      if (!values.file) throw new Error('Fichier GPX manquant');
      next = addHikeStop(trip, day.index, await api.uploadGpx(slug, values.file, values));
    } else {
      if (!values.places.stay) throw new Error('Lieu de séjour manquant');
      const place: Place = { id: crypto.randomUUID(), type: 'lodging', ...values.places.stay };
      next = addPlaceStop(trip, day.index, place);
    }
    const stopId = next.days[day.index - 1]?.stops.at(-1)?.id ?? '';
    await commit(setStopPlaces(next, stopId, values.places));
  };

  const editStop = async (stop: Stop, values: StopValues) => {
    const next = setStopPlaces(trip, stop.id, values.places);
    await commit(
      stop.kind === 'hike'
        ? updateHike(next, stop.hikeId, {
            name: values.name,
            alltrailsUrl: values.alltrailsUrl || undefined,
          })
        : next,
    );
  };

  /** Un fichier invalide n'empêche pas les autres (SPEC US1). */
  const importFiles = async (files: File[]) => {
    const imported: Hike[] = [];
    for (const file of files) {
      try {
        imported.push(await api.uploadGpx(slug, file));
      } catch (error) {
        toast.danger(`${file.name} : ${error instanceof Error ? error.message : 'import impossible'}`);
      }
    }
    if (imported.length > 0) setImporting(imported);
  };

  const copyFromLibrary = async (ids: string[]) => {
    try {
      const copied = await Promise.all(ids.map((id) => api.copyLibraryHike(slug, id)));
      await commit(addHikes(trip, copied));
    } catch (error) {
      toast.danger(`Ajout impossible : ${error instanceof Error ? error.message : 'erreur'}`);
    }
  };

  const dropHike = (hikeId: string, dayIndex: number, position: number) => {
    const next = planHike(trip, dayIndex, hikeId);
    const stopId = next.days[dayIndex - 1]?.stops.at(-1)?.id ?? '';
    save(moveStop(next, stopId, dayIndex, position));
  };

  const dropPlace = (placeId: string, dayIndex: number, position: number) => {
    const next = planPlace(trip, dayIndex, placeId);
    const stopId = next.days[dayIndex - 1]?.stops.at(-1)?.id ?? '';
    save(moveStop(next, stopId, dayIndex, position));
  };

  const selectHike = (hike: Hike) => {
    setDayFilter(null);
    setProfileTitle(hike.name);
    setFocus((previous) => ({
      hikeIds: [hike.id],
      fit: true,
      request: (previous?.request ?? 0) + 1,
    }));
  };

  /** La carte se cadre seule sur le jour filtré ; le profil enchaîne ses randos. */
  const selectDay = (dayIndex: number | null) => {
    const day = trip.days.find(({ index }) => index === dayIndex);
    setDayFilter(day?.index ?? null);
    setProfileTitle(day ? `Profil du J${day.index}` : null);
    setFocus((previous) => ({
      hikeIds: day?.stops.flatMap((stop) => (stop.kind === 'hike' ? [stop.hikeId] : [])) ?? [],
      fit: false,
      request: (previous?.request ?? 0) + 1,
    }));
  };

  const focusAlert = (alert: Alert) => {
    if (alert.dayIndex) {
      document
        .getElementById(`day-${alert.dayIndex}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    const hike = alert.hikeId ? findHike(alert.hikeId) : undefined;
    if (hike) selectHike(hike);
    if (hike && (alert.code === 'A3' || alert.code === 'A4')) setOpenHikeId(hike.id);
    const place = findPlace(alert.placeId);
    if (place) setPlaceEditing({ place });
  };

  const savePlace = async (values: Omit<Place, 'id'>) => {
    const existing = placeEditing?.place;
    await commit(
      existing
        ? updatePlace(trip, existing.id, values)
        : addPlace(trip, { ...values, id: crypto.randomUUID() }),
    );
  };

  /** Revalide sur le voyage actuel : il a pu changer depuis la proposition. */
  const applyProposal = (ops: AssistantOp[]): string | null => {
    const result = applyOps(trip, ops);
    if (!result.ok) return result.error;
    save(result.trip);
    return null;
  };

  const addStation = (station: FavoriteStation) => setCharging({ station });

  const addPoi = (poi: Poi) => {
    if (trip.places.some(({ name }) => name === poi.name)) {
      toast.info(`${poi.name} est déjà dans le voyage`);
      return;
    }
    const type: Place['type'] =
      poi.kind === 'parking' ? 'parking' : poi.kind === 'water' ? 'poi' : 'lodging';
    save(addPlace(trip, { id: crypto.randomUUID(), type, name: poi.name, location: poi.location }));
    toast.success(`${poi.name} ajouté aux lieux`);
  };

  const legs = useMemo(() => itinerary.data?.legs ?? [], [itinerary.data]);
  const alerts = useMemo(() => computeAlerts(trip, legs, settings), [trip, legs, settings]);
  const battery = useMemo(() => batteryPlan(trip, legs), [trip, legs]);

  const findPlace = (id: string | undefined) => trip.places.find((place) => place.id === id);
  const findHike = (id: string) => trip.hikes.find((hike) => hike.id === id);
  const stopStay = (stop: Stop) =>
    findPlace(stop.kind === 'hike' ? stop.stayPlaceId : stop.placeId);
  const stopName = (stop: Stop) =>
    (stop.kind === 'hike' ? findHike(stop.hikeId)?.name : undefined) ?? stopStay(stop)?.name;
  const openHike = openHikeId ? findHike(openHikeId) : undefined;
  const openLibraryHike = library.data?.find(
    ({ id }) => openHike && id === libraryLinks.data?.[openHike.id],
  );

  const renderHikeTiming = (stop: Stop, hike: Hike) => {
    if (stop.kind !== 'hike') return null;
    const day = trip.days.find(({ stops }) => stops.includes(stop));
    if (!day) return null;
    const timing = daySchedule(trip, day, legs, settings.dayStartTime).stops.find(
      ({ stopId }) => stopId === stop.id,
    );
    if (!timing) return null;
    const afterSunset = timing.endMin > sunTimes(day.date, hike.start).sunsetMin;
    return (
      <label className="mt-1 flex items-center gap-2 text-sm text-muted tabular-nums">
        Départ
        <Input
          key={stop.startTime ?? formatClock(timing.startMin)}
          type="time"
          aria-label={`Heure de départ de ${hike.name}`}
          className="h-7 w-28"
          defaultValue={stop.startTime ?? formatClock(timing.startMin)}
          onBlur={(event) => {
            const value = event.target.value || undefined;
            const unchanged = value === (stop.startTime ?? formatClock(timing.startMin));
            if (!unchanged) save(setStopStartTime(trip, stop.id, value));
          }}
        />
        <span className={afterSunset ? 'text-danger' : undefined}>
          fin ≈ {formatClock(timing.endMin)}
        </span>
      </label>
    );
  };

  const renderStop = (stop: Stop) => {
    const hike = stop.kind === 'hike' ? findHike(stop.hikeId) : undefined;
    const stay = stopStay(stop);
    const departure = findPlace(stop.departurePlaceId);
    const name = stopName(stop);
    return (
      <>
        {hike ? (
          <StopDetails
            icon={<Footprints aria-hidden />}
            name={hike.name}
            summary={<HikeBadges hike={hike} />}
            directionsTo={hike.start}
            alltrailsUrl={hike.alltrailsUrl}
            departure={departure}
            stay={stay}
            onOpen={() => setOpenHikeId(hike.id)}
            onShowOnMap={() => selectHike(hike)}
            extra={renderHikeTiming(stop, hike)}
          />
        ) : (
          stay && (
            <StopDetails
              icon={<PlaceIcon type={stay.type} />}
              name={stay.name}
              summary={PLACE_TYPE_LABELS[stay.type]}
              directionsTo={stay.location}
              departure={departure}
              stay={stay}
              onOpen={() => setPlaceEditing({ place: stay })}
              extra={
                stop.kind === 'place' && (
                  <label className="mt-1 flex items-center gap-2 text-sm text-muted">
                    Pause (min)
                    <Input
                      key={stop.durationMin}
                      type="number"
                      min={0}
                      step={5}
                      className="h-7 w-20"
                      defaultValue={stop.durationMin}
                      onBlur={(event) => {
                        const value = event.target.value;
                        const durationMin = value === '' ? undefined : Number(value);
                        if (durationMin !== stop.durationMin) {
                          save(setStopDuration(trip, stop.id, durationMin));
                        }
                      }}
                    />
                  </label>
                )
              }
            />
          )
        )}
        <div className="flex shrink-0">
          {trip.travelers.electricVehicle && (
            <Tooltip>
              <Button
                variant="ghost"
                isIconOnly
                aria-label={`Ajouter une recharge avant ${name}`}
                onPress={() => {
                  const day = trip.days.find((candidate) => candidate.stops.includes(stop));
                  const position = day?.stops.indexOf(stop) ?? 0;
                  setCharging({ slotKey: `${day?.index}:${position}` });
                }}
              >
                <Zap aria-hidden />
              </Button>
              <Tooltip.Content>Ajouter une recharge avant cette étape</Tooltip.Content>
            </Tooltip>
          )}
          <Tooltip>
            <Button
              variant="ghost"
              isIconOnly
              aria-label={`Modifier ${name}`}
              onPress={() =>
                stay && stop.kind === 'place' && stay.type !== 'lodging'
                  ? setPlaceEditing({ place: stay })
                  : setEditing({ kind: 'edit', stop })
              }
            >
              <Pencil aria-hidden />
            </Button>
            <Tooltip.Content>Modifier</Tooltip.Content>
          </Tooltip>
          <Tooltip>
            <Button
              variant="ghost"
              isIconOnly
              aria-label={`Retirer ${name}`}
              onPress={() => {
                void commit(removeStop(trip, stop.id))
                  .then(() => toast.info('Étape retirée — ⌘Z pour annuler'))
                  .catch((error: Error) =>
                    toast.danger(`Enregistrement impossible : ${error.message}`),
                  );
              }}
            >
              <Trash2 aria-hidden />
            </Button>
            <Tooltip.Content>Retirer</Tooltip.Content>
          </Tooltip>
        </div>
      </>
    );
  };

  const downloadRoadbook = async () => {
    setDownloadingPdf(true);
    try {
      await api.downloadTripRoadbook(slug);
      toast.success('Roadbook PDF téléchargé');
    } catch (error) {
      toast.danger(`Export PDF impossible : ${error instanceof Error ? error.message : 'erreur'}`);
    } finally {
      setDownloadingPdf(false);
    }
  };

  const status = saveTrip.isPending
    ? 'Enregistrement…'
    : saveTrip.isError
      ? 'Non enregistré'
      : 'Enregistré';

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="grid min-w-0 gap-4">
        <div className="flex items-center justify-between gap-2">
          <Link
            to="/"
            className={buttonVariants({ variant: 'ghost', size: 'sm', className: '-ml-3' })}
          >
            <ArrowLeft aria-hidden />
            Mes voyages
          </Link>
          <div className="flex flex-wrap items-center gap-1">
            <span role="status" className="mr-2 text-sm text-muted">
              {status}
            </span>
            <Dropdown>
              <Button variant="outline" size="sm">
                <Download aria-hidden />
                Exporter
                <ChevronDown aria-hidden />
              </Button>
              <Dropdown.Popover placement="bottom end">
                <Dropdown.Menu>
                  <Dropdown.Item
                    id="gpx"
                    textValue="Exporter GPX"
                    onAction={() => setExportingGpx(true)}
                  >
                    <Download aria-hidden />
                    Exporter GPX
                  </Dropdown.Item>
                  <Dropdown.Item
                    id="pdf"
                    textValue="Roadbook PDF"
                    isDisabled={downloadingPdf}
                    onAction={() => void downloadRoadbook()}
                  >
                    <FileText aria-hidden />
                    {downloadingPdf ? 'PDF…' : 'Roadbook PDF'}
                  </Dropdown.Item>
                  <Dropdown.Item
                    id="obsidian"
                    textValue="Exporter vers Obsidian"
                    onAction={() => setExporting(true)}
                  >
                    <BookOpenText aria-hidden />
                    Exporter vers Obsidian
                  </Dropdown.Item>
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
            <Tooltip>
              <Button
                variant="ghost"
                isIconOnly
                aria-label="Annuler la dernière modification"
                isDisabled={history.past.length === 0}
                onPress={() => stepHistory(undo)}
              >
                <Undo2 aria-hidden />
              </Button>
              <Tooltip.Content>Annuler (⌘Z)</Tooltip.Content>
            </Tooltip>
            <Tooltip>
              <Button
                variant="ghost"
                isIconOnly
                aria-label="Rétablir"
                isDisabled={history.future.length === 0}
                onPress={() => stepHistory(redo)}
              >
                <Redo2 aria-hidden />
              </Button>
              <Tooltip.Content>Rétablir (⇧⌘Z)</Tooltip.Content>
            </Tooltip>
          </div>
        </div>

        <TripFields trip={trip} onSave={save} />

        <TripStatsCard trip={trip} legs={legs} />

        <AlertsPanel
          alerts={alerts}
          onFocus={focusAlert}
          onConvert={(hikeId) => save(convertToOutAndBack(trip, hikeId, settings.pace))}
          onAddRecovery={(stopId) => save(addRecoveryStop(trip, stopId))}
          onSetDogPolicy={(ids, policy) => save(setDogPolicies(trip, ids, policy))}
        />

        <DayBoard
          trip={trip}
          stopLabel={stopName}
          renderStop={renderStop}
          renderSummary={(day) => (
            <DaySummary
              trip={trip}
              day={day}
              totals={dayTotals(trip, day, legs, settings.dayStartTime)}
              sun={daySun(trip, day)}
              weather={weather.data?.[day.index]}
              thresholds={settings.thresholds}
              onChange={(changes) => save(updateDay(trip, day.index, changes))}
            />
          )}
          renderBadges={(day) => (
            <AlertBadges alerts={alerts.filter(({ dayIndex }) => dayIndex === day.index)} />
          )}
          renderLegs={(stop, phase) => (
            <LegRows
              legs={legs.filter((leg) => leg.stopId === stop.id && leg.phase === phase)}
              battery={battery}
            />
          )}
          renderDayAction={(day) => (
            <>
              {(day.stops.length > 0 || day.backupHikeIds.length > 0) && (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Télécharger le GPX du jour ${day.index}`}
                  onPress={() =>
                    void api.downloadTripGpx(slug, { dayIndex: day.index }).catch((error: Error) =>
                      toast.danger(`Export GPX impossible : ${error.message}`),
                    )
                  }
                >
                  <Download aria-hidden />
                  GPX
                </Button>
              )}
              {trip.travelers.electricVehicle && (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Ajouter une recharge au jour ${day.index}`}
                  onPress={() => setCharging({ slotKey: `${day.index}:end` })}
                >
                  <Zap aria-hidden />
                  Recharge
                </Button>
              )}
            </>
          )}
          renderDayEnd={(day) => {
            const dayEnd = legs.filter(
              (leg) => leg.dayIndex === day.index && leg.phase === 'end',
            );
            return dayEnd.length > 0 ? (
              <ul>
                <LegRows legs={dayEnd} battery={battery} />
              </ul>
            ) : null;
          }}
          library={
            <LibraryPanel
              trip={trip}
              onImport={(files) => void importFiles(files)}
              onPickFromLibrary={() => setPickingFromLibrary(true)}
              onOpenHike={(hike) => setOpenHikeId(hike.id)}
              onPlanHike={(hikeId, dayIndex) => save(planHike(trip, dayIndex, hikeId))}
              onPlanPlace={(placeId, dayIndex) => save(planPlace(trip, dayIndex, placeId))}
              onOpenPlace={(place) => setPlaceEditing({ place })}
              onAddPlace={() => setPlaceEditing({})}
              onDeletePlace={(placeId) => save(removePlace(trip, placeId))}
              chargingMinKw={chargingMinKw}
              onChargingMinKwChange={setChargingMinKw}
              onAddStation={addStation}
              poiRequested={poiRequested}
              onRequestPoi={() => setPoiRequested(true)}
              onAddPoi={addPoi}
            />
          }
          onMove={save}
          onDropHike={dropHike}
          onDropPlace={dropPlace}
          onSelectDay={(day) => selectDay(day.index)}
          onAddStop={(day) => setEditing({ kind: 'add', day })}
        />

        <PreparationPanel trip={trip} onSave={save} />

        <AssistantPanel trip={trip} onApply={applyProposal} />
      </div>

      <ItineraryPanel
        trip={trip}
        focus={focus}
        profileTitle={profileTitle}
        dayFilter={dayFilter}
        onDayFilterChange={selectDay}
        onAddPlaceAt={(location) => setPlaceEditing({ location })}
        onOpenPlace={(placeId) => {
          const place = findPlace(placeId);
          if (place) setPlaceEditing({ place });
        }}
        chargingMinKw={chargingMinKw}
        onAddStation={addStation}
        poiRequested={poiRequested}
        onAddPoi={addPoi}
      />

      {editing?.kind === 'add' && (
        <StopDialog
          title={`Nouvelle étape · J${editing.day.index}`}
          onClose={() => setEditing(null)}
          onSubmit={(values) => addStop(editing.day, values)}
        />
      )}
      {editing?.kind === 'edit' && (
        <StopDialog
          hike={editing.stop.kind === 'hike' ? findHike(editing.stop.hikeId) : undefined}
          isStay={editing.stop.kind === 'place'}
          departure={findPlace(editing.stop.departurePlaceId)}
          stay={stopStay(editing.stop)}
          title="Modifier l'étape"
          onClose={() => setEditing(null)}
          onSubmit={(values) => editStop(editing.stop, values)}
        />
      )}
      {charging && (
        <ChargeDialog
          trip={trip}
          target={charging}
          minKw={chargingMinKw}
          onClose={() => setCharging(null)}
          onConfirm={(place, slot, durationMin) => {
            setCharging(null);
            save(
              slot
                ? insertChargeStop(trip, place, slot.dayIndex, slot.position, durationMin)
                : trip.places.some(({ id }) => id === place.id)
                  ? trip
                  : addPlace(trip, place),
            );
          }}
        />
      )}
      {exporting && <ExportDialog trip={trip} onClose={() => setExporting(false)} />}
      {exportingGpx && <GpxExportDialog trip={trip} onClose={() => setExportingGpx(false)} />}
      {placeEditing && (
        <PlaceDialog
          place={placeEditing.place}
          initialLocation={placeEditing.location}
          electricVehicle={Boolean(trip.travelers.electricVehicle)}
          onClose={() => setPlaceEditing(null)}
          onSubmit={savePlace}
          onDelete={(placeId) => {
            setPlaceEditing(null);
            save(removePlace(trip, placeId));
          }}
        />
      )}
      {importing && (
        <ImportDialog
          hikes={importing}
          onClose={() => setImporting(null)}
          onConfirm={(hikes) => {
            setImporting(null);
            save(addHikes(trip, hikes));
          }}
        />
      )}
      {pickingFromLibrary && (
        <LibraryPickerDialog
          trip={trip}
          onClose={() => setPickingFromLibrary(false)}
          onConfirm={copyFromLibrary}
        />
      )}
      {openHike && (
        <HikeSheet
          key={openHike.gpxFile}
          hike={openHike}
          tripSlug={slug}
          onClose={() => setOpenHikeId(null)}
          onSave={(changes) => commit(updateHike(trip, openHike.id, changes))}
          onReplaceGpx={async (file) => {
            const track = await api.uploadGpx(slug, file);
            await commit(replaceHikeTrack(trip, openHike.id, track));
          }}
          onDelete={() => {
            setOpenHikeId(null);
            save(removeHike(trip, openHike.id));
          }}
          outings={
            openLibraryHike && (
              <OutingsSection
                hike={openLibraryHike}
                defaultDate={
                  trip.days.find(({ stops }) =>
                    stops.some((stop) => stop.kind === 'hike' && stop.hikeId === openHike.id),
                  )?.date ?? trip.startDate
                }
                tripSlug={slug}
              />
            )
          }
        />
      )}
    </div>
  );
}

export function TripPage() {
  const { slug = '' } = useParams();
  const trip = useQuery({ queryKey: ['trip', slug], queryFn: () => api.getTrip(slug) });

  return (
    <main className="mx-auto max-w-[1600px] px-6 py-4">
      {trip.isPending && <Skeleton className="h-24" />}
      {trip.isError && (
        <p role="alert" className="text-sm text-danger">
          {trip.error.message}
        </p>
      )}
      {trip.data && <TripWorkspace trip={trip.data} slug={slug} />}
    </main>
  );
}
