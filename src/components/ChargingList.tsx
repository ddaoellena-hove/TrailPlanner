import { Button, Label } from '@heroui/react';
import { buttonVariants } from '@heroui/styles';
import { MessageSquareText, Plus, Star } from 'lucide-react';
import { LabeledSelect } from '@/components/HikeSelects';
import { SwitchControl } from '@/components/ToggleControls';
import { useRankedStations, useSaveSettings, useSettings } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { stationReviewsUrl, toggleFavoriteStation } from '../../shared/charging-networks';
import { formatStation } from '@/lib/stations';
import type { FavoriteStation, Trip } from '../../shared/schema';

const POWER_OPTIONS = { '50': 'Rapides (50 kW et plus)', '22': '22 kW et plus', '0': 'Toutes' };
const LIST_LIMIT = 20;

/** Bornes de la base nationale IRVE et d'Electra, le long des trajets et autour des étapes. */
export function ChargingList({
  trip,
  minKw,
  onMinKwChange,
  onAdd,
}: {
  trip: Trip;
  minKw: number;
  onMinKwChange: (minKw: number) => void;
  onAdd: (station: FavoriteStation) => void;
}) {
  const stations = useRankedStations(trip, minKw);
  const settings = useSettings();
  const save = useSaveSettings();
  const shown = stations.stations.slice(0, LIST_LIMIT);

  return (
    <section className="grid gap-2 border-t pt-3">
      <h3 className="text-sm font-medium">Bornes sur le trajet</h3>
      <LabeledSelect
        id="charging-power"
        label="Puissance"
        value={String(minKw) as keyof typeof POWER_OPTIONS}
        options={POWER_OPTIONS}
        onChange={(value) => onMinKwChange(Number(value))}
      />
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="charging-favorites" className="font-normal">
          Mes réseaux uniquement
        </Label>
        <SwitchControl
          id="charging-favorites"
          isSelected={settings.favoriteNetworksOnly ?? false}
          onChange={(favoriteNetworksOnly) =>
            save.mutate({ ...settings, favoriteNetworksOnly })
          }
        />
      </div>
      {stations.isFetching && !stations.data && (
        <p className="text-sm text-muted">Recherche des bornes…</p>
      )}
      {stations.isError && (
        <p role="alert" className="text-sm text-danger">
          {stations.error.message}
        </p>
      )}
      {stations.data && stations.stations.length === 0 && (
        <p className="text-sm text-muted">
          Aucune borne trouvée. Ajoutez des étapes, baissez la puissance ou élargissez aux autres
          réseaux.
        </p>
      )}
      {stations.data?.incomplete && (
        <p className="text-xs text-muted">
          Le service des bornes est lent : certaines zones n'ont pas répondu, la liste peut être
          partielle.
        </p>
      )}
      {shown.length > 0 && (
        <p className="text-xs text-muted">
          {stations.stations.length} bornes sur la carte : étoiles jaunes pour vos favorites, orange pour vos
          réseaux, vert pour les autres
          {stations.stations.length > LIST_LIMIT && ` · les ${LIST_LIMIT} premières ici`}
        </p>
      )}
      {stations.stations.some(({ id }) => id.startsWith('ocm-')) && (
        <p className="text-xs text-muted">Bornes Electra : Open Charge Map.</p>
      )}
      <ul className="grid gap-2">
        {shown.map((station) => (
          <li key={station.id} className="flex items-start justify-between gap-2 text-sm">
            <div className="min-w-0">
              <p className="flex items-center gap-1 font-medium">
                {station.favorite && (
                  <span
                    className="size-2 shrink-0 rounded-full bg-orange-600"
                    role="img"
                    aria-label="Réseau favori"
                  />
                )}
                <span className="truncate">{station.name}</span>
              </p>
              <p className="text-xs text-muted">{formatStation(station)}</p>
            </div>
            <span className="flex shrink-0 gap-1">
              <a
                className={buttonVariants({ variant: 'ghost', isIconOnly: true, className: 'size-8' })}
                href={stationReviewsUrl(station)}
                target="_blank"
                rel="noreferrer"
                aria-label={`Avis Google Maps de ${station.name}`}
                title="Avis Google Maps"
              >
                <MessageSquareText aria-hidden />
              </a>
              <Button
                variant="ghost"
                isIconOnly
                className="size-8"
                aria-pressed={station.starred}
                aria-label={`${station.name} en favori`}
                onPress={() =>
                  save.mutate({
                    ...settings,
                    favoriteStations: toggleFavoriteStation(
                      settings.favoriteStations ?? [],
                      station,
                    ),
                  })
                }
              >
                <Star
                  className={cn(station.starred && 'fill-yellow-500 text-yellow-500')}
                  aria-hidden
                />
              </Button>
              <Button
                variant="outline"
                isIconOnly
                className="size-8"
                aria-label={`Ajouter ${station.name} au voyage`}
                onPress={() => onAdd(station)}
              >
                <Plus aria-hidden />
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
