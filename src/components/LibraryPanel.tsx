import { Button, Card, Chip, Disclosure, Dropdown, Tabs } from '@heroui/react';
import { useDraggable } from '@dnd-kit/core';
import {
  CalendarPlus,
  ChevronDown,
  Dog,
  GripVertical,
  Library,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { type DragEvent, useState } from 'react';
import { ChargingList } from '@/components/ChargingList';
import { FavoriteStations } from '@/components/FavoriteStations';
import { PlaceIcon } from '@/components/PlaceIcon';
import { PoiList } from '@/components/PoiList';
import { HikeBadges } from '@/components/StopDetails';
import { BOOKING_LABELS, DOG_LABELS, PLACE_TYPE_LABELS } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { formatDay } from '../../shared/format';
import type {
  FavoriteStation,
  Hike,
  Place,
  PlaceType,
  Poi,
  Trip,
} from '../../shared/schema';
import { unplanned } from '../../shared/trip';

export const libraryDragId = (hikeId: string) => `library-${hikeId}`;
export const libraryPlaceDragId = (placeId: string) => `library-place-${placeId}`;

function PlanInDayMenu({
  trip,
  name,
  onPick,
}: {
  trip: Trip;
  name: string;
  onPick: (dayIndex: number) => void;
}) {
  return (
    <Dropdown>
      <Button variant="outline" size="sm" aria-label={`Planifier ${name}`}>
        <CalendarPlus aria-hidden />
        Planifier
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu className="max-h-72 overflow-y-auto">
          {trip.days.map((day) => (
            <Dropdown.Item key={day.date} id={day.date} onAction={() => onPick(day.index)}>
              J{day.index} · {formatDay(day.date)}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

function LibraryHike({
  trip,
  hike,
  isUnplanned,
  onOpen,
  onPlan,
}: {
  trip: Trip;
  hike: Hike;
  isUnplanned: boolean;
  onOpen: () => void;
  onPlan: (dayIndex: number) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: libraryDragId(hike.id),
  });

  return (
    <li className={cn('flex items-start justify-between gap-2', isDragging && 'opacity-40')}>
      <div className="flex min-w-0 items-start gap-1">
        <button
          ref={setNodeRef}
          type="button"
          aria-label={`Glisser ${hike.name} vers un jour`}
          className="-ml-2 mt-0.5 cursor-grab touch-none rounded p-1 text-muted hover:text-foreground active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" aria-hidden />
        </button>
        <div className="min-w-0">
          <button
            type="button"
            className="truncate text-left font-medium hover:underline"
            onClick={onOpen}
          >
            {hike.name}
          </button>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <HikeBadges hike={hike} />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {isUnplanned && <Chip variant="tertiary">Non planifiée</Chip>}
            {hike.stats.elevationGainM === null && <Chip variant="tertiary">Sans altitude</Chip>}
            {hike.dogPolicy !== 'unknown' && (
              <span title={DOG_LABELS[hike.dogPolicy]} className="text-muted">
                <Dog className="size-4" aria-label={DOG_LABELS[hike.dogPolicy]} />
              </span>
            )}
          </div>
        </div>
      </div>
      {isUnplanned && <PlanInDayMenu trip={trip} name={hike.name} onPick={onPlan} />}
    </li>
  );
}

function LibraryPlace({
  trip,
  place,
  isUnplanned,
  onOpen,
  onPlan,
  onDelete,
}: {
  trip: Trip;
  place: Place;
  isUnplanned: boolean;
  onOpen: () => void;
  onPlan: (dayIndex: number) => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: libraryPlaceDragId(place.id),
  });

  return (
    <li className={cn('flex items-start justify-between gap-2', isDragging && 'opacity-40')}>
      <div className="flex min-w-0 items-start gap-1">
        <button
          ref={setNodeRef}
          type="button"
          aria-label={`Glisser ${place.name} vers un jour`}
          className="-ml-2 mt-0.5 cursor-grab touch-none rounded p-1 text-muted hover:text-foreground active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" aria-hidden />
        </button>
        <div className="min-w-0">
          <button type="button" className="text-left font-medium hover:underline" onClick={onOpen}>
            {place.name}
          </button>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {isUnplanned && <Chip variant="tertiary">Non planifiée</Chip>}
            {place.bookingStatus && (
              <Chip variant="secondary">{BOOKING_LABELS[place.bookingStatus]}</Chip>
            )}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {isUnplanned && <PlanInDayMenu trip={trip} name={place.name} onPick={onPlan} />}
        <Button
          variant="ghost"
          isIconOnly
          className="size-8"
          aria-label={`Supprimer ${place.name}`}
          onPress={onDelete}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
    </li>
  );
}

export function LibraryPanel({
  trip,
  onImport,
  onPickFromLibrary,
  onOpenHike,
  onPlanHike,
  onPlanPlace,
  onOpenPlace,
  onAddPlace,
  onDeletePlace,
  chargingMinKw,
  onChargingMinKwChange,
  onAddStation,
  poiRequested,
  onRequestPoi,
  onAddPoi,
}: {
  trip: Trip;
  onImport: (files: File[]) => void;
  onPickFromLibrary: () => void;
  onOpenHike: (hike: Hike) => void;
  onPlanHike: (hikeId: string, dayIndex: number) => void;
  onPlanPlace: (placeId: string, dayIndex: number) => void;
  onOpenPlace: (place: Place) => void;
  onAddPlace: () => void;
  onDeletePlace: (placeId: string) => void;
  chargingMinKw: number;
  onChargingMinKwChange: (minKw: number) => void;
  onAddStation: (station: FavoriteStation) => void;
  poiRequested: boolean;
  onRequestPoi: () => void;
  onAddPoi: (poi: Poi) => void;
}) {
  const [dragOver, setDragOver] = useState(false);
  const library = unplanned(trip);
  const unplannedIds = new Set([...library.hikes, ...library.places].map(({ id }) => id));
  const placeTypes = Object.keys(PLACE_TYPE_LABELS) as PlaceType[];

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragOver(false);
    onImport([...event.dataTransfer.files]);
  };

  return (
    <Card>
      <Disclosure defaultExpanded>
        <Disclosure.Heading>
          <Button
            slot="trigger"
            variant="ghost"
            className="group h-auto w-full justify-between rounded-none px-0 text-left"
          >
            <Card.Header className="flex-1">
              <Card.Title className="flex flex-wrap items-center gap-2 text-base">
                <span>
                  Bibliothèque · {trip.hikes.length} {trip.hikes.length > 1 ? 'randos' : 'rando'} ·{' '}
                  {trip.places.length} {trip.places.length > 1 ? 'lieux' : 'lieu'}
                </span>
                {unplannedIds.size > 0 && (
                  <Chip variant="tertiary">
                    {unplannedIds.size}{' '}
                    {unplannedIds.size > 1 ? 'non planifiées' : 'non planifiée'}
                  </Chip>
                )}
              </Card.Title>
            </Card.Header>
            <ChevronDown
              className="mr-6 size-4 text-muted transition-transform group-aria-expanded:rotate-180"
              aria-hidden
            />
          </Button>
        </Disclosure.Heading>
        <Disclosure.Content>
          <Card.Content>
            <Tabs defaultSelectedKey="hikes">
              <Tabs.ListContainer>
                <Tabs.List aria-label="Bibliothèque du voyage">
                  <Tabs.Tab id="hikes">
                    Randos ({trip.hikes.length})
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab id="places">
                    Lieux ({trip.places.length})
                    <Tabs.Indicator />
                  </Tabs.Tab>
                </Tabs.List>
              </Tabs.ListContainer>

              <Tabs.Panel id="hikes" className="grid gap-3">
                <label
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={onDrop}
                  className={cn(
                    'flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed px-3 py-4 text-sm text-muted transition-colors hover:border-accent',
                    dragOver && 'border-accent bg-default',
                  )}
                >
                  <Upload className="size-4" aria-hidden />
                  Déposez vos GPX ici, ou cliquez pour les choisir
                  <input
                    type="file"
                    accept=".gpx"
                    multiple
                    aria-label="Importer des GPX"
                    className="sr-only"
                    onChange={(event) => {
                      onImport([...(event.target.files ?? [])]);
                      event.target.value = '';
                    }}
                  />
                </label>
                <Button variant="outline" size="sm" className="w-fit" onPress={onPickFromLibrary}>
                  <Library aria-hidden />
                  Depuis ma bibliothèque
                </Button>
                {trip.hikes.length > 0 && (
                  <ul className="grid gap-3">
                    {trip.hikes.map((hike) => (
                      <LibraryHike
                        key={hike.id}
                        trip={trip}
                        hike={hike}
                        isUnplanned={unplannedIds.has(hike.id)}
                        onOpen={() => onOpenHike(hike)}
                        onPlan={(dayIndex) => onPlanHike(hike.id, dayIndex)}
                      />
                    ))}
                  </ul>
                )}
              </Tabs.Panel>

              <Tabs.Panel id="places" className="grid gap-3">
                <Button variant="outline" size="sm" className="w-fit" onPress={onAddPlace}>
                  <Plus aria-hidden />
                  Lieu
                </Button>
                {placeTypes.map((type) => {
                  const places = trip.places.filter((place) => place.type === type);
                  if (places.length === 0) return null;
                  return (
                    <section key={type} className="grid gap-2">
                      <h3 className="flex items-center gap-1.5 text-sm text-muted">
                        <PlaceIcon type={type} className="size-4" />
                        {PLACE_TYPE_LABELS[type]}
                      </h3>
                      <ul className="grid gap-3">
                        {places.map((place) => (
                          <LibraryPlace
                            key={place.id}
                            trip={trip}
                            place={place}
                            isUnplanned={unplannedIds.has(place.id)}
                            onOpen={() => onOpenPlace(place)}
                            onPlan={(dayIndex) => onPlanPlace(place.id, dayIndex)}
                            onDelete={() => onDeletePlace(place.id)}
                          />
                        ))}
                      </ul>
                    </section>
                  );
                })}
                <PoiList
                  trip={trip}
                  requested={poiRequested}
                  onRequest={onRequestPoi}
                  onAdd={onAddPoi}
                />
                {trip.travelers.electricVehicle && <FavoriteStations onAdd={onAddStation} />}
                {trip.travelers.electricVehicle && (
                  <ChargingList
                    trip={trip}
                    minKw={chargingMinKw}
                    onMinKwChange={onChargingMinKwChange}
                    onAdd={onAddStation}
                  />
                )}
              </Tabs.Panel>
            </Tabs>
          </Card.Content>
        </Disclosure.Content>
      </Disclosure>
    </Card>
  );
}
