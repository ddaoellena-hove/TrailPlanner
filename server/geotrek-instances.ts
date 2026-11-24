/** Registre des portails Geotrek-rando connus (API v2 publique), extensible via GEOTREK_INSTANCES. */
import type { GeotrekInstance } from '../shared/geotrek';

export const DEFAULT_GEOTREK_INSTANCES: GeotrekInstance[] = [
  { base: 'https://geotrek-admin.ecrins-parcnational.fr', label: 'Parc national des Écrins' },
  { base: 'https://admin.pilat-rando.fr', label: 'Parc naturel régional du Pilat' },
  { base: 'https://randoadmin.parc-haut-jura.fr', label: 'Parc naturel régional du Haut-Jura' },
];

/**
 * Instances par défaut + `GEOTREK_INSTANCES` (URLs séparées par des virgules),
 * dédoublonnées par URL de base.
 */
export function resolveGeotrekInstances(extraEnv?: string): GeotrekInstance[] {
  const fromEnv = (extraEnv ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((url) => {
      const base = url.replace(/\/+$/, '');
      let label = base;
      try {
        label = new URL(base).hostname;
      } catch {
        // URL invalide : on garde la base telle quelle
      }
      return { base, label };
    });
  const seen = new Set<string>();
  return [...DEFAULT_GEOTREK_INSTANCES, ...fromEnv].filter((instance) => {
    if (seen.has(instance.base)) return false;
    seen.add(instance.base);
    return true;
  });
}
