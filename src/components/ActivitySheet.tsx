import { BookOpen, Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ActivityJournalSection } from '@/components/ActivityJournalSection';
import { ActivityObsidianDialog } from '@/components/ActivityObsidianDialog';
import { ActivityStats, SourceBadge } from '@/components/ActivityStats';
import { EscapadeLinkSection } from '@/components/EscapadeLinkSection';
import { ProfileChart } from '@/components/ProfileChart';
import { RouteLinkSection } from '@/components/RouteLinkSection';
import { TrackMap } from '@/components/TrackMap';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { api } from '@/lib/api';
import { useActivityTrack, useEscapades, useLibrary } from '@/lib/hooks';
import { downloadJson } from '@/lib/utils';
import { formatActivityDate, formatShortDate, formatTimeOfDay } from '../../shared/format';
import { activityExportFileName } from '../../shared/lifeos-export';
import { buildProfile } from '../../shared/profile';
import type { Activity } from '../../shared/schema';

function timeRange({ activityDate, endedAt }: Activity): string {
  if (!activityDate) return 'Date inconnue : le fichier ne contient pas d’heures';
  const start = `${formatActivityDate(activityDate)}, ${formatTimeOfDay(activityDate)}`;
  return endedAt ? `${start} → ${formatTimeOfDay(endedAt)}` : start;
}

/** Fiche d'une sortie : mesures, trace complète sur la carte et profil synchronisé. */
export function ActivitySheet({ activity, onClose }: { activity: Activity; onClose: () => void }) {
  const track = useActivityTrack(activity.id);
  const library = useLibrary();
  const escapadesQuery = useEscapades();
  const routes = useMemo(() => library.data ?? [], [library.data]);
  const escapades = useMemo(() => escapadesQuery.data ?? [], [escapadesQuery.data]);
  const linkedRoute = routes.find(({ id }) => id === activity.linkedRouteId);
  const linkedEscapade = escapades.find(({ id }) => id === activity.linkedEscapadeId);
  const planned = useMemo(() => {
    const tracks: { id: string; lines: number[][][] }[] = [];
    if (linkedRoute) {
      tracks.push({
        id: linkedRoute.id,
        lines: [linkedRoute.stats.profile.map(({ lng, lat }) => [lng, lat])],
      });
    }
    if (linkedEscapade) {
      tracks.push({
        id: linkedEscapade.id,
        lines: [linkedEscapade.suggestion.geometry.coordinates],
      });
    }
    return tracks;
  }, [linkedRoute, linkedEscapade]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [obsidianOpen, setObsidianOpen] = useState(false);
  const points = useMemo(
    () => buildProfile([{ id: activity.id, stats: { profile: activity.profile } }]),
    [activity],
  );
  const cursorPoint = cursor === null ? null : (points[cursor] ?? null);

  const exportJson = async () => {
    setExporting(true);
    try {
      const payload = await api.exportActivity(activity.id);
      downloadJson(activityExportFileName(activity), payload);
      toast.success('Contrat JSON exporté');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Export impossible');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{activity.title}</SheetTitle>
          <SheetDescription>{timeRange(activity)}</SheetDescription>
        </SheetHeader>

        <div className="mt-4 grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-2">
              <SourceBadge source={activity.source} />
              <span>Trace enregistrée</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setObsidianOpen(true)}
              >
                <BookOpen aria-hidden />
                Obsidian
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={exporting}
                onClick={exportJson}
              >
                <Download aria-hidden />
                Exporter JSON
              </Button>
            </div>
          </div>

          <div className="h-72 overflow-hidden rounded-lg border">
            {track.isPending && <Skeleton className="size-full" />}
            {track.isError && (
              <p role="alert" className="p-4 text-sm text-destructive">
                Trace illisible : {track.error.message}
              </p>
            )}
            {track.data && (
              <TrackMap
                tracks={[{ id: activity.id, lines: track.data }]}
                planned={planned}
                cursor={cursorPoint}
              />
            )}
          </div>

          {activity.elevationGainMeters !== null && (
            <div className="h-36">
              <ProfileChart points={points} cursorIndex={cursor} onCursorChange={setCursor} />
            </div>
          )}

          <ActivityStats activity={activity} />

          <ActivityJournalSection key={`${activity.id}-${activity.notes ?? ''}`} activity={activity} />

          <EscapadeLinkSection activity={activity} escapades={escapades} />

          <RouteLinkSection activity={activity} routes={routes} />

          {activity.obsidian && (
            <p className="text-xs text-muted-foreground">
              Obsidian : <code>{activity.obsidian.notePath}</code>
              {activity.obsidian.projectName ? ` (projet « ${activity.obsidian.projectName} »)` : ''}
            </p>
          )}

          <p className="text-xs text-muted-foreground">
            Importée le {formatShortDate(activity.importedAt)} depuis {activity.originalFileName},{' '}
            {activity.pointCount.toLocaleString('fr-FR')} points. Le temps en mouvement n'est pas
            calculé.
          </p>
        </div>
      </SheetContent>
      {obsidianOpen && (
        <ActivityObsidianDialog activity={activity} onClose={() => setObsidianOpen(false)} />
      )}
    </Sheet>
  );
}
