import { Button, Chip, Input, Label, Skeleton, toast } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { Compass, Download, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ActivityBadges, SourceBadge } from '@/components/ActivityStats';
import { ActivityImportDialog } from '@/components/ActivityImportDialog';
import { ActivitySheet } from '@/components/ActivitySheet';
import { LabeledSelect } from '@/components/HikeSelects';
import { PaceCard } from '@/components/PaceCard';
import { RatingStars } from '@/components/RatingStars';
import { SyncPanel } from '@/components/SyncPanel';
import { CheckControl } from '@/components/ToggleControls';
import { TrackMap } from '@/components/TrackMap';
import { api } from '@/lib/api';
import { useActivities, useEscapades, useLibrary } from '@/lib/hooks';
import { downloadJson } from '@/lib/utils';
import { sortActivities } from '../../shared/activity';
import { formatShortDate, formatTimeOfDay } from '../../shared/format';
import { activityBundleExportFileName } from '../../shared/lifeos-export';
import type { Activity } from '../../shared/schema';

type SourceFilter = 'all' | 'alltrails' | 'garmin' | 'gpx';
type ActivitySort = 'date-desc' | 'date-asc' | 'distance-desc' | 'gain-desc' | 'rating-desc';

const SOURCE_OPTIONS: Record<SourceFilter, string> = {
  all: 'Toutes',
  alltrails: 'AllTrails',
  garmin: 'Garmin',
  gpx: 'GPX',
};

const SORT_OPTIONS: Record<ActivitySort, string> = {
  'date-desc': 'Plus récentes',
  'date-asc': 'Plus anciennes',
  'distance-desc': 'Distance ↓',
  'gain-desc': 'D+ ↓',
  'rating-desc': 'Meilleure note',
};

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

function sortDisplayedActivities(activities: Activity[], sort: ActivitySort): Activity[] {
  if (sort === 'date-desc') return activities;
  return activities.toSorted((a, b) => {
    switch (sort) {
      case 'date-asc': {
        if (a.activityDate && b.activityDate) {
          return Date.parse(a.activityDate) - Date.parse(b.activityDate);
        }
        if (a.activityDate || b.activityDate) return a.activityDate ? -1 : 1;
        return a.importedAt.localeCompare(b.importedAt);
      }
      case 'distance-desc':
        return b.distanceMeters - a.distanceMeters;
      case 'gain-desc':
        return (b.elevationGainMeters ?? -1) - (a.elevationGainMeters ?? -1);
      case 'rating-desc':
        return (b.rating ?? 0) - (a.rating ?? 0);
    }
  });
}

/** Journal des sorties enregistrées, reliées aux escapades ou randos prévues (« Mes randos »). */
export function ActivitiesPage() {
  const queryClient = useQueryClient();
  const activities = useActivities();
  const library = useLibrary();
  const escapades = useEscapades();
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  // « ?sortie=<id> » ouvre une fiche : lien depuis la rando prévue liée.
  const [searchParams] = useSearchParams();
  const [openId, setOpenId] = useState<string | null>(searchParams.get('sortie'));
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<SourceFilter>('all');
  const [withEscapadeOnly, setWithEscapadeOnly] = useState(false);
  const [sort, setSort] = useState<ActivitySort>('date-desc');

  const list = useMemo(() => sortActivities(activities.data ?? []), [activities.data]);
  const escapadeById = useMemo(
    () => new Map((escapades.data ?? []).map((e) => [e.id, e])),
    [escapades.data],
  );
  const normalizedQuery = normalize(query.trim());
  const hasFilter = normalizedQuery !== '' || source !== 'all' || withEscapadeOnly;
  const hasFilterOrSort = hasFilter || sort !== 'date-desc';

  const shown = useMemo(() => {
    const filtered = list.filter((activity) => {
      if (source !== 'all' && activity.source !== source) return false;
      if (withEscapadeOnly && !activity.linkedEscapadeId) return false;
      if (normalizedQuery !== '') {
        const escapadeTitle = activity.linkedEscapadeId
          ? (escapadeById.get(activity.linkedEscapadeId)?.title ?? '')
          : '';
        const searchable = normalize([activity.title, activity.notes ?? '', escapadeTitle].join(' '));
        if (!searchable.includes(normalizedQuery)) return false;
      }
      return true;
    });
    return sortDisplayedActivities(filtered, sort);
  }, [list, source, withEscapadeOnly, normalizedQuery, escapadeById, sort]);

  const tracks = useMemo(
    () => shown.map(({ id, profile }) => ({ id, lines: [profile.map(({ lng, lat }) => [lng, lat])] })),
    [shown],
  );
  const open = list.find(({ id }) => id === openId);
  const resetFilters = () => {
    setQuery('');
    setSource('all');
    setWithEscapadeOnly(false);
    setSort('date-desc');
  };

  const exportBundle = async () => {
    setExporting(true);
    try {
      const bundle = await api.exportActivities();
      downloadJson(activityBundleExportFileName(bundle.exportedAt), bundle);
      toast.success(
        bundle.count > 1
          ? `${bundle.count} sorties exportées en JSON`
          : '1 sortie exportée en JSON',
      );
    } catch (error) {
      toast.danger(error instanceof Error ? error.message : 'Export impossible');
    } finally {
      setExporting(false);
    }
  };

  const imported = async (activity: Activity) => {
    queryClient.setQueryData<Activity[]>(['activities'], (current) => [...(current ?? []), activity]);
    await queryClient.invalidateQueries({ queryKey: ['activities'] });
    setImporting(false);
    setOpenId(activity.id);
    toast.success(`Sortie « ${activity.title} » importée`);
  };

  return (
    <main className="mx-auto grid max-w-[1600px] gap-4 px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Journal</h1>
          <p className="text-xs text-muted">
            Sorties enregistrées, liens vers vos escapades, notes et suivi du rythme.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {list.length > 0 && (
            <Button type="button" variant="outline" isDisabled={exporting} onPress={exportBundle}>
              <Download aria-hidden />
              Exporter JSON
            </Button>
          )}
          <Button onPress={() => setImporting(true)}>
            <Upload aria-hidden />
            Importer une sortie
          </Button>
        </div>
      </div>

      <SyncPanel activities={list} onOpen={setOpenId} />

      {list.length > 0 && (
        <PaceCard
          hikes={library.data ?? []}
          activities={list}
          escapades={escapades.data ?? []}
        />
      )}

      {activities.isPending && <Skeleton className="h-44" />}
      {activities.isError && (
        <p role="alert" className="text-sm text-danger">
          Impossible de charger les sorties : {activities.error.message}
        </p>
      )}
      {activities.data?.length === 0 && (
        <div className="grid justify-items-center gap-3 rounded-lg border border-dashed py-16 text-center">
          <p className="max-w-md text-sm text-muted">
            Aucune sortie pour l'instant. Exportez une sortie enregistrée depuis AllTrails au format
            GPX, puis importez-la ici.
          </p>
          <Button variant="outline" onPress={() => setImporting(true)}>
            Importer une sortie
          </Button>
        </div>
      )}

      {list.length > 0 && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid w-56 gap-1">
              <Label htmlFor="activities-search">Rechercher</Label>
              <Input
                id="activities-search"
                placeholder="Titre, notes ou escapade"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <div className="w-36">
              <LabeledSelect
                id="activities-source"
                label="Source"
                value={source}
                options={SOURCE_OPTIONS}
                onChange={setSource}
              />
            </div>
            <div className="w-44">
              <LabeledSelect
                id="activities-sort"
                label="Trier par"
                value={sort}
                options={SORT_OPTIONS}
                onChange={setSort}
              />
            </div>
            <div className="flex items-center gap-2 pb-2">
              <CheckControl
                id="activities-escapade"
                isSelected={withEscapadeOnly}
                onChange={setWithEscapadeOnly}
              />
              <Label htmlFor="activities-escapade">Avec escapade</Label>
            </div>
            {hasFilterOrSort && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mb-0.5"
                onPress={resetFilters}
              >
                Réinitialiser
              </Button>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div className="grid min-w-0 content-start gap-2">
              <p className="text-sm text-muted">
                {hasFilter
                  ? `${shown.length} sur ${list.length} sorties`
                  : `${list.length} ${list.length > 1 ? 'sorties' : 'sortie'}`}
              </p>
              {/* minmax(0, 1fr) : un titre long se tronque au lieu d'élargir la colonne. */}
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
                {shown.map((activity) => (
                  <li key={activity.id}>
                    <button
                      type="button"
                      className="grid w-full gap-1.5 rounded-lg border bg-surface p-3 text-left transition-colors hover:border-accent/50"
                      onClick={() => setOpenId(activity.id)}
                    >
                      <span className="flex min-w-0 items-center justify-between gap-2">
                        <span className="min-w-0 truncate font-medium">{activity.title}</span>
                        <SourceBadge source={activity.source} />
                      </span>
                      <span className="text-xs text-muted">
                        {activity.activityDate
                          ? `${formatShortDate(activity.activityDate)} à ${formatTimeOfDay(activity.activityDate)}`
                          : 'Date inconnue'}
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <ActivityBadges activity={activity} />
                        {activity.linkedEscapadeId && escapadeById.has(activity.linkedEscapadeId) && (
                          <Chip variant="secondary" className="gap-1 text-[11px]">
                            <Compass className="size-3" aria-hidden />
                            {escapadeById.get(activity.linkedEscapadeId)!.title}
                          </Chip>
                        )}
                        {activity.rating != null && (
                          <span className="ml-auto">
                            <RatingStars value={activity.rating} />
                          </span>
                        )}
                      </span>
                      {activity.notes && (
                        <span className="line-clamp-1 text-xs text-muted">
                          {activity.notes}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="h-[36rem] overflow-hidden rounded-xl border lg:sticky lg:top-4">
              <TrackMap tracks={tracks} onOpen={setOpenId} />
            </div>
          </div>
        </>
      )}

      {importing && (
        <ActivityImportDialog
          activities={list}
          onClose={() => setImporting(false)}
          onImported={imported}
          onOpenExisting={(id) => {
            setImporting(false);
            setOpenId(id);
          }}
        />
      )}
      {open && <ActivitySheet key={open.id} activity={open} onClose={() => setOpenId(null)} />}
    </main>
  );
}
