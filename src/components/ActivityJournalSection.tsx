import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MessageSquareText } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { RatingStars } from '@/components/RatingStars';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import type { Activity } from '../../shared/schema';

/** Note (1–5 ★) et commentaire personnel d'une sortie du Journal. */
export function ActivityJournalSection({ activity }: { activity: Activity }) {
  const queryClient = useQueryClient();
  const [notes, setNotes] = useState(activity.notes ?? '');
  const savedNotes = activity.notes ?? '';
  const dirty = notes.trim() !== savedNotes.trim();

  const save = useMutation({
    mutationFn: (payload: { rating: number | null; notes: string | null }) =>
      api.updateActivityJournal(activity.id, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['activities'] });
      toast.success('Journal mis à jour');
    },
    onError: (error) => toast.error(`Journal non enregistré : ${error.message}`),
  });

  const handleRating = (nextRating: number | undefined) => {
    save.mutate({
      rating: nextRating ?? null,
      notes: notes.trim() || null,
    });
  };

  const handleSaveNotes = () => {
    if (!dirty) return;
    save.mutate({
      rating: activity.rating ?? null,
      notes: notes.trim() || null,
    });
  };

  return (
    <section aria-label="Note et commentaire" className="grid gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <MessageSquareText className="size-4 text-muted-foreground" aria-hidden />
          Note & commentaire
        </h3>
        <RatingStars value={activity.rating ?? undefined} onChange={handleRating} />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor={`journal-notes-${activity.id}`} className="text-xs text-muted-foreground">
          Ressenti, état des chemins, météo sur place…
        </Label>
        <Textarea
          id={`journal-notes-${activity.id}`}
          rows={3}
          placeholder="Ex. sentier agréable en sous-bois, point de vue superbe, chien à l’aise…"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          onBlur={handleSaveNotes}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-muted-foreground">
          Une note de 1–2 ★ écarte la boucle dans « Découvrir » ; 4–5 ★ la garde en coup de cœur.
        </p>
        {dirty && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={save.isPending}
            onClick={handleSaveNotes}
          >
            Enregistrer
          </Button>
        )}
      </div>
    </section>
  );
}
