import { Button, Input, Label, Tooltip, toast } from '@heroui/react';
import { ChevronDown, ChevronUp, LocateFixed, MapPin, Search, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { AddressField } from '@/components/AddressField';
import { RangeSlider } from '@/components/RangeSlider';
import { SwitchControl } from '@/components/ToggleControls';
import type { DiscoveryIntent, EscapadeOrigin } from '../../shared/schema';

export type DiscoverFilterState = {
  origin: EscapadeOrigin;
  maxDriveMin: number;
  minDistanceKm: number;
  maxDistanceKm: number;
  maxElevationGainM: number | null;
  maxPavedPercent: number | null;
  withDog: boolean;
  loopsOnly: boolean;
  intent: DiscoveryIntent;
};

export const ORIGIN_PRESETS: EscapadeOrigin[] = [
  { name: 'Rouen', location: { lat: 49.4431, lng: 1.0993 } },
  { name: 'Le Havre', location: { lat: 49.4944, lng: 0.1079 } },
  { name: 'Évreux', location: { lat: 49.027, lng: 1.1514 } },
];

const INTENT_ITEMS: { key: keyof DiscoveryIntent; label: string }[] = [
  { key: 'scenic', label: 'Paysage' },
  { key: 'isolation', label: 'Calme' },
  { key: 'heritage', label: 'Patrimoine' },
  { key: 'novelty', label: 'Nouveauté' },
];

export function DiscoverFilters({
  value,
  pickOriginMode,
  isSearching,
  onChange,
  onTogglePickOrigin,
  onSearch,
  onSurprise,
}: {
  value: DiscoverFilterState;
  pickOriginMode: boolean;
  isSearching: boolean;
  onChange: (next: DiscoverFilterState) => void;
  onTogglePickOrigin: () => void;
  onSearch: () => void;
  onSurprise: () => void;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [locating, setLocating] = useState(false);

  const handleLocateMe = () => {
    if (!('geolocation' in navigator)) {
      toast.danger('Géolocalisation non prise en charge par votre navigateur.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onChange({
          ...value,
          origin: {
            name: 'Ma position',
            location: { lat: pos.coords.latitude, lng: pos.coords.longitude },
          },
        });
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          toast.danger('Accès à votre position refusé. Vérifiez les autorisations de votre navigateur.');
        } else if (err.code === err.TIMEOUT) {
          toast.danger('Délai dépassé lors de la récupération de votre position.');
        } else {
          toast.danger('Impossible de déterminer votre position actuelle.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  return (
    <div className="grid gap-4 rounded-lg border bg-surface p-4">
      <div className="grid gap-2">
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <AddressField
              key={`${value.origin.name}-${value.origin.location.lat.toFixed(3)}-${value.origin.location.lng.toFixed(3)}`}
              id="discover-origin"
              label="Point de départ"
              initialValue={value.origin.name}
              placeholder="Ville ou adresse en France..."
              onType={() => undefined}
              onSelect={(result) =>
                onChange({
                  ...value,
                  origin: { name: result.label, location: result.location },
                })
              }
            />
          </div>
          <Tooltip>
            <Button
              type="button"
              variant={pickOriginMode ? 'primary' : 'outline'}
              isIconOnly
              aria-label="Choisir le départ sur la carte"
              onPress={onTogglePickOrigin}
            >
              <MapPin className="size-4" aria-hidden />
            </Button>
            <Tooltip.Content>Choisir le départ sur la carte</Tooltip.Content>
          </Tooltip>
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Points de départ rapides"
        >
          {ORIGIN_PRESETS.map((preset) => {
            const isSelected =
              value.origin.name === preset.name &&
              Math.abs(value.origin.location.lat - preset.location.lat) < 0.001 &&
              Math.abs(value.origin.location.lng - preset.location.lng) < 0.001;
            return (
              <Button
                key={preset.name}
                type="button"
                size="sm"
                variant={isSelected ? 'secondary' : 'outline'}
                className="h-7 px-2.5 text-xs"
                aria-pressed={isSelected}
                onPress={() => onChange({ ...value, origin: preset })}
              >
                {preset.name}
              </Button>
            );
          })}
          <Button
            type="button"
            size="sm"
            variant={value.origin.name === 'Ma position' ? 'secondary' : 'outline'}
            className="h-7 px-2.5 text-xs"
            isDisabled={locating}
            onPress={handleLocateMe}
          >
            <LocateFixed className="size-3.5" aria-hidden />
            {locating ? 'Localisation…' : 'Ma position'}
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <RangeSlider
          label="Route max"
          output={`${value.maxDriveMin} min`}
          minValue={15}
          maxValue={120}
          step={5}
          value={value.maxDriveMin}
          onChange={(maxDriveMin) => onChange({ ...value, maxDriveMin })}
        />

        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-1">
            <Label htmlFor="discover-min-km" className="text-xs">
              Distance min (km)
            </Label>
            <Input
              id="discover-min-km"
              type="number"
              min={1}
              max={60}
              step={1}
              value={value.minDistanceKm}
              onChange={(event) => {
                const min = Math.max(1, Number(event.target.value) || 1);
                onChange({
                  ...value,
                  minDistanceKm: min,
                  maxDistanceKm: Math.max(min, value.maxDistanceKm),
                });
              }}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="discover-max-km" className="text-xs">
              Distance max (km)
            </Label>
            <Input
              id="discover-max-km"
              type="number"
              min={1}
              max={80}
              step={1}
              value={value.maxDistanceKm}
              onChange={(event) => {
                const max = Math.max(value.minDistanceKm, Number(event.target.value) || value.minDistanceKm);
                onChange({ ...value, maxDistanceKm: max });
              }}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <SwitchControl
          isSelected={value.withDog}
          onChange={(checked) => onChange({ ...value, withDog: checked })}
        >
          Avec chien
        </SwitchControl>

        <SwitchControl
          isSelected={value.loopsOnly}
          onChange={(checked) => onChange({ ...value, loopsOnly: checked })}
        >
          Boucles uniquement
        </SwitchControl>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onPress={() => setAdvancedOpen((open) => !open)}
        >
          Envies & limites
          {advancedOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </Button>
      </div>

      {advancedOpen && (
        <div className="grid gap-3 border-t pt-3">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {INTENT_ITEMS.map(({ key, label }) => (
              <RangeSlider
                key={key}
                label={label}
                output={`${Math.round(value.intent[key] * 100)} %`}
                minValue={0}
                maxValue={100}
                step={10}
                value={Math.round(value.intent[key] * 100)}
                onChange={(pct) =>
                  onChange({
                    ...value,
                    intent: { ...value.intent, [key]: pct / 100 },
                  })
                }
              />
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="grid gap-1">
              <Label htmlFor="discover-max-gain" className="text-xs">
                D+ max (m)
              </Label>
              <Input
                id="discover-max-gain"
                type="number"
                min={50}
                max={3000}
                step={50}
                placeholder="Sans limite"
                value={value.maxElevationGainM ?? ''}
                onChange={(event) => {
                  const raw = event.target.value.trim();
                  onChange({
                    ...value,
                    maxElevationGainM: raw === '' ? null : Math.max(0, Number(raw) || 0),
                  });
                }}
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="discover-max-paved" className="text-xs">
                Bitume max (%)
              </Label>
              <Input
                id="discover-max-paved"
                type="number"
                min={0}
                max={100}
                step={5}
                placeholder="Sans limite"
                value={value.maxPavedPercent ?? ''}
                onChange={(event) => {
                  const raw = event.target.value.trim();
                  onChange({
                    ...value,
                    maxPavedPercent:
                      raw === '' ? null : Math.min(100, Math.max(0, Number(raw) || 0)),
                  });
                }}
              />
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" className="flex-1" isDisabled={isSearching} onPress={onSearch}>
          <Search className="size-4" aria-hidden />
          {isSearching ? 'Recherche...' : 'Explorer'}
        </Button>
        <Button
          type="button"
          variant="outline"
          isDisabled={isSearching}
          onPress={onSurprise}
        >
          <Sparkles className="size-4" aria-hidden />
          Surprenez-moi
        </Button>
      </div>
    </div>
  );
}
