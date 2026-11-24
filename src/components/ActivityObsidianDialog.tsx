import { Button, Modal, Skeleton, toast } from '@heroui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ModalFrame } from '@/components/ModalFrame';
import { SelectField } from '@/components/SelectField';
import { api } from '@/lib/api';
import type { Activity } from '../../shared/schema';

const NO_PROJECT = '__none__';

export function ActivityObsidianDialog({
  activity,
  onClose,
}: {
  activity: Activity;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const alreadyExported = Boolean(activity.obsidian?.notePath);
  const [projectName, setProjectName] = useState<string | null>(
    activity.obsidian?.projectName ?? null,
  );

  const health = useQuery({ queryKey: ['health'], queryFn: api.getHealth });
  const vaultReady = health.data?.obsidian === 'configured';

  const projects = useQuery({
    queryKey: ['obsidian-projects', ''],
    queryFn: () => api.obsidianProjects(''),
    enabled: vaultReady,
    retry: false,
  });

  const preview = useQuery({
    queryKey: ['obsidian-activity-preview', activity.id, activity.linkedRouteId, projectName],
    queryFn: () => api.obsidianActivityPreview(activity.id, { projectName }),
  });

  const exportActivity = useMutation({
    mutationFn: () => api.obsidianActivityExport(activity.id, { projectName }),
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({ queryKey: ['activities'] });
      toast.success(`Sortie exportée dans ${updated.obsidian?.notePath ?? 'Sport/'}`);
      onClose();
    },
  });

  return (
    <ModalFrame
      isOpen
      onOpenChange={(open) => !open && onClose()}
      className="sm:max-w-2xl"
      title="Exporter la sortie vers Obsidian"
      description={alreadyExported
        ? 'Déjà exportée : les données seront mises à jour sans toucher à votre section Ressenti.'
        : 'Crée une note de séance dans Sport/ (Bases/Sport.base), avec lien optionnel vers un Projet.'}
    >
      {health.data?.obsidian === 'missing' && (
        <p role="alert" className="text-sm text-danger">
          Export désactivé : renseignez le dossier du vault Obsidian dans les Réglages (ou
          OBSIDIAN_VAULT_DIR dans .env). L’aperçu reste disponible.
        </p>
      )}
      {health.data?.obsidian === 'invalid' && (
        <p role="alert" className="text-sm text-danger">
          Vault Obsidian introuvable : vérifiez le chemin configuré dans les Réglages (ou
          OBSIDIAN_VAULT_DIR dans .env).
        </p>
      )}

      {vaultReady && (
        <SelectField
          id="activity-obsidian-project"
          label="Projet lié (optionnel)"
          value={projectName ?? NO_PROJECT}
          options={[
            { id: NO_PROJECT, label: 'Aucun projet' },
            ...(projects.data ?? []).map(({ name, area }) => ({
              id: name,
              label: area ? `${name} · ${area}` : name,
            })),
          ]}
          onChange={(value) => setProjectName(value === NO_PROJECT ? null : value)}
        />
      )}

      {preview.data && (
        <p className="rounded-md border bg-surface-secondary/40 px-3 py-2 text-xs text-muted">
          Fichier cible : <code>{preview.data.relativePath}</code>
        </p>
      )}

      <section className="grid gap-1.5">
        <h3 className="text-sm font-medium">Aperçu</h3>
        {preview.isPending && <Skeleton className="h-40" />}
        {preview.isError && (
          <p role="alert" className="text-sm text-danger">
            {preview.error.message}
          </p>
        )}
        {preview.data && (
          <pre className="max-h-72 overflow-auto rounded-md border bg-surface-secondary p-3 text-xs whitespace-pre-wrap">
            {preview.data.markdown}
          </pre>
        )}
      </section>

      {exportActivity.isError && (
        <p role="alert" className="text-sm text-danger">
          {exportActivity.error.message}
        </p>
      )}

      <Modal.Footer>
        <Button type="button" variant="outline" onPress={onClose}>
          Fermer
        </Button>
        <Button
          isDisabled={!vaultReady || exportActivity.isPending}
          onPress={() => exportActivity.mutate()}
        >
          {alreadyExported ? 'Mettre à jour dans Sport/' : 'Exporter dans Sport/'}
        </Button>
      </Modal.Footer>
    </ModalFrame>
  );
}
