import { Button, Card, Chip, Skeleton, Tooltip, toast } from '@heroui/react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Footprints,
  Locate,
  LocateFixed,
  LocateOff,
  MapPin,
  Mountain,
  Timer,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { OfflineMap } from '@/components/OfflineMap';
import { ProfileChart } from '@/components/ProfileChart';
import { StatBadge } from '@/components/StatBadge';
import { api } from '@/lib/api';
import { parseGpxTrackPoints } from '@/lib/gpx-client';
import {
  deleteOfflinePack,
  listOfflinePacks,
  readOfflinePack,
  type OfflinePack,
} from '@/lib/offline-pack';
import { formatDuration, formatElevationGain, formatKm, formatMeters } from '../../shared/format';
import { buildGoProfile, pointsFromCoordinates, trailProgress } from '../../shared/go-progress';
import type { LatLng, SuggestionResult } from '../../shared/schema';

type GpsStatus = 'locating' | 'active' | 'denied' | 'unavailable';

function GpsStatusIcon({ status }: { status: GpsStatus }) {
  if (status === 'active') return <LocateFixed className="size-3.5 text-accent" aria-hidden />;
  if (status === 'locating') return <Locate className="size-3.5" aria-hidden />;
  return <LocateOff className="size-3.5 text-danger" aria-hidden />;
}

function gpsLabel(status: GpsStatus): string {
  switch (status) {
    case 'active':
      return 'GPS actif';
    case 'locating':
      return 'Recherche de la position GPS…';
    case 'denied':
      return 'Accès GPS refusé';
    case 'unavailable':
      return 'Position GPS indisponible';
  }
}

/**
 * V6 — Espace « Go » : carte PMTiles hors-ligne plein écran sur mobile + bottom sheet à 2 crans,
 * trace de l'escapade, position GPS en direct, progression et profil altimétrique synchronisé.
 * Fonctionne sans réseau grâce au service worker + OPFS.
 */
export function GoPage() {
  const { escapadeId } = useParams();
  const navigate = useNavigate();
  const [packs, setPacks] = useState<OfflinePack[]>([]);
  const [packsLoading, setPacksLoading] = useState(true);
  const [selectedPackId, setSelectedPackId] = useState<string | null>(escapadeId ?? null);
  const [deletingPack, setDeletingPack] = useState<OfflinePack | null>(null);
  const [position, setPosition] = useState<LatLng | null>(null);
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>(() =>
    'geolocation' in navigator ? 'locating' : 'unavailable',
  );
  const [gpsRetry, setGpsRetry] = useState(0);
  const [follow, setFollow] = useState(true);
  const [online, setOnline] = useState(navigator.onLine);
  const [sheetExpanded, setSheetExpanded] = useState(true);
  const [hoverState, setHoverState] = useState<{ packId: string; index: number } | null>(null);

  const basemap = useQuery({
    queryKey: ['basemap'],
    queryFn: () => api.basemap(),
  });

  // Liste les packs OPFS au montage.
  useEffect(() => {
    let cancelled = false;
    listOfflinePacks()
      .then(async (list) => {
        const full: OfflinePack[] = [];
        for (const item of list) {
          const pack = await readOfflinePack(item.escapadeId);
          if (pack) full.push(pack);
        }
        if (cancelled) return;
        setPacks(full);
        const resolvedId = escapadeId ?? full[0]?.escapadeId ?? null;
        setSelectedPackId((current) => current ?? full[0]?.escapadeId ?? null);
        const hasActive = resolvedId !== null && full.some((p) => p.escapadeId === resolvedId);
        setSheetExpanded(!hasActive);
      })
      .finally(() => {
        if (!cancelled) setPacksLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [escapadeId]);

  // Surveille la connectivité.
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  // GPS en direct.
  useEffect(() => {
    if (!('geolocation' in navigator)) return;
    const watch = navigator.geolocation.watchPosition(
      (pos) => {
        setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGpsStatus('active');
      },
      (err) => {
        setGpsStatus(err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable');
      },
      { enableHighAccuracy: true, maximumAge: 5000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [gpsRetry]);

  const activePackId = escapadeId ?? selectedPackId;
  const activePack = packs.find((p) => p.escapadeId === activePackId) ?? null;
  const trail: SuggestionResult | null = activePack?.suggestion ?? null;

  const profilePoints = useMemo(() => {
    if (!activePack) return [];
    const gpxPoints = parseGpxTrackPoints(activePack.gpx);
    const trackPoints =
      gpxPoints.length > 0
        ? gpxPoints
        : pointsFromCoordinates(activePack.suggestion.geometry.coordinates);
    return buildGoProfile(activePack.suggestion.trailId, trackPoints);
  }, [activePack]);

  const hasAltitudes = useMemo(
    () => profilePoints.some((point) => point.altM !== null),
    [profilePoints],
  );

  const progress = useMemo(
    () => (position && profilePoints.length > 0 ? trailProgress(profilePoints, position) : null),
    [position, profilePoints],
  );

  const hoverIndex =
    hoverState && activePack && hoverState.packId === activePack.escapadeId
      ? hoverState.index
      : null;

  const chartCursorIndex = hoverIndex ?? progress?.nearestIndex ?? null;

  const mapCursor = useMemo<LatLng | null>(() => {
    if (hoverIndex === null) return null;
    const point = profilePoints[hoverIndex];
    return point ? { lat: point.lat, lng: point.lng } : null;
  }, [hoverIndex, profilePoints]);

  const exportGpx = async () => {
    if (!activePack) return;
    const blob = new Blob([activePack.gpx], { type: 'application/gpx+xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activePack.title.replace(/[^\p{L}\p{N}]+/gu, '-')}.gpx`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success('GPX exporté');
  };

  const confirmDeletePack = () => {
    if (!deletingPack) return;
    const target = deletingPack;
    setDeletingPack(null);
    void deleteOfflinePack(target.escapadeId)
      .then(() => {
        const remaining = packs.filter((p) => p.escapadeId !== target.escapadeId);
        setPacks(remaining);
        if (activePackId === target.escapadeId) {
          const nextId = remaining[0]?.escapadeId ?? null;
          setSelectedPackId(nextId);
          navigate(nextId ? `/go/${nextId}` : '/go', { replace: true });
        }
        if (remaining.length === 0) {
          setSheetExpanded(true);
        }
        toast.success('Pack hors-ligne supprimé');
      })
      .catch((error: unknown) => {
        toast.danger(
          `Suppression impossible : ${error instanceof Error ? error.message : 'erreur'}`,
        );
      });
  };

  return (
    <main className="relative h-[calc(100dvh-3.5rem)] overflow-hidden lg:mx-auto lg:grid lg:h-[calc(100dvh-3.5rem)] lg:max-w-[1600px] lg:grid-cols-[minmax(340px,440px)_1fr]">
      <div className="h-full w-full lg:order-2 lg:h-[calc(100dvh-3.5rem)] lg:border-l">
        <OfflineMap
          basemap={basemap.data ?? null}
          origin={activePack?.origin.location ?? null}
          originName={activePack?.origin.name}
          trail={trail}
          position={position}
          followPosition={follow}
          onToggleFollow={() => setFollow((v) => !v)}
          cursor={mapCursor}
          onRecenter={() => setFollow(false)}
        />
      </div>

      <section
        aria-label="Panneau terrain"
        className="pb-safe absolute inset-x-0 bottom-0 z-20 flex flex-col rounded-t-2xl border-t bg-background/95 shadow-2xl backdrop-blur lg:static lg:order-1 lg:block lg:h-[calc(100dvh-3.5rem)] lg:overflow-y-auto lg:rounded-none lg:border-t-0 lg:bg-background lg:pb-0 lg:shadow-none lg:backdrop-blur-none"
      >
        {/* Poignée & résumé compact sur mobile (< lg) */}
        <div className="px-4 pt-2 pb-2 lg:hidden">
          <button
            type="button"
            onClick={() => setSheetExpanded((v) => !v)}
            aria-expanded={sheetExpanded}
            aria-label={sheetExpanded ? 'Replier le panneau' : 'Déplier le panneau'}
            className="flex min-h-11 w-full flex-col justify-center gap-1.5 text-left"
          >
            <span className="mx-auto block h-1 w-10 rounded-full bg-border" aria-hidden />
            <span className="flex w-full items-center justify-between gap-2">
              <span className="truncate text-sm font-semibold">
                {sheetExpanded ? 'Détails du mode terrain' : (activePack?.title ?? 'Mode terrain')}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
                {!sheetExpanded && <GpsStatusIcon status={gpsStatus} />}
                {sheetExpanded ? (
                  <ChevronDown className="size-4" aria-hidden />
                ) : (
                  <ChevronUp className="size-4" aria-hidden />
                )}
              </span>
            </span>
          </button>

          {!sheetExpanded && (
            <div className="mt-1 space-y-2 pb-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip size="sm" variant={online ? 'secondary' : 'tertiary'}>
                  {!online && <WifiOff className="size-3" aria-hidden />}
                  {online ? 'En ligne' : 'Hors-ligne'}
                </Chip>
                {activePack && (
                  <>
                    <StatBadge icon={Footprints} tone="distance">
                      {formatMeters(activePack.suggestion.distanceMeters)}
                    </StatBadge>
                    <StatBadge icon={Mountain} tone="ascent">
                      {activePack.suggestion.elevationGainMeters !== null
                        ? formatElevationGain(activePack.suggestion.elevationGainMeters)
                        : 'D+ inconnu'}
                    </StatBadge>
                    <StatBadge icon={Timer} tone="duration">
                      {formatDuration(activePack.suggestion.estimatedDurationMin)}
                    </StatBadge>
                  </>
                )}
              </div>
              {progress && (
                <div className="flex items-center gap-2">
                  <div
                    role="progressbar"
                    aria-label="Progression sur la trace"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progress.progressPct)}
                    className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-secondary"
                  >
                    <div
                      className="h-full rounded-full bg-accent transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, progress.progressPct))}%` }}
                    />
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-muted tabular-nums">
                    {Math.round(progress.progressPct)} %
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Contenu complet : panneau déplié sur mobile (< lg), toujours visible sur desktop (lg:) */}
        <div
          className={`${sheetExpanded ? 'block max-h-[75dvh] overflow-y-auto' : 'hidden'} space-y-4 p-4 sm:p-6 lg:block lg:max-h-none lg:overflow-visible`}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Go — mode terrain</h1>
              <p className="text-xs text-muted">
                Carte hors-ligne (fond partagé geodata), trace et position GPS. Fonctionne sans réseau.
              </p>
            </div>
            <Chip variant={online ? 'secondary' : 'tertiary'}>
              {!online && <WifiOff className="size-3.5" aria-hidden />}
              {online ? 'En ligne' : 'Hors-ligne'}
            </Chip>
          </div>

          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-surface/60 px-3 py-1.5 text-xs text-muted"
          >
            <span className="inline-flex items-center gap-1.5">
              <GpsStatusIcon status={gpsStatus} />
              <span>{gpsLabel(gpsStatus)}</span>
            </span>
            {(gpsStatus === 'denied' || gpsStatus === 'unavailable') && 'geolocation' in navigator && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-xs"
                onPress={() => {
                  setGpsStatus('locating');
                  setGpsRetry((n) => n + 1);
                }}
              >
                Réessayer
              </Button>
            )}
          </div>

          {!basemap.isLoading && !basemap.data?.available && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
              Fond de carte partagé indisponible (vérifiez{' '}
              <code className="rounded bg-default px-1">ECO_BASEMAP_DIR</code> ou{' '}
              <code className="rounded bg-default px-1">~/geodata/basemap</code>
              {basemap.data?.reason ? ` — ${basemap.data.reason}` : ''}). La trace et la position GPS restent utilisables sur fond neutre.
            </div>
          )}

          {packsLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : packs.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted">
              Aucune escapade préparée hors-ligne. Depuis une escapade, cliquez sur{' '}
              <strong>« Préparer hors-ligne »</strong> pour la packager ici (OPFS).
            </div>
          ) : (
            <div className="grid gap-2">
              {packs.map((pack) => (
                <Card
                  key={pack.escapadeId}
                  className={`relative border p-3 transition-colors ${pack.escapadeId === activePackId ? 'border-accent ring-1 ring-accent/30' : 'hover:border-foreground/30'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      className="text-left text-sm font-semibold after:absolute after:inset-0"
                      onClick={() => {
                        setSelectedPackId(pack.escapadeId);
                        navigate(`/go/${pack.escapadeId}`, { replace: true });
                      }}
                    >
                      {pack.title}
                    </button>
                    <Tooltip>
                      <Button
                        type="button"
                        variant="ghost"
                        isIconOnly
                        size="sm"
                        className="relative z-10 -mt-1 -mr-1 size-7 shrink-0 text-muted hover:text-danger"
                        aria-label={`Supprimer le pack ${pack.title}`}
                        onPress={() => setDeletingPack(pack)}
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </Button>
                      <Tooltip.Content>Supprimer le pack</Tooltip.Content>
                    </Tooltip>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <StatBadge icon={Footprints} tone="distance">
                      {formatMeters(pack.suggestion.distanceMeters)}
                    </StatBadge>
                    <StatBadge icon={Mountain} tone="ascent">
                      {pack.suggestion.elevationGainMeters !== null
                        ? formatElevationGain(pack.suggestion.elevationGainMeters)
                        : 'D+ inconnu'}
                    </StatBadge>
                    <StatBadge icon={Timer} tone="duration">
                      {formatDuration(pack.suggestion.estimatedDurationMin)}
                    </StatBadge>
                  </div>
                </Card>
              ))}
            </div>
          )}

          {activePack && (
            <Card className="grid gap-3 border p-4">
              <p className="text-sm font-semibold">{activePack.title}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatBadge icon={Footprints} tone="distance">
                  {formatMeters(activePack.suggestion.distanceMeters)}
                </StatBadge>
                <StatBadge icon={Mountain} tone="ascent">
                  {activePack.suggestion.elevationGainMeters !== null
                    ? formatElevationGain(activePack.suggestion.elevationGainMeters)
                    : 'D+ inconnu'}
                </StatBadge>
                <StatBadge icon={Timer} tone="duration">
                  {formatDuration(activePack.suggestion.estimatedDurationMin)} de marche
                </StatBadge>
                <span className="inline-flex items-center gap-1 text-xs text-muted">
                  <MapPin className="size-3.5" aria-hidden />
                  {activePack.origin.name}
                </span>
              </div>

              {progress && (
                <div className="space-y-1.5 rounded-md border bg-surface/60 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-medium tabular-nums">
                      {formatKm(progress.coveredKm)} / {formatKm(progress.totalKm)}
                    </span>
                    <span className="font-mono text-muted tabular-nums">
                      {formatKm(progress.remainingKm)} restants ({Math.round(progress.progressPct)} %)
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Progression sur la trace"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progress.progressPct)}
                    className="h-2 w-full overflow-hidden rounded-full bg-surface-secondary"
                  >
                    <div
                      className="h-full rounded-full bg-accent transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, progress.progressPct))}%` }}
                    />
                  </div>
                  {progress.offTrackM > 80 && (
                    <Chip size="sm" className="bg-tone-warning/10 text-tone-warning">
                      À {Math.round(progress.offTrackM)} m de la trace
                    </Chip>
                  )}
                </div>
              )}

              {hasAltitudes && (
                <div className="h-32 w-full">
                  <ProfileChart
                    points={profilePoints}
                    cursorIndex={chartCursorIndex}
                    onCursorChange={(index) =>
                      setHoverState(
                        index !== null ? { packId: activePack.escapadeId, index } : null,
                      )
                    }
                  />
                </div>
              )}

              <div className="flex gap-2">
                <Button type="button" variant="primary" onPress={exportGpx}>
                  <Download className="size-4" aria-hidden />
                  Exporter le GPX
                </Button>
              </div>
              {position && (
                <p className="text-xs text-muted">
                  Position : {position.lat.toFixed(5)}, {position.lng.toFixed(5)}
                </p>
              )}
            </Card>
          )}
        </div>
      </section>

      <ConfirmationDialog
        isOpen={deletingPack !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingPack(null);
        }}
        title={`Supprimer le pack « ${deletingPack?.title ?? ''} » ?`}
        description="Le pack hors-ligne sera retiré de cet appareil. Vous pourrez le re-préparer depuis l'espace Découvrir."
        confirmLabel="Supprimer"
        onConfirm={confirmDeletePack}
      />
    </main>
  );
}
