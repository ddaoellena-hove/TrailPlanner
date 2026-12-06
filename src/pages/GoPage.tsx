import { Button, Card, Chip, Skeleton, Tooltip, toast } from '@heroui/react';
import { useQuery } from '@tanstack/react-query';
import {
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
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { OfflineMap } from '@/components/OfflineMap';
import { StatBadge } from '@/components/StatBadge';
import { api } from '@/lib/api';
import {
  deleteOfflinePack,
  listOfflinePacks,
  readOfflinePack,
  type OfflinePack,
} from '@/lib/offline-pack';
import { formatDuration, formatElevationGain, formatMeters } from '../../shared/format';
import type { LatLng, SuggestionResult } from '../../shared/schema';

type GpsStatus = 'locating' | 'active' | 'denied' | 'unavailable';

/**
 * V6 — Espace « Go » : carte PMTiles hors-ligne, trace de l'escapade, position GPS
 * en direct, profil. Fonctionne sans réseau grâce au service worker + OPFS.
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
        setSelectedPackId((current) => current ?? full[0]?.escapadeId ?? null);
      })
      .finally(() => {
        if (!cancelled) setPacksLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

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
        toast.success('Pack hors-ligne supprimé');
      })
      .catch((error: unknown) => {
        toast.danger(
          `Suppression impossible : ${error instanceof Error ? error.message : 'erreur'}`,
        );
      });
  };

  return (
    <main className="mx-auto max-w-[1600px]">
      <div className="grid lg:grid-cols-[minmax(320px,420px)_1fr]">
        <div className="order-1 h-[45vh] min-h-[300px] border-b lg:order-2 lg:h-[calc(100vh-3.5rem)] lg:border-b-0 lg:border-l">
          <OfflineMap
            basemap={basemap.data ?? null}
            origin={activePack?.origin.location ?? null}
            originName={activePack?.origin.name}
            trail={trail}
            position={position}
            followPosition={follow}
            onToggleFollow={() => setFollow((v) => !v)}
          />
        </div>

        <div className="order-2 space-y-4 p-4 sm:p-6 lg:order-1">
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
              {gpsStatus === 'active' ? (
                <LocateFixed className="size-3.5 text-accent" aria-hidden />
              ) : gpsStatus === 'locating' ? (
                <Locate className="size-3.5" aria-hidden />
              ) : (
                <LocateOff className="size-3.5 text-danger" aria-hidden />
              )}
              <span>
                {gpsStatus === 'active'
                  ? 'GPS actif'
                  : gpsStatus === 'locating'
                    ? 'Recherche de la position GPS…'
                    : gpsStatus === 'denied'
                      ? 'Accès GPS refusé'
                      : 'Position GPS indisponible'}
              </span>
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
      </div>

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
