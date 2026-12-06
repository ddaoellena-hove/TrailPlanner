import { Button, Chip, Input, Label, Skeleton, TextArea } from '@heroui/react';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  CalendarPlus,
  Car,
  Footprints,
  Home,
  Info,
  Landmark,
  Mountain,
  Timer,
  TrendingDown,
  WifiOff,
} from 'lucide-react';
import { useMemo } from 'react';
import { StatBadge } from '@/components/StatBadge';
import { useBonusStops } from '@/lib/hooks';
import {
  assembleEscapadeTimeline,
  BONUS_CATEGORY_LABELS,
  DIFFICULTY_LABELS,
  DOG_POLICY_LABELS,
  UNCERTAINTY_LABELS,
} from '../../shared/escapade';
import {
  formatClock,
  formatDuration,
  formatElevationGain,
  formatKm,
  formatMeters,
} from '../../shared/format';
import type {
  BonusStop,
  EscapadeOrigin,
  EscapadeTimelineItem,
  SuggestionResult,
} from '../../shared/schema';

export type EscapadeDraft = {
  id?: string;
  title: string;
  origin: EscapadeOrigin;
  startTime: string;
  suggestion: SuggestionResult;
  bonusStop: BonusStop | null;
  bonusDurationMin: number;
  notes: string;
};

const BONUS_DURATION_CHOICES = [30, 45, 60, 90] as const;

const QUALITY_SCORES: { key: 'scenic' | 'isolation' | 'heritage' | 'novelty'; label: string }[] = [
  { key: 'scenic', label: 'Paysage' },
  { key: 'isolation', label: 'Calme' },
  { key: 'heritage', label: 'Patrimoine' },
  { key: 'novelty', label: 'Nouveauté' },
];

function TrailQualitySection({ suggestion }: { suggestion: SuggestionResult }) {
  const pavedPct = Math.min(100, Math.max(0, Math.round(suggestion.pavedRatio * 100)));
  const naturePct = 100 - pavedPct;

  return (
    <section
      className="grid gap-3 rounded-md border bg-surface-secondary/20 p-3"
      aria-label="Profil & qualités du tracé"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Profil &amp; qualités du tracé</h2>
        {suggestion.elevationLossMeters !== null && (
          <span className="inline-flex items-center gap-1 text-xs text-muted tabular-nums">
            <TrendingDown className="size-3.5 text-tone-ascent" aria-hidden />
            {suggestion.elevationLossMeters.toLocaleString('fr-FR')} m D−
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        {QUALITY_SCORES.map(({ key, label }) => {
          const pct = Math.min(100, Math.max(0, Math.round(suggestion.scores[key] * 100)));
          return (
            <div key={key} className="grid gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">{label}</span>
                <span className="font-medium tabular-nums">{pct} %</span>
              </div>
              <div
                role="meter"
                aria-label={label}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                aria-valuetext={`${pct} %`}
                className="h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary"
              >
                <div
                  className="h-full rounded-full bg-accent transition-[width]"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid gap-1 border-t pt-2">
        <div className="flex items-center justify-between text-xs text-muted">
          <span>
            <strong className="font-medium text-foreground tabular-nums">{pavedPct} % bitume</strong>
            {' · '}
            <span className="tabular-nums">{naturePct} % sentier / nature</span>
          </span>
        </div>
        <div
          className="flex h-2 w-full overflow-hidden rounded-full bg-emerald-600/20"
          aria-label={`Répartition de surface : ${pavedPct} % bitume, ${naturePct} % sentier / nature`}
        >
          <div
            className="h-full bg-emerald-600 dark:bg-emerald-500"
            style={{ width: `${naturePct}%` }}
            title={`Sentier / nature : ${naturePct} %`}
          />
          <div
            className="h-full bg-muted/50"
            style={{ width: `${pavedPct}%` }}
            title={`Bitume : ${pavedPct} %`}
          />
        </div>
      </div>
    </section>
  );
}

function TimelineIcon({ kind }: { kind: EscapadeTimelineItem['kind'] }) {
  switch (kind) {
    case 'origin':
      return <Home className="size-3.5 text-accent" aria-hidden />;
    case 'approach':
    case 'bonus-drive':
    case 'return':
      return <Car className="size-3.5 text-muted" aria-hidden />;
    case 'anchor':
      return <Footprints className="size-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden />;
    case 'bonus-visit':
      return <Landmark className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden />;
  }
}

export function EscapadePreparePanel({
  draft,
  variants,
  isSaving,
  isPreparingOffline,
  onChange,
  onSelectVariant,
  onBack,
  onSave,
  onOpenAddToTrip,
  onPrepareOffline,
}: {
  draft: EscapadeDraft;
  variants: SuggestionResult[];
  isSaving: boolean;
  isPreparingOffline?: boolean;
  onChange: (next: EscapadeDraft) => void;
  onSelectVariant: (variant: SuggestionResult) => void;
  onBack: () => void;
  onSave: () => void;
  onOpenAddToTrip: () => void;
  onPrepareOffline?: () => void;
}) {
  const bonusStops = useBonusStops(draft.suggestion.start, draft.origin.location);

  const assembled = useMemo(
    () =>
      assembleEscapadeTimeline({
        origin: draft.origin,
        startTime: draft.startTime,
        suggestion: draft.suggestion,
        bonusStop: draft.bonusStop,
        bonusDurationMin: draft.bonusDurationMin,
      }),
    [draft],
  );

  // Merge currently selected bonus stop (if loaded from a saved escapade) with live catalog candidates.
  const bonusOptions = useMemo(() => {
    const list = bonusStops.data ?? [];
    if (draft.bonusStop && !list.some((b) => b.placeId === draft.bonusStop?.placeId)) {
      return [draft.bonusStop, ...list];
    }
    return list;
  }, [bonusStops.data, draft.bonusStop]);

  const otherVariants = useMemo(
    () => variants.filter((v) => v.trailId !== draft.suggestion.trailId).slice(0, 4),
    [variants, draft.suggestion.trailId],
  );

  return (
    <div className="grid gap-5 rounded-lg border bg-surface p-4">
      <div className="flex items-center justify-between gap-2 border-b pb-3">
        <Button type="button" variant="ghost" size="sm" onPress={onBack}>
          <ArrowLeft className="size-4" aria-hidden />
          Retour
        </Button>
        <Chip variant="secondary">Préparer l’escapade</Chip>
      </div>

      {/* Titre & résumé de la boucle ancre */}
      <div className="grid gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="escapade-title">Titre de l’escapade</Label>
          <Input
            id="escapade-title"
            value={draft.title}
            onChange={(event) => onChange({ ...draft, title: event.target.value })}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-md bg-surface-secondary/50 px-3 py-2 text-xs">
          <StatBadge icon={Footprints} tone="distance">
            {formatMeters(draft.suggestion.distanceMeters)}
          </StatBadge>
          <StatBadge icon={Mountain} tone="ascent">
            {draft.suggestion.elevationGainMeters !== null
              ? formatElevationGain(draft.suggestion.elevationGainMeters)
              : 'D+ inconnu'}
          </StatBadge>
          <StatBadge icon={Timer} tone="duration">
            {formatDuration(draft.suggestion.estimatedDurationMin)}
          </StatBadge>
          <Chip variant="tertiary" className="text-[11px]">
            {DIFFICULTY_LABELS[draft.suggestion.difficulty]}
          </Chip>
          <Chip variant="tertiary" className="text-[11px]">
            {DOG_POLICY_LABELS[draft.suggestion.dogPolicy]}
          </Chip>
        </div>
      </div>

      {/* Profil & qualités du tracé */}
      <TrailQualitySection suggestion={draft.suggestion} />

      {/* Chronologie porte-à-porte */}
      <section className="grid gap-3" aria-label="Chronologie porte-à-porte">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">Chronologie porte-à-porte</h2>
          <div className="flex items-center gap-2">
            <Label htmlFor="escapade-start-time" className="text-xs text-muted">
              Départ
            </Label>
            <Input
              id="escapade-start-time"
              type="time"
              className="h-8 w-28 text-xs"
              value={draft.startTime}
              onChange={(event) =>
                event.target.value && onChange({ ...draft, startTime: event.target.value })
              }
            />
          </div>
        </div>

        <ol className="grid gap-2 border-l-2 border-surface-secondary pl-3">
          {assembled.timeline.map((item, idx) => (
            <li key={`${item.kind}-${idx}`} className="flex items-start justify-between gap-2 text-xs">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 shrink-0">
                  <TimelineIcon kind={item.kind} />
                </span>
                <div>
                  <p className="font-medium leading-snug">{item.label}</p>
                  <p className="text-muted">
                    {item.durationMin > 0 ? formatDuration(item.durationMin) : 'Point de départ'}
                    {item.distanceKm !== undefined ? ` · ${formatKm(item.distanceKm)}` : ''}
                  </p>
                </div>
              </div>
              <span className="shrink-0 font-mono text-[11px] text-muted tabular-nums">
                {item.durationMin > 0
                  ? `${formatClock(item.startMin)} → ${formatClock(item.endMin)}`
                  : formatClock(item.startMin)}
              </span>
            </li>
          ))}
        </ol>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-surface-secondary/30 px-3 py-2 text-xs">
          <span>
            Route totale :{' '}
            <strong className="font-medium">{formatDuration(assembled.totalDriveMin)}</strong>
          </span>
          <span>
            Durée totale :{' '}
            <strong className="font-medium">{formatDuration(assembled.totalDurationMin)}</strong>
          </span>
        </div>
      </section>

      {/* Étape bonus (< 15 min de détour) */}
      <section className="grid gap-2.5" aria-label="Étape bonus">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Étape bonus (&lt; 15 min de détour)</h2>
          {draft.bonusStop && (
            <div className="flex items-center gap-1">
              {BONUS_DURATION_CHOICES.map((mins) => (
                <Button
                  key={mins}
                  type="button"
                  size="sm"
                  className="h-6 px-2 text-[11px]"
                  variant={draft.bonusDurationMin === mins ? 'secondary' : 'ghost'}
                  onPress={() => onChange({ ...draft, bonusDurationMin: mins })}
                >
                  {mins} min
                </Button>
              ))}
            </div>
          )}
        </div>

        {bonusStops.isPending && <Skeleton className="h-16 w-full" />}

        {!bonusStops.isPending && (
          <div className="grid gap-1.5">
            <button
              type="button"
              onClick={() => onChange({ ...draft, bonusStop: null })}
              className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs transition-colors ${
                draft.bonusStop === null
                  ? 'border-accent bg-accent/5 font-medium'
                  : 'hover:bg-surface-secondary/50'
              }`}
            >
              <span>Aucune étape bonus (retour direct)</span>
              <span className="text-muted">+0 min</span>
            </button>

            {bonusOptions.map((stop) => {
              const selected = draft.bonusStop?.placeId === stop.placeId;
              return (
                <button
                  key={stop.placeId}
                  type="button"
                  onClick={() => onChange({ ...draft, bonusStop: stop })}
                  className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-xs transition-colors ${
                    selected ? 'border-amber-600 bg-amber-500/10' : 'hover:bg-surface-secondary/50'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{stop.name}</p>
                    <p className="text-[11px] text-muted">
                      {BONUS_CATEGORY_LABELS[stop.category]} · à {formatKm(stop.distanceFromTrailKm)} du
                      départ
                    </p>
                  </div>
                  <Chip variant="tertiary" className="shrink-0 tabular-nums text-[11px]">
                    +{stop.detourMin} min
                  </Chip>
                </button>
              );
            })}

            {bonusOptions.length === 0 && (
              <p className="text-xs text-muted">
                Aucune étape bonus cataloguée à moins de 15 min de détour autour de ce départ.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Variantes à proximité */}
      {otherVariants.length > 0 && (
        <section className="grid gap-2" aria-label="Variantes">
          <h2 className="text-sm font-semibold">Variantes de la recherche</h2>
          <div className="flex flex-wrap gap-1.5">
            {otherVariants.map((variant) => (
              <Button
                key={variant.trailId}
                type="button"
                variant="outline"
                size="sm"
                className="h-auto py-1 text-xs"
                onPress={() => onSelectVariant(variant)}
              >
                {variant.name} ({formatMeters(variant.distanceMeters)})
              </Button>
            ))}
          </div>
        </section>
      )}

      {/* Incertitudes & provenance */}
      <section className="grid gap-2 text-xs">
        {draft.suggestion.explanation.uncertainties.length > 0 && (
          <div className="grid gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-amber-900 dark:text-amber-200">
            <p className="flex items-center gap-1.5 font-medium">
              <AlertTriangle className="size-3.5" aria-hidden />
              Points à vérifier sur place
            </p>
            <ul className="grid gap-0.5 pl-5 list-disc">
              {draft.suggestion.explanation.uncertainties.map((code) => (
                <li key={code}>{UNCERTAINTY_LABELS[code]}</li>
              ))}
            </ul>
          </div>
        )}

        <p className="flex items-center gap-1.5 text-[11px] text-muted">
          <Info className="size-3.5 shrink-0" aria-hidden />
          <span>
            Sources : {draft.suggestion.provenance.sources.join(' · ')} (catalogue{' '}
            {draft.suggestion.provenance.snapshotId})
          </span>
        </p>
      </section>

      {/* Notes */}
      <div className="grid gap-1.5">
        <Label htmlFor="escapade-notes" className="text-xs">
          Notes personnelles (facultatif)
        </Label>
        <TextArea
          id="escapade-notes"
          rows={2}
          placeholder="Ex. parking près de l’église, boulangerie sur le retour..."
          value={draft.notes}
          onChange={(event) => onChange({ ...draft, notes: event.target.value })}
        />
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-2 border-t pt-3">
        <Button type="button" className="flex-1" isDisabled={isSaving || !draft.title.trim()} onPress={onSave}>
          <Bookmark className="size-4" aria-hidden />
          {isSaving
            ? 'Enregistrement...'
            : draft.id
              ? 'Mettre à jour l’escapade'
              : 'Enregistrer l’escapade'}
        </Button>
        <Button
          type="button"
          variant="outline"
          isDisabled={isSaving || !draft.title.trim()}
          onPress={onOpenAddToTrip}
        >
          <CalendarPlus className="size-4" aria-hidden />
          Ajouter à un voyage
        </Button>
        {onPrepareOffline && (
          <Button
            type="button"
            variant="outline"
            isDisabled={isSaving || isPreparingOffline || !draft.title.trim()}
            onPress={onPrepareOffline}
            aria-label="Enregistre le GPX dans le stockage hors-ligne du navigateur (OPFS)"
          >
            <WifiOff className="size-4" aria-hidden />
            {isPreparingOffline ? 'Préparation…' : 'Préparer hors-ligne'}
          </Button>
        )}
      </div>
    </div>
  );
}
