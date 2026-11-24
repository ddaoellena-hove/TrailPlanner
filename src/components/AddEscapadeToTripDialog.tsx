import { Button, Modal, toast } from '@heroui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ModalFrame } from '@/components/ModalFrame';
import { SelectField } from '@/components/SelectField';
import { api } from '@/lib/api';
import { formatDateRange } from '../../shared/format';

export function AddEscapadeToTripDialog({
  open,
  escapadeTitle,
  hasBonusStop,
  ensureSaved,
  onClose,
}: {
  open: boolean;
  escapadeTitle: string;
  hasBonusStop: boolean;
  /** Enregistre l'escapade si elle ne l'est pas encore, puis retourne son identifiant. */
  ensureSaved: () => Promise<string>;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const trips = useQuery({
    queryKey: ['trips'],
    queryFn: api.listTrips,
    enabled: open,
  });

  const [selectedSlug, setSelectedSlug] = useState<string>('');
  const [selectedDay, setSelectedDay] = useState<string>('1');

  const activeTripSummary = trips.data?.find((t) => t.slug === selectedSlug) ?? trips.data?.[0];
  const effectiveSlug = activeTripSummary?.slug ?? '';
  const dayCount = activeTripSummary?.dayCount ?? 1;
  const effectiveDay = String(Math.min(dayCount, Math.max(1, Number(selectedDay) || 1)));

  const addMutation = useMutation({
    mutationFn: async () => {
      if (!effectiveSlug) throw new Error('Aucun voyage sélectionné');
      const escapadeId = await ensureSaved();
      return api.addEscapadeToTrip(escapadeId, {
        tripSlug: effectiveSlug,
        dayIndex: Number(effectiveDay),
      });
    },
    onSuccess: ({ trip }) => {
      void queryClient.invalidateQueries({ queryKey: ['trips'] });
      void queryClient.invalidateQueries({ queryKey: ['trip', trip.slug] });
      void queryClient.invalidateQueries({ queryKey: ['library'] });
      toast.success(`Ajoutée au voyage « ${trip.name} »`, {
        actionProps: {
          children: 'Ouvrir le voyage',
          onPress: () => void navigate(`/voyages/${trip.slug}`),
        },
      });
      onClose();
    },
    onError: (error) => {
      toast.danger(`Impossible d’ajouter au voyage : ${error.message}`);
    },
  });

  return (
    <ModalFrame
      isOpen={open}
      onOpenChange={(next) => !next && onClose()}
      title="Ajouter à un voyage"
      description={
        <>
          La boucle GPX de « {escapadeTitle} »
          {hasBonusStop ? ' et son étape bonus' : ''} seront ajoutées au jour choisi (et copiées
          dans votre bibliothèque « Mes randos »).
        </>
      }
    >
      {trips.isPending && (
        <p className="text-sm text-muted">Chargement de vos voyages...</p>
      )}

      {trips.isSuccess && trips.data.length === 0 && (
        <div className="grid gap-3 rounded-md border border-dashed p-4 text-sm">
          <p className="text-muted">
            Vous n’avez pas encore de voyage. Créez-en un sur la page d’accueil, puis revenez
            depuis « Mes escapades ».
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onPress={() => {
              onClose();
              void navigate('/');
            }}
          >
            <ExternalLink className="size-4" aria-hidden />
            Aller à « Mes voyages »
          </Button>
        </div>
      )}

      {trips.isSuccess && trips.data.length > 0 && (
        <div className="grid gap-4 py-2">
          <SelectField
            id="trip-select"
            label="Voyage"
            value={effectiveSlug || null}
            placeholder="Choisir un voyage"
            options={trips.data.map(({ slug, name, startDate, endDate }) => ({
              id: slug,
              label: `${name} (${formatDateRange(startDate, endDate)})`,
            }))}
            onChange={(slug) => {
              setSelectedSlug(slug);
              setSelectedDay('1');
            }}
          />
          <SelectField
            id="day-select"
            label="Jour du voyage"
            value={effectiveDay}
            options={Array.from({ length: dayCount }, (_, i) => ({
              id: String(i + 1),
              label: `Jour ${i + 1}`,
            }))}
            onChange={setSelectedDay}
          />
        </div>
      )}

      <Modal.Footer>
        <Button type="button" variant="ghost" onPress={onClose}>
          Annuler
        </Button>
        <Button
          type="button"
          isDisabled={!effectiveSlug || addMutation.isPending}
          onPress={() => addMutation.mutate()}
        >
          <CalendarPlus className="size-4" aria-hidden />
          {addMutation.isPending ? 'Ajout...' : 'Ajouter au voyage'}
        </Button>
      </Modal.Footer>
    </ModalFrame>
  );
}
