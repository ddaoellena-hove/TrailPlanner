import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Compass, Landmark, Link2, Link2Off } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { LabeledSelect } from '@/components/HikeSelects';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useEscapadeSuggestions } from '@/lib/hooks';
import {
  formatDuration,
  formatElevationGain,
  formatMeters,
  formatSeconds,
} from '../../shared/format';
import type { Activity, Escapade } from '../../shared/schema';

const NONE = 'none';

function EscapadeComparison({ activity, escapade }: { activity: Activity; escapade: Escapade }) {
  const { suggestion } = escapade;
  const rows: [string, string, string][] = [
    ['Distance', formatMeters(suggestion.distanceMeters), formatMeters(activity.distanceMeters)],
    [
      'Dénivelé positif',
      suggestion.elevationGainMeters === null
        ? 'inconnu'
        : formatElevationGain(suggestion.elevationGainMeters),
      activity.elevationGainMeters === null
        ? 'inconnu'
        : formatElevationGain(activity.elevationGainMeters),
    ],
    [
      'Durée',
      `${formatDuration(suggestion.estimatedDurationMin)} (estimée)`,
      activity.durationSeconds === null
        ? 'inconnue'
        : `${formatSeconds(activity.durationSeconds)} (pauses comprises)`,
    ],
  ];
  return (
    <table className="w-full text-sm tabular-nums">
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          <th className="py-1 font-normal" />
          <th className="py-1 font-normal">Prévu</th>
          <th className="py-1 font-normal">Réalisé</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, planned, done]) => (
          <tr key={label} className="border-t">
            <td className="py-1 text-muted-foreground">{label}</td>
            <td className="py-1">{planned}</td>
            <td className="py-1">{done}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Lien manuel entre une sortie enregistrée du Journal et une escapade sauvegardée.
 * Les propositions ne lient rien d'elles-mêmes : il faut cliquer sur « Lier ».
 */
export function EscapadeLinkSection({
  activity,
  escapades,
}: {
  activity: Activity;
  escapades: Escapade[];
}) {
  const queryClient = useQueryClient();
  const suggestions = useEscapadeSuggestions(activity.id, activity.linkedEscapadeId ?? null);
  const [choice, setChoice] = useState(NONE);

  const link = useMutation({
    mutationFn: (escapadeId: string | null) => api.linkActivityEscapade(activity.id, escapadeId),
    onSuccess: async (updated) => {
      setChoice(NONE);
      await queryClient.invalidateQueries({ queryKey: ['activities'] });
      toast.success(updated.linkedEscapadeId ? 'Sortie liée à l’escapade' : 'Lien escapade retiré');
    },
    onError: (error) => toast.error(`Lien escapade non enregistré : ${error.message}`),
  });

  const linked = activity.linkedEscapadeId
    ? escapades.find(({ id }) => id === activity.linkedEscapadeId)
    : undefined;

  if (activity.linkedEscapadeId) {
    return (
      <section aria-label="Escapade prévue" className="grid gap-3 rounded-lg border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-medium">
            <Compass className="size-4 text-muted-foreground" aria-hidden />
            {linked ? `Escapade : ${linked.title}` : 'Escapade supprimée'}
          </h3>
          <Button
            size="sm"
            variant="ghost"
            disabled={link.isPending}
            onClick={() => link.mutate(null)}
          >
            <Link2Off aria-hidden />
            Retirer le lien
          </Button>
        </div>

        {linked && <EscapadeComparison activity={activity} escapade={linked} />}

        {linked?.bonusStop && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Landmark className="size-3.5 shrink-0 text-amber-600" aria-hidden />
            Étape bonus prévue : <span className="font-medium text-foreground">{linked.bonusStop.name}</span>
          </p>
        )}

        {linked && (
          <p className="text-xs text-muted-foreground">
            Cette sortie alimente votre suivi de rythme et la nouveauté dans « Découvrir ».
          </p>
        )}
      </section>
    );
  }

  const suggested = (suggestions.data ?? []).flatMap(({ escapadeId, share }) => {
    const escapade = escapades.find(({ id }) => id === escapadeId);
    return escapade ? [{ escapade, share }] : [];
  });

  const options = Object.fromEntries([
    [NONE, escapades.length > 0 ? 'Choisir une escapade…' : 'Aucune escapade enregistrée'],
    ...escapades.map(({ id, title }) => [id, title]),
  ]) as Record<string, string>;

  return (
    <section aria-label="Escapade prévue" className="grid gap-3 rounded-lg border p-3">
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <Compass className="size-4 text-muted-foreground" aria-hidden />
        Escapade prévue
      </h3>
      <p className="text-xs text-muted-foreground">
        Facultatif : liez la sortie à une escapade enregistrée pour comparer le prévu et le
        réalisé, ajuster votre rythme et marquer la boucle comme parcourue.
      </p>

      {suggested.length > 0 && (
        <ul className="grid gap-1.5">
          {suggested.map(({ escapade, share }) => (
            <li
              key={escapade.id}
              className="flex flex-wrap items-center justify-between gap-2 text-sm"
            >
              <span>
                Correspond probablement à <span className="font-medium">« {escapade.title} »</span>{' '}
                <span className="text-xs text-muted-foreground">
                  ({Math.round(share * 100)} % de trace commune)
                </span>
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={link.isPending}
                onClick={() => link.mutate(escapade.id)}
              >
                <Link2 aria-hidden />
                Lier
              </Button>
            </li>
          ))}
        </ul>
      )}

      {escapades.length > 0 && (
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <LabeledSelect
              id={`escapade-${activity.id}`}
              label="Lier à une escapade"
              value={choice}
              options={options}
              onChange={setChoice}
            />
          </div>
          <Button
            variant="outline"
            disabled={choice === NONE || link.isPending}
            onClick={() => link.mutate(choice)}
          >
            Lier
          </Button>
        </div>
      )}
    </section>
  );
}
