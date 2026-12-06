import { Button, Input, Label } from '@heroui/react';
import { X } from 'lucide-react';
import { useState } from 'react';
import { AddressField } from '@/components/AddressField';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { CheckControl } from '@/components/ToggleControls';
import { VehicleFields } from '@/components/VehicleFields';
import { formatDayCount } from '../../shared/format';
import type { Place, Trip } from '../../shared/schema';
import {
  changeDates,
  countDays,
  countDroppedDays,
  isRoundTrip,
  setDestination,
  setOrigin,
} from '../../shared/trip';

const MAX_TRIP_DAYS = 366;

function TripEndField({
  id,
  label,
  place,
  onChange,
}: {
  id: string;
  label: string;
  place: Place | undefined;
  onChange: (place: Place | undefined) => void;
}) {
  return (
    <div className="flex items-end gap-2">
      <div className="min-w-0 flex-1">
        <AddressField
          key={place?.id}
          id={id}
          label={label}
          initialValue={place?.name}
          placeholder="Lyon"
          onType={() => {}}
          onSelect={({ label: name, location }) =>
            onChange({ id: crypto.randomUUID(), type: 'poi', name, location })
          }
        />
      </div>
      {place && (
        <Button
          variant="ghost"
          isIconOnly
          aria-label={`Retirer ${label.toLowerCase()}`}
          onPress={() => onChange(undefined)}
        >
          <X aria-hidden />
        </Button>
      )}
    </div>
  );
}

/** Champs du voyage, enregistrés quand on quitte le champ. */
export function TripFields({ trip, onSave }: { trip: Trip; onSave: (trip: Trip) => void }) {
  const [name, setName] = useState(trip.name);
  const [startDate, setStartDate] = useState(trip.startDate);
  const [endDate, setEndDate] = useState(trip.endDate);
  const [error, setError] = useState<string | null>(null);
  const [droppedDays, setDroppedDays] = useState(0);
  const [separateArrival, setSeparateArrival] = useState(!isRoundTrip(trip));

  // Un « annuler » change le voyage de l'extérieur : les champs suivent.
  const [synced, setSynced] = useState(trip);
  if (trip !== synced) {
    setSynced(trip);
    if (trip.name !== synced.name) setName(trip.name);
    if (trip.startDate !== synced.startDate) setStartDate(trip.startDate);
    if (trip.endDate !== synced.endDate) setEndDate(trip.endDate);
  }

  const commitName = () => {
    const trimmed = name.trim();
    setName(trimmed || trip.name);
    if (trimmed && trimmed !== trip.name) onSave({ ...trip, name: trimmed });
  };

  // Les dates partent ensemble : décaler un voyage demande de changer les deux, et enregistrer
  // la première seule le raccourcirait ou l'allongerait.
  const commitDates = () => {
    if (startDate === trip.startDate && endDate === trip.endDate) {
      setError(null);
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      setError('La date de fin doit être postérieure ou égale à la date de début');
      return;
    }
    if (countDays(startDate, endDate) > MAX_TRIP_DAYS) {
      setError(`Un voyage dure au plus ${MAX_TRIP_DAYS} jours`);
      return;
    }
    setError(null);
    const dropped = countDroppedDays(trip, startDate, endDate);
    if (dropped > 0) setDroppedDays(dropped);
    else onSave(changeDates(trip, startDate, endDate));
  };

  const cancelDates = () => {
    setStartDate(trip.startDate);
    setEndDate(trip.endDate);
    setDroppedDays(0);
  };

  const dayCount =
    startDate && endDate && endDate >= startDate ? countDays(startDate, endDate) : trip.days.length;

  return (
    <section className="grid gap-3">
      <div>
        <Label htmlFor="trip-name" className="sr-only">
          Nom du voyage
        </Label>
        <h1 className="m-0">
          <Input
            id="trip-name"
            value={name}
            className="h-11 w-full border-transparent bg-transparent px-2 -ml-2 text-2xl font-semibold tracking-tight shadow-none hover:border-field-border md:text-2xl"
            onChange={(event) => setName(event.target.value)}
            onBlur={commitName}
          />
        </h1>
      </div>

      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div
          className="flex items-end gap-3"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) commitDates();
          }}
        >
          <div className="grid gap-1">
            <Label htmlFor="trip-start" className="text-xs text-muted">
              Début
            </Label>
            <Input
              id="trip-start"
              type="date"
              value={startDate}
              className="w-40"
              onChange={(event) => setStartDate(event.target.value)}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="trip-end" className="text-xs text-muted">
              Fin
            </Label>
            <Input
              id="trip-end"
              type="date"
              value={endDate}
              className="w-40"
              onChange={(event) => setEndDate(event.target.value)}
            />
          </div>
        </div>
        <span className="pb-2 text-sm text-muted">{formatDayCount(dayCount)}</span>
        <div className="flex items-center gap-2 pb-2">
          <CheckControl
            id="trip-dog"
            isSelected={trip.travelers.withDog}
            onChange={(checked) =>
              onSave({ ...trip, travelers: { ...trip.travelers, withDog: checked } })
            }
          />
          <Label htmlFor="trip-dog">Avec chien</Label>
        </div>
        <div className="flex items-center gap-2 pb-2">
          <CheckControl
            id="trip-ev"
            isSelected={Boolean(trip.travelers.electricVehicle)}
            onChange={(checked) =>
              onSave({
                ...trip,
                travelers: { ...trip.travelers, electricVehicle: checked },
              })
            }
          />
          <Label htmlFor="trip-ev">Voiture électrique</Label>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {trip.travelers.electricVehicle && (
        <VehicleFields key={JSON.stringify(trip.vehicle)} trip={trip} onSave={onSave} />
      )}

      <div className="grid gap-2">
        <div className={separateArrival ? 'grid gap-2 sm:grid-cols-2' : 'grid gap-2'}>
          <TripEndField
            id="trip-origin"
            label="Départ"
            place={trip.origin}
            onChange={(place) => onSave(setOrigin(trip, place))}
          />
          {separateArrival && (
            <TripEndField
              id="trip-destination"
              label="Arrivée"
              place={isRoundTrip(trip) ? undefined : trip.destination}
              onChange={(place) => onSave(setDestination(trip, place))}
            />
          )}
        </div>
        <div className="flex items-center gap-2">
          <CheckControl
            id="trip-same-arrival"
            isSelected={!separateArrival}
            onChange={(checked) => {
              setSeparateArrival(!checked);
              if (checked) onSave(setDestination(trip, trip.origin));
            }}
          />
          <Label htmlFor="trip-same-arrival">Arrivée identique au départ</Label>
        </div>
      </div>

      <ConfirmationDialog
        isOpen={droppedDays > 0}
        onOpenChange={(open) => !open && cancelDates()}
        title={`Retirer ${droppedDays > 1 ? `${droppedDays} jours avec des étapes` : 'un jour avec des étapes'} ?`}
        description="Leurs étapes passeront dans « Non planifiées », d'où vous pourrez les replacer."
        confirmLabel="Retirer"
        onConfirm={() => {
          setDroppedDays(0);
          onSave(changeDates(trip, startDate, endDate));
        }}
      />
    </section>
  );
}
