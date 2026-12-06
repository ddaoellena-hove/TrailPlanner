import { Button, Chip, Input, Label, Modal, Tabs } from '@heroui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { ModalFrame } from '@/components/ModalFrame';
import { CheckControl } from '@/components/ToggleControls';
import { LabeledSelect } from '@/components/HikeSelects';
import { api } from '@/lib/api';
import { ASSISTANT_LABELS } from '@/lib/labels';
import { BASE_LAYER_LABELS } from '@/lib/map-layers';
import {
  CHARGING_NETWORKS,
  DEFAULT_FAVORITE_NETWORKS,
  NETWORKS_WITHOUT_SOURCE,
} from '../../shared/charging-networks';
import { formatDuration } from '../../shared/format';
import { estimateDurationMin } from '../../shared/gpx';
import type { Health, Settings } from '../../shared/schema';
import { SettingsSchema } from '../../shared/schema';

const PACE_FIELDS = [
  ['flatKmh', 'Allure à plat (km/h)', '0.1'],
  ['ascentMPerH', 'Montée (m/h)', '10'],
  ['descentMPerH', 'Descente (m/h)', '10'],
  ['breakFactor', 'Facteur de pauses', '0.05'],
] as const;

const THRESHOLD_FIELDS = [
  ['maxHikingHoursPerDay', 'Marche max (h/jour)'],
  ['maxElevationGainPerDay', 'D+ max (m/jour)'],
  ['maxDrivingHoursPerDay', 'Route max (h/jour)'],
  ['maxTotalActiveHoursPerDay', 'Marche + route max (h/jour)'],
] as const;

const SERVICE_STATUS: Record<
  Health['ors'],
  { label: string; color: 'success' | 'warning' | 'danger' }
> = {
  configured: { label: 'OK', color: 'success' },
  missing: { label: 'Manquante', color: 'warning' },
  invalid: { label: 'Invalide', color: 'danger' },
};

/** Montant par défaut de l'avertissement de coût de l'assistant. */
export const DEFAULT_ASSISTANT_BUDGET_USD = 1;

function optionalNumber(value: string): number | undefined {
  return value === '' ? undefined : Number(value);
}

export function SettingsDialog({ settings, onClose }: { settings: Settings; onClose: () => void }) {
  const queryClient = useQueryClient();
  const health = useQuery({ queryKey: ['health'], queryFn: api.getHealth });
  const [draft, setDraft] = useState(settings);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: api.saveSettings,
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      onClose();
    },
    onError: (cause) => setError(cause.message),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const parsed = SettingsSchema.safeParse(draft);
    if (!parsed.success) {
      setError('Vérifiez les valeurs : le rythme doit être supérieur à zéro.');
      return;
    }
    save.mutate(parsed.data);
  };

  const favorites = draft.favoriteNetworks ?? DEFAULT_FAVORITE_NETWORKS;

  const example = estimateDurationMin(10, 800, 800, draft.pace);
  const preview = Number.isFinite(example) ? formatDuration(Math.round(example / 5) * 5) : '–';

  return (
    <ModalFrame
      isOpen
      onOpenChange={(open) => !open && onClose()}
      title="Réglages"
      description="Modifier le rythme recalcule les durées de toutes les randos."
    >
      <form onSubmit={submit} className="grid gap-5">
        <Tabs defaultSelectedKey="pace">
          <Tabs.ListContainer>
            <Tabs.List aria-label="Catégories de réglages">
              <Tabs.Tab id="pace">
                Marche & seuils
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="map">
                Carte
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="vehicle">
                Véhicule
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="integrations">
                Intégrations
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>

          <Tabs.Panel id="pace" className="grid gap-5 pt-2">
            <section className="grid gap-3">
              <h3 className="text-sm font-medium">Rythme de marche</h3>
              <div className="grid grid-cols-2 gap-3">
                {PACE_FIELDS.map(([key, label, step]) => (
                  <div key={key} className="grid gap-1.5">
                    <Label htmlFor={`pace-${key}`}>{label}</Label>
                    <Input
                      id={`pace-${key}`}
                      type="number"
                      min={0}
                      step={step}
                      value={draft.pace[key]}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          pace: { ...draft.pace, [key]: Number(event.target.value) },
                        })
                      }
                    />
                  </div>
                ))}
              </div>
              <p className="text-sm text-muted tabular-nums">
                Boucle 10 km, +800 m / −800 m → ≈ {preview}
              </p>
            </section>

            <section className="grid gap-1.5">
              <Label htmlFor="day-start">Heure de départ type</Label>
              <Input
                id="day-start"
                type="time"
                className="w-32"
                value={draft.dayStartTime}
                onChange={(event) => setDraft({ ...draft, dayStartTime: event.target.value })}
              />
            </section>

            <section className="grid gap-3">
              <div>
                <h3 className="text-sm font-medium">Seuils</h3>
                <p className="text-sm text-muted">
                  Aucune alerte tant qu'un seuil n'est pas défini.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {THRESHOLD_FIELDS.map(([key, label]) => (
                  <div key={key} className="grid gap-1.5">
                    <Label htmlFor={`threshold-${key}`}>{label}</Label>
                    <Input
                      id={`threshold-${key}`}
                      type="number"
                      min={0}
                      step="any"
                      value={draft.thresholds[key] ?? ''}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          thresholds: {
                            ...draft.thresholds,
                            [key]: optionalNumber(event.target.value),
                          },
                        })
                      }
                    />
                  </div>
                ))}
                <div className="grid gap-1.5">
                  <Label htmlFor="threshold-end">Fin de journée au plus tard</Label>
                  <Input
                    id="threshold-end"
                    type="time"
                    value={draft.thresholds.latestEndTime ?? ''}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        thresholds: {
                          ...draft.thresholds,
                          latestEndTime: event.target.value || undefined,
                        },
                      })
                    }
                  />
                </div>
              </div>
            </section>
          </Tabs.Panel>

          <Tabs.Panel id="map" className="grid gap-4 pt-2">
            <LabeledSelect
              id="map-base"
              label="Fond de carte"
              value={draft.mapBaseLayer}
              options={BASE_LAYER_LABELS}
              onChange={(mapBaseLayer) => setDraft({ ...draft, mapBaseLayer })}
            />
          </Tabs.Panel>

          <Tabs.Panel id="vehicle" className="grid gap-4 pt-2">
            <section className="grid gap-2">
              <h3 className="text-sm font-medium">Réseaux de recharge favoris</h3>
              <div className="grid grid-cols-2 gap-2">
                {CHARGING_NETWORKS.map(({ id, label }) => (
                  <div key={id} className="flex items-center gap-2">
                    <CheckControl
                      id={`network-${id}`}
                      isSelected={favorites.includes(id)}
                      onChange={(checked) =>
                        setDraft({
                          ...draft,
                          favoriteNetworks:
                            checked
                              ? [...favorites, id]
                              : favorites.filter((network) => network !== id),
                        })
                      }
                    />
                    <Label htmlFor={`network-${id}`} className="font-normal">
                      {label}
                    </Label>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted">
                {NETWORKS_WITHOUT_SOURCE.join(' et ')} n'a pas de source automatique : ajoutez ses
                bornes par lien Google Maps. Electra demande OPENCHARGEMAP_API_KEY.
              </p>
            </section>
          </Tabs.Panel>

          <Tabs.Panel id="integrations" className="grid gap-5 pt-2">
            {health.data && health.data.assistantProviders.length > 1 && (
              <LabeledSelect<string>
                id="assistant-provider"
                label="Modèle de l'assistant"
                value={draft.assistantProvider ?? health.data.assistantProviders[0]!}
                options={Object.fromEntries(
                  health.data.assistantProviders.map((id) => [id, ASSISTANT_LABELS[id].name]),
                )}
                onChange={(value) =>
                  setDraft({
                    ...draft,
                    assistantProvider: health.data?.assistantProviders.find((id) => id === value),
                  })
                }
              />
            )}

            <section className="grid gap-1.5">
              <Label htmlFor="assistant-budget">Prévenir au-delà de ($ par conversation)</Label>
              <Input
                id="assistant-budget"
                type="number"
                min={0}
                step="0.5"
                className="w-32"
                placeholder={String(DEFAULT_ASSISTANT_BUDGET_USD)}
                value={draft.assistantBudgetUsd ?? ''}
                onChange={(event) =>
                  setDraft({ ...draft, assistantBudgetUsd: optionalNumber(event.target.value) })
                }
              />
            </section>

            <section className="grid gap-1.5">
              <Label htmlFor="obsidian-vault">Dossier du vault Obsidian</Label>
              <Input
                id="obsidian-vault"
                placeholder="/Users/…/Documents/Obsidian Vault"
                value={draft.obsidianVaultDir ?? ''}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    obsidianVaultDir: event.target.value.trim() || undefined,
                  })
                }
              />
              <p className="text-xs text-muted">
                Chemin complet du vault. Utilisé pour exporter les carnets dans{' '}
                <code>Projects/</code> et les sorties dans <code>Sport/</code>.
              </p>
            </section>

            {health.data && (
              <section className="grid gap-2">
                <h3 className="text-sm font-medium">Services</h3>
                <ul className="grid gap-1.5 text-sm">
                  {(
                    [
                      ['OpenRouteService', health.data.ors],
                      ['Obsidian', health.data.obsidian],
                      ['Assistant', health.data.assistant],
                    ] as const
                  ).map(([name, state]) => {
                    const status = SERVICE_STATUS[state];
                    return (
                      <li key={name} className="flex items-center justify-between gap-2">
                        <span className="text-muted">{name}</span>
                        <Chip size="sm" variant="soft" color={status.color}>
                          {status.label}
                        </Chip>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </Tabs.Panel>
        </Tabs>

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        <Modal.Footer>
          <Button type="button" variant="outline" onPress={onClose}>
            Annuler
          </Button>
          <Button type="submit" isDisabled={save.isPending}>
            Enregistrer
          </Button>
        </Modal.Footer>
      </form>
    </ModalFrame>
  );
}
