import { Button, Modal, toast } from '@heroui/react';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { ModalFrame } from '@/components/ModalFrame';
import { CheckControl } from '@/components/ToggleControls';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { formatDay } from '../../shared/format';
import type { Trip } from '../../shared/schema';

export function GpxExportDialog({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const [selectedDay, setSelectedDay] = useState<number | 'all'>('all');
  const [includeBackups, setIncludeBackups] = useState(false);
  const [includeDrives, setIncludeDrives] = useState(false);
  const [pending, setPending] = useState(false);

  const exportGpx = async () => {
    setPending(true);
    try {
      await api.downloadTripGpx(trip.slug, {
        dayIndex: selectedDay === 'all' ? undefined : selectedDay,
        includeBackups,
        includeDrives,
      });
      toast.success(
        selectedDay === 'all' ? 'GPX du voyage téléchargé' : `GPX du jour J${selectedDay} téléchargé`,
      );
      onClose();
    } catch (error) {
      toast.danger(`Export GPX impossible : ${error instanceof Error ? error.message : 'erreur'}`);
    } finally {
      setPending(false);
    }
  };

  return (
    <ModalFrame
      isOpen
      onOpenChange={(open) => !open && onClose()}
      title="Exporter en GPX"
      description="Téléchargez toutes les traces et points d’étape du voyage dans un seul fichier GPX, ou sélectionnez une journée."
    >
      <fieldset className="grid gap-1.5">
        <legend className="text-sm font-medium">Périmètre</legend>
        <button
          type="button"
          aria-pressed={selectedDay === 'all'}
          className={cn(
            'flex items-center justify-between rounded-md border px-3 py-2 text-left text-sm hover:bg-default/50',
            selectedDay === 'all' && 'border-accent bg-accent/10 font-medium',
          )}
          onClick={() => setSelectedDay('all')}
        >
          <span>Tout le voyage (fusionné)</span>
          <span className="text-xs text-muted">{trip.days.length} jour(s)</span>
        </button>
        <div className="grid max-h-48 gap-1 overflow-y-auto">
          {trip.days.map((day) => {
            const hikeCount = day.stops.filter((s) => s.kind === 'hike').length;
            return (
              <button
                key={day.index}
                type="button"
                aria-pressed={selectedDay === day.index}
                className={cn(
                  'flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-left text-sm hover:bg-default/50',
                  selectedDay === day.index && 'border-accent bg-accent/10 font-medium',
                )}
                onClick={() => setSelectedDay(day.index)}
              >
                <span className="min-w-0 truncate">
                  J{day.index} — {day.title || formatDay(day.date)}
                </span>
                <span className="shrink-0 text-xs text-muted">
                  {hikeCount > 0 ? `${hikeCount} rando(s)` : 'sans rando'}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="grid gap-2">
        <div className="flex items-center gap-2 text-sm">
          <CheckControl
            aria-label="Inclure les randos de repli"
            isSelected={includeBackups}
            onChange={setIncludeBackups}
          />
          <span>Inclure les randos de repli</span>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <CheckControl
            aria-label="Inclure les trajets voiture"
            isSelected={includeDrives}
            onChange={setIncludeDrives}
          />
          <span>Inclure les trajets voiture</span>
        </div>
      </div>

      <Modal.Footer>
        <Button type="button" variant="outline" onPress={onClose}>
          Fermer
        </Button>
        <Button type="button" isDisabled={pending} onPress={() => void exportGpx()}>
          <Download aria-hidden />
          {pending ? 'Export…' : 'Télécharger le GPX'}
        </Button>
      </Modal.Footer>
    </ModalFrame>
  );
}
