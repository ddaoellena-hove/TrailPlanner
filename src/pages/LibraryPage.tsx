import { Button, Chip, Input, Label, Skeleton } from '@heroui/react';
import { useMemo, useState } from 'react';
import { LabeledSelect } from '@/components/HikeSelects';
import { LibraryHikeSheet } from '@/components/LibraryHikeSheet';
import { LibraryMap } from '@/components/LibraryMap';
import { PaceCard } from '@/components/PaceCard';
import { RatingStars } from '@/components/RatingStars';
import { HikeBadges } from '@/components/StopDetails';
import { CheckControl } from '@/components/ToggleControls';
import { useActivities, useEscapades, useLibrary } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import {
  filterLibraryHikes,
  type LibraryFilters,
  NO_FILTERS,
  timesDone,
} from '../../shared/library';
import type { Activity, LibraryHike } from '../../shared/schema';

type LibrarySort =
  | 'name'
  | 'distance-asc'
  | 'distance-desc'
  | 'gain-desc'
  | 'rating-desc'
  | 'done-desc';

const STATUS_OPTIONS: Record<LibraryFilters['status'], string> = {
  all: 'Toutes',
  done: 'Déjà faites',
  todo: 'Jamais faites',
};
const RATING_OPTIONS = { '0': 'Toutes les notes', '3': '3 et plus', '4': '4 et plus', '5': '5' };
const SORT_OPTIONS: Record<LibrarySort, string> = {
  name: 'Nom (A → Z)',
  'distance-asc': 'Distance ↑',
  'distance-desc': 'Distance ↓',
  'gain-desc': 'D+ ↓',
  'rating-desc': 'Meilleure note',
  'done-desc': 'Plus parcourues',
};

const toLimit = (value: string) => (value === '' ? null : Number(value));

function sortLibraryHikes(
  hikes: LibraryHike[],
  sort: LibrarySort,
  activities: Pick<Activity, 'linkedRouteId'>[],
): LibraryHike[] {
  return hikes.toSorted((a, b) => {
    switch (sort) {
      case 'distance-asc':
        return a.stats.distanceKm - b.stats.distanceKm || a.name.localeCompare(b.name, 'fr');
      case 'distance-desc':
        return b.stats.distanceKm - a.stats.distanceKm || a.name.localeCompare(b.name, 'fr');
      case 'gain-desc':
        return (
          (b.stats.elevationGainM ?? -1) - (a.stats.elevationGainM ?? -1) ||
          a.name.localeCompare(b.name, 'fr')
        );
      case 'rating-desc':
        return (b.rating ?? 0) - (a.rating ?? 0) || a.name.localeCompare(b.name, 'fr');
      case 'done-desc':
        return (
          timesDone(b, activities) - timesDone(a, activities) || a.name.localeCompare(b.name, 'fr')
        );
      case 'name':
      default:
        return a.name.localeCompare(b.name, 'fr');
    }
  });
}

export function LibraryPage() {
  const library = useLibrary();
  const activitiesQuery = useActivities();
  const escapadesQuery = useEscapades();
  const activities = useMemo(() => activitiesQuery.data ?? [], [activitiesQuery.data]);
  const escapades = useMemo(() => escapadesQuery.data ?? [], [escapadesQuery.data]);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState<LibrarySort>('name');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const hikes = useMemo(() => library.data ?? [], [library.data]);
  const shown = useMemo(
    () => sortLibraryHikes(filterLibraryHikes(hikes, filters, activities), sort, activities),
    [hikes, filters, sort, activities],
  );
  const open = hikes.find(({ id }) => id === openId);
  const activeHoveredId = shown.some(({ id }) => id === hoveredId) ? hoveredId : null;
  const hasActiveFilters =
    filters.query !== NO_FILTERS.query ||
    filters.status !== NO_FILTERS.status ||
    filters.withDog !== NO_FILTERS.withDog ||
    filters.minRating !== NO_FILTERS.minRating ||
    filters.maxKm !== NO_FILTERS.maxKm ||
    filters.maxElevationGainM !== NO_FILTERS.maxElevationGainM ||
    sort !== 'name';

  const update = (changes: Partial<LibraryFilters>) =>
    setFilters((current) => ({ ...current, ...changes }));
  const resetFilters = () => {
    setFilters(NO_FILTERS);
    setSort('name');
  };

  return (
    <main className="mx-auto grid max-w-[1600px] gap-4 px-6 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Mes randos</h1>

      {library.isPending && <Skeleton className="h-44" />}
      {library.isError && (
        <p role="alert" className="text-sm text-danger">
          Impossible de charger la bibliothèque : {library.error.message}
        </p>
      )}
      {library.data?.length === 0 && (
        <p className="rounded-lg border border-dashed py-16 text-center text-sm text-muted">
          Les GPX importés dans vos voyages apparaîtront ici.
        </p>
      )}

      {hikes.length > 0 && (
        <>
          <PaceCard hikes={hikes} activities={activities} escapades={escapades} />
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid w-56 gap-1">
              <Label htmlFor="library-search">Rechercher</Label>
              <Input
                id="library-search"
                placeholder="Nom ou tag"
                value={filters.query}
                onChange={(event) => update({ query: event.target.value })}
              />
            </div>
            <div className="w-40">
              <LabeledSelect
                id="library-status"
                label="Statut"
                value={filters.status}
                options={STATUS_OPTIONS}
                onChange={(status) => update({ status })}
              />
            </div>
            <div className="w-40">
              <LabeledSelect
                id="library-rating"
                label="Note"
                value={String(filters.minRating) as keyof typeof RATING_OPTIONS}
                options={RATING_OPTIONS}
                onChange={(rating) => update({ minRating: Number(rating) })}
              />
            </div>
            <div className="grid w-28 gap-1">
              <Label htmlFor="library-km">Km max</Label>
              <Input
                id="library-km"
                type="number"
                min={0}
                value={filters.maxKm ?? ''}
                onChange={(event) => update({ maxKm: toLimit(event.target.value) })}
              />
            </div>
            <div className="grid w-28 gap-1">
              <Label htmlFor="library-gain">D+ max (m)</Label>
              <Input
                id="library-gain"
                type="number"
                min={0}
                value={filters.maxElevationGainM ?? ''}
                onChange={(event) => update({ maxElevationGainM: toLimit(event.target.value) })}
              />
            </div>
            <div className="flex items-center gap-2 pb-2">
              <CheckControl
                id="library-dog"
                isSelected={filters.withDog}
                onChange={(checked) => update({ withDog: checked })}
              />
              <Label htmlFor="library-dog">Avec chien</Label>
            </div>
            <div className="w-44">
              <LabeledSelect
                id="library-sort"
                label="Trier par"
                value={sort}
                options={SORT_OPTIONS}
                onChange={setSort}
              />
            </div>
            {hasActiveFilters && (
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
            <div className="grid content-start gap-2">
              <p className="text-sm text-muted">
                {shown.length} {shown.length > 1 ? 'randos' : 'rando'} sur {hikes.length}
              </p>
              <ul className="grid gap-2">
                {shown.map((hike) => (
                  <li key={hike.id}>
                    <button
                      type="button"
                      className={cn(
                        'grid w-full gap-1.5 rounded-lg border bg-surface p-3 text-left transition-colors',
                        activeHoveredId === hike.id ? 'border-accent' : 'hover:border-accent/50',
                      )}
                      onMouseEnter={() => setHoveredId(hike.id)}
                      onMouseLeave={() =>
                        setHoveredId((current) => (current === hike.id ? null : current))
                      }
                      onClick={() => setOpenId(hike.id)}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate font-medium">{hike.name}</span>
                        {hike.rating !== undefined && <RatingStars value={hike.rating} />}
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <HikeBadges hike={hike} />
                        <Chip variant={timesDone(hike, activities) > 0 ? 'secondary' : 'tertiary'}>
                          {timesDone(hike, activities) > 0
                            ? `Faite ${timesDone(hike, activities)} fois`
                            : 'Jamais faite'}
                        </Chip>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="h-[36rem] overflow-hidden rounded-xl border lg:sticky lg:top-4">
              <LibraryMap
                hikes={shown}
                hoveredHikeId={activeHoveredId}
                onHover={setHoveredId}
                onOpen={setOpenId}
              />
            </div>
          </div>
        </>
      )}

      {open && <LibraryHikeSheet key={open.id} hike={open} onClose={() => setOpenId(null)} />}
    </main>
  );
}
