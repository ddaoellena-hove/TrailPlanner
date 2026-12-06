import { Button, Label, Popover } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { Layers } from 'lucide-react';
import { useState } from 'react';
import { LabeledSelect } from '@/components/HikeSelects';
import { RangeSlider } from '@/components/RangeSlider';
import { SwitchControl } from '@/components/ToggleControls';
import { useSaveSettings } from '@/lib/hooks';
import { BASE_LAYER_LABELS, mapViewOf, OVERLAYS, TRIP_LAYERS } from '@/lib/map-layers';
import type { Settings } from '../../shared/schema';

function toggled(list: string[], id: string, present: boolean): string[] {
  return present ? [...list.filter((item) => item !== id), id] : list.filter((item) => item !== id);
}

function LayerSwitch({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
      <SwitchControl id={id} isSelected={checked} onChange={onChange} />
    </div>
  );
}

/** Personnalisation de la carte : s'applique tout de suite et reste d'un voyage à l'autre. */
export function LayersMenu({
  settings,
  showTripLayers = true,
  placement = 'bottom end',
}: {
  settings: Settings;
  showTripLayers?: boolean;
  placement?: 'bottom start' | 'bottom end';
}) {
  const view = mapViewOf(settings);
  const [opacity, setOpacity] = useState<number | null>(null);
  const save = useSaveSettings();
  const queryClient = useQueryClient();

  const update = (changes: (current: ReturnType<typeof mapViewOf>) => Partial<Settings>) => {
    const current = queryClient.getQueryData<Settings>(['settings']) ?? settings;
    save.mutate({ ...current, ...changes(mapViewOf(current)) });
  };
  const shownOpacity = opacity ?? view.baseOpacity;

  return (
    <Popover>
      <Button size="sm" variant="outline">
        <Layers aria-hidden />
        Couches
      </Button>
      <Popover.Content placement={placement} className="w-80">
        <Popover.Dialog aria-label="Couches de la carte" className="grid gap-4">
          <div className="grid gap-3">
            <LabeledSelect
              id="map-base-layer"
              label="Fond de carte"
              value={settings.mapBaseLayer}
              options={BASE_LAYER_LABELS}
              onChange={(mapBaseLayer) => update(() => ({ mapBaseLayer }))}
            />
            <RangeSlider
              label="Atténuer le fond"
              output={`${Math.round(shownOpacity * 100)} %`}
              minValue={0.1}
              maxValue={1}
              step={0.05}
              value={shownOpacity}
              onChange={setOpacity}
              onChangeEnd={(value) => {
                setOpacity(null);
                if (value !== view.baseOpacity) update(() => ({ mapBaseOpacity: value }));
              }}
            />
          </div>

          <section className="grid gap-2 border-t pt-3">
            <h3 className="text-sm font-medium">Terrain</h3>
            {OVERLAYS.map(({ id, label }) => (
              <LayerSwitch
                key={id}
                id={`overlay-${id}`}
                label={label}
                checked={view.overlays.includes(id)}
                onChange={(checked) =>
                  update(({ overlays }) => ({ mapOverlays: toggled(overlays, id, checked) }))
                }
              />
            ))}
          </section>

          {showTripLayers && (
            <section className="grid gap-2 border-t pt-3">
              <h3 className="text-sm font-medium">Voyage</h3>
              {TRIP_LAYERS.map(({ id, label }) => (
                <LayerSwitch
                  key={id}
                  id={`trip-layer-${id}`}
                  label={label}
                  checked={!view.hidden.includes(id)}
                  onChange={(checked) =>
                    update(({ hidden }) => ({ mapHiddenLayers: toggled(hidden, id, !checked) }))
                  }
                />
              ))}
            </section>
          )}

          <Button
            variant="ghost"
            size="sm"
            onPress={() =>
              update(() => ({
                mapBaseLayer: 'ign-plan',
                mapBaseOpacity: undefined,
                mapOverlays: undefined,
                ...(showTripLayers ? { mapHiddenLayers: undefined } : {}),
              }))
            }
          >
            Réinitialiser la carte
          </Button>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
