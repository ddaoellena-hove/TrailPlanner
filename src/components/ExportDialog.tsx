import { Button, Chip, Input, Label, Modal, Skeleton, Tabs, toast } from '@heroui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ModalFrame } from '@/components/ModalFrame';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { ObsidianTripExportRequest, Trip } from '../../shared/schema';

export function ExportDialog({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const queryClient = useQueryClient();
  const alreadyLinked = Boolean(trip.obsidian?.projectName);
  const [mode, setMode] = useState<'create' | 'link'>('link');
  const [projectName, setProjectName] = useState(trip.name);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [selectedProject, setSelectedProject] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const health = useQuery({ queryKey: ['health'], queryFn: api.getHealth });
  const preview = useQuery({
    queryKey: ['obsidian-trip-preview', trip.slug, trip.updatedAt],
    queryFn: () => api.obsidianTripPreview(trip.slug),
  });
  const vaultReady = health.data?.obsidian === 'configured';
  const projects = useQuery({
    queryKey: ['obsidian-projects', debounced],
    queryFn: () => api.obsidianProjects(debounced),
    enabled: vaultReady && mode === 'link' && !alreadyLinked,
    retry: false,
  });

  const exportTrip = useMutation({
    mutationFn: (body: ObsidianTripExportRequest) => api.obsidianTripExport(trip.slug, body),
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({ queryKey: ['trip', trip.slug] });
      await queryClient.invalidateQueries({ queryKey: ['trips'] });
      toast.success(`Carnet exporté dans ${updated.obsidian?.carnetPath ?? 'Obsidian'}`);
      onClose();
    },
  });

  const request: ObsidianTripExportRequest | null = alreadyLinked
    ? { mode: 'link', projectName: trip.obsidian!.projectName }
    : mode === 'create'
      ? projectName.trim()
        ? { mode: 'create', projectName: projectName.trim() }
        : null
      : selectedProject
        ? { mode: 'link', projectName: selectedProject }
        : null;

  return (
    <ModalFrame
      isOpen
      onOpenChange={(open) => !open && onClose()}
      className="sm:max-w-2xl"
      title="Exporter vers Obsidian"
      description={alreadyLinked
        ? `Lié au projet « ${trip.obsidian!.projectName} » : seul le sous-fichier carnet sera remplacé.`
        : 'Le contenu d’un projet existant n’est jamais modifié : seul un sous-fichier carnet dédié est écrit.'}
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

      {alreadyLinked && (
        <p className="rounded-md border bg-surface-secondary/40 px-3 py-2 text-xs text-muted">
          Fichier cible : <code>{trip.obsidian!.carnetPath}</code>
        </p>
      )}

      {!alreadyLinked && vaultReady && (
        <Tabs selectedKey={mode} onSelectionChange={(value) => setMode(value as 'create' | 'link')}>
          <Tabs.ListContainer>
            <Tabs.List aria-label="Mode d’export">
              <Tabs.Tab id="link">
                Lier à un projet existant
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="create">
                Créer un nouveau projet
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
          <Tabs.Panel id="link" className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="obsidian-search">Rechercher un projet dans Projects/</Label>
              <Input
                id="obsidian-search"
                placeholder="Ex. Road trip, Écrins…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            {projects.isError && (
              <p role="alert" className="text-sm text-danger">
                {projects.error.message}
              </p>
            )}
            {projects.data?.length === 0 && (
              <p className="text-sm text-muted">
                Aucun projet trouvé dans <code>Projects/</code>.
              </p>
            )}
            <ul className="grid max-h-44 gap-1 overflow-y-auto text-sm">
              {projects.data?.map((project) => (
                <li key={project.name}>
                  <button
                    type="button"
                    aria-pressed={selectedProject === project.name}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left hover:bg-default',
                      selectedProject === project.name && 'bg-default font-medium',
                    )}
                    onClick={() => setSelectedProject(project.name)}
                  >
                    <span className="min-w-0 truncate">{project.name}</span>
                    {project.area && (
                      <Chip variant="tertiary" className="shrink-0 text-xs font-normal">
                        {project.area}
                      </Chip>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </Tabs.Panel>
          <Tabs.Panel id="create" className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="obsidian-project-name">Nom du nouveau projet</Label>
              <Input
                id="obsidian-project-name"
                value={projectName}
                onChange={(event) => setProjectName(event.target.value)}
              />
            </div>
            <p className="text-sm text-muted">{preview.data?.outcome}</p>
          </Tabs.Panel>
        </Tabs>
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

      {exportTrip.isError && (
        <p role="alert" className="text-sm text-danger">
          {exportTrip.error.message}
        </p>
      )}

      <Modal.Footer>
        <Button type="button" variant="outline" onPress={onClose}>
          Fermer
        </Button>
        <Button
          isDisabled={!vaultReady || !request || exportTrip.isPending}
          onPress={() => request && exportTrip.mutate(request)}
        >
          {alreadyLinked ? 'Remplacer le carnet' : 'Exporter'}
        </Button>
      </Modal.Footer>
    </ModalFrame>
  );
}
