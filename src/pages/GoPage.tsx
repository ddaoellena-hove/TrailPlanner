import { Button, Card, Chip, Skeleton, toast } from '@heroui/react';
import { useQuery } from '@tanstack/react-query';
import { Download, MapPin, Mountain, Route, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { OfflineMap } from '@/components/OfflineMap';
import { api } from '@/lib/api';
import { listOfflinePacks, readOfflinePack, type OfflinePack } from '@/lib/offline-pack';
import { formatDuration, formatElevationGain, formatMeters } from '../../shared/format';
import type { LatLng, SuggestionResult } from '../../shared/schema';

/**
 * V6 — Espace « Go » : carte PMTiles hors-ligne, trace de l'escapade, position GPS
 * en direct, profil. Fonctionne sans réseau grâce au service worker + OPFS.
 */
export function GoPage() {
  const { escapadeId } = useParams();
  const navigate = useNavigate();
  const [packs, setPacks] = useState<OfflinePack[]>([]);
  const [packsLoading, setPacksLoading] = useState(true);
  const [activePackId, setActivePackId] = useState<string | null>(escapadeId ?? null);
  const [position, setPosition] = useState<LatLng | null>(null);
  const [follow, setFollow] = useState(true);
  const [online, setOnline] = useState(navigator.onLine);

  const basemap = useQuery({
    queryKey: ['basemap'],
    queryFn: () => api.basemap(),
  });

  // Liste les packs OPFS au montage.
  useEffect(() => {
    listOfflinePacks()
      .then(async (list) => {
        const full: OfflinePack[] = [];
        for (const item of list) {
          const pack = await readOfflinePack(item.escapadeId);
          if (pack) full.push(pack);
        }
        setPacks(full);
        if (!activePackId && full.length > 0) setActivePackId(full[0]!.escapadeId);
      })
      .finally(() => setPacksLoading(false));
  }, [activePackId === null]); // eslint-disable-line react-hooks/exhaustive-deps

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
      (pos) => setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => toast.danger('Position GPS indisponible'),
      { enableHighAccuracy: true, maximumAge: 5000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, []);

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
              <h1 className="text-xl font-semibold tracking-tight">Go — mode terrain</h1>
              <p className="text-xs text-muted">
                Carte hors-ligne (fond partagé geodata), trace et position GPS. Fonctionne sans réseau.
              </p>
            </div>
            <Chip variant={online ? 'secondary' : 'tertiary'}>
              {!online && <WifiOff className="size-3.5" aria-hidden />}
              {online ? 'En ligne' : 'Hors-ligne'}
            </Chip>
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
                  className={`cursor-pointer border p-3 ${pack.escapadeId === activePackId ? 'border-accent ring-1 ring-accent/30' : 'hover:border-foreground/30'}`}
                  onClick={() => {
                    setActivePackId(pack.escapadeId);
                    navigate(`/go/${pack.escapadeId}`, { replace: true });
                  }}
                >
                  <p className="text-sm font-semibold">{pack.title}</p>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                    <span className="inline-flex items-center gap-1">
                      <Route className="size-3" aria-hidden />
                      {formatMeters(pack.suggestion.distanceMeters)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Mountain className="size-3" aria-hidden />
                      {pack.suggestion.elevationGainMeters !== null
                        ? formatElevationGain(pack.suggestion.elevationGainMeters)
                        : 'D+ inconnu'}
                    </span>
                    <span>{formatDuration(pack.suggestion.estimatedDurationMin)}</span>
                  </div>
                </Card>
              ))}
            </div>
          )}

          {activePack && (
            <Card className="grid gap-3 border p-4">
              <p className="text-sm font-semibold">{activePack.title}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                <span className="inline-flex items-center gap-1">
                  <Route className="size-3.5" aria-hidden />
                  {formatMeters(activePack.suggestion.distanceMeters)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Mountain className="size-3.5" aria-hidden />
                  {activePack.suggestion.elevationGainMeters !== null
                    ? formatElevationGain(activePack.suggestion.elevationGainMeters)
                    : 'D+ inconnu'}
                </span>
                <span>{formatDuration(activePack.suggestion.estimatedDurationMin)} de marche</span>
                <span className="inline-flex items-center gap-1">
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
    </main>
  );
}
