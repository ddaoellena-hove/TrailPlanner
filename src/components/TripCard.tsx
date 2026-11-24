import { Button, Card, Chip, Dropdown, toast } from '@heroui/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, EllipsisVertical, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { api } from '@/lib/api';
import {
  formatDateRange,
  formatDayCount,
  formatElevationGain,
  formatKm,
} from '../../shared/format';
import type { TripSummary } from '../../shared/schema';

export function TripCard({ trip }: { trip: TripSummary }) {
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const refreshTrips = () => queryClient.invalidateQueries({ queryKey: ['trips'] });

  const duplicateTrip = useMutation({
    mutationFn: () => api.duplicateTrip(trip.slug),
    onSuccess: refreshTrips,
    onError: (error) => toast.danger(`Duplication impossible : ${error.message}`),
  });

  const deleteTrip = useMutation({
    mutationFn: () => api.deleteTrip(trip.slug),
    onSuccess: refreshTrips,
    onError: (error) => toast.danger(`Suppression impossible : ${error.message}`),
  });

  return (
    <Card className="border transition-colors hover:border-accent/50">
      <Card.Header className="flex flex-row items-start justify-between gap-2">
        <Card.Title className="text-base leading-snug">
          <Link to={`/voyages/${trip.slug}`} className="after:absolute after:inset-0">
            {trip.name}
          </Link>
        </Card.Title>
        <Dropdown>
          <Button
            variant="ghost"
            isIconOnly
            className="relative z-10 -mt-1 -mr-2 size-8"
            aria-label={`Actions pour ${trip.name}`}
          >
            <EllipsisVertical aria-hidden />
          </Button>
          <Dropdown.Popover placement="bottom end">
            <Dropdown.Menu>
              <Dropdown.Item id="duplicate" textValue="Dupliquer" onAction={() => duplicateTrip.mutate()}>
                <Copy aria-hidden />
                Dupliquer
              </Dropdown.Item>
              <Dropdown.Item
                id="delete"
                textValue="Supprimer"
                variant="danger"
                onAction={() => setConfirmingDelete(true)}
              >
                <Trash2 aria-hidden />
                Supprimer
              </Dropdown.Item>
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      </Card.Header>
      <Card.Content className="grid gap-3 text-sm">
        <p className="text-muted">
          {formatDateRange(trip.startDate, trip.endDate)} · {formatDayCount(trip.dayCount)}
        </p>
        <p className="font-mono">
          {formatKm(trip.totalKm)} · {formatElevationGain(trip.totalElevationGainM)}
        </p>
        <div>
          <Chip variant={trip.lastExportAt ? 'secondary' : 'tertiary'}>
            {trip.lastExportAt
              ? `Exporté le ${formatDateRange(trip.lastExportAt.slice(0, 10), trip.lastExportAt.slice(0, 10))}`
              : 'Non exporté'}
          </Chip>
        </div>
      </Card.Content>

      <ConfirmationDialog
        isOpen={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={`Supprimer « ${trip.name} » ?`}
        description="Le voyage est déplacé dans la corbeille (trips/.trash) avec ses fichiers GPX."
        confirmLabel="Supprimer"
        onConfirm={() => {
          setConfirmingDelete(false);
          deleteTrip.mutate();
        }}
      />
    </Card>
  );
}
