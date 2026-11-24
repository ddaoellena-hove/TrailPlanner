import { Button, Chip, Input, Label, Modal } from '@heroui/react';
import { useMemo, useState } from 'react';
import { HikeBadges } from '@/components/StopDetails';
import { CheckControl } from '@/components/ToggleControls';
import { ModalFrame } from '@/components/ModalFrame';
import { useLibrary, useLibraryLinks } from '@/lib/hooks';
import { filterLibraryHikes, NO_FILTERS } from '../../shared/library';
import type { Trip } from '../../shared/schema';

/** Choisit des randos de la bibliothèque : elles sont copiées dans le voyage. */
export function LibraryPickerDialog({
  trip,
  onClose,
  onConfirm,
}: {
  trip: Trip;
  onClose: () => void;
  onConfirm: (ids: string[]) => Promise<void>;
}) {
  const library = useLibrary();
  const links = useLibraryLinks(trip);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const present = useMemo(() => new Set(Object.values(links.data ?? {})), [links.data]);
  const hikes = filterLibraryHikes(library.data ?? [], { ...NO_FILTERS, query });

  const confirm = async () => {
    setSaving(true);
    await onConfirm(selected);
    onClose();
  };

  return (
    <ModalFrame
      isOpen
      onOpenChange={(open) => !open && onClose()}
      title="Depuis ma bibliothèque"
      description="Chaque rando choisie est copiée dans le voyage, qui ne dépend plus de la bibliothèque."
    >
      <Input
        aria-label="Rechercher une rando"
        placeholder="Nom ou tag"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {hikes.length === 0 && (
        <p className="text-sm text-muted">Aucune rando trouvée.</p>
      )}
      <ul className="grid gap-3">
        {hikes.map((hike) => {
          const isPresent = present.has(hike.id);
          return (
            <li key={hike.id} className="flex items-start gap-2">
              <CheckControl
                id={`pick-${hike.id}`}
                isDisabled={isPresent}
                isSelected={selected.includes(hike.id)}
                onChange={(checked) =>
                  setSelected((current) =>
                    checked
                      ? [...current, hike.id]
                      : current.filter((id) => id !== hike.id),
                  )
                }
              />
              <div className="grid min-w-0 gap-1">
                <Label htmlFor={`pick-${hike.id}`} className="truncate">
                  {hike.name}
                </Label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <HikeBadges hike={hike} />
                  {isPresent && <Chip variant="tertiary">Déjà dans ce voyage</Chip>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <Modal.Footer>
        <Button variant="outline" onPress={onClose}>
          Annuler
        </Button>
        <Button isDisabled={selected.length === 0 || saving} onPress={() => void confirm()}>
          Ajouter au voyage
        </Button>
      </Modal.Footer>
    </ModalFrame>
  );
}
