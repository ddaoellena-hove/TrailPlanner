import type { SuggestionResult, TrailSourceType } from '../schema';
import type { CatalogMeta, CatalogTrail } from './types';

const pct = (value: number) => `${Math.round(value * 100)} %`;

/** Libellé court de la source, affiché sur la carte de suggestion. */
export function sourceLabel(sourceType: TrailSourceType): string {
  switch (sourceType) {
    case 'osm_relation':
      return 'Balisée OSM';
    case 'osm_live':
      return 'OSM (requête en direct)';
    case 'geotrek':
      return 'Geotrek';
    case 'pdipr':
      return 'Officiel PDIPR';
    case 'ignrando':
      return 'Officiel IGNrando';
    case 'outdooractive':
      return 'Outdooractive';
  }
}

const SOURCE_POSITIVE: Partial<Record<TrailSourceType, string>> = {
  osm_relation: 'Itinéraire pédestre balisé dans OpenStreetMap',
  osm_live: 'Itinéraire pédestre référencé dans OpenStreetMap',
  geotrek: 'Itinéraire publié par un portail Geotrek (parc, département)',
  pdipr: 'Itinéraire inscrit au PDIPR (officiel)',
  ignrando: 'Itinéraire IGNrando\' (officiel)',
};

/**
 * Construit une explication factuelle (points forts, compromis, incertitudes, provenance)
 * exclusivement à partir des mesures du catalogue.
 */
export function buildExplanation(
  trail: CatalogTrail,
  noveltyStatus: SuggestionResult['noveltyStatus'],
  meta: CatalogMeta,
): {
  explanation: SuggestionResult['explanation'];
  provenance: SuggestionResult['provenance'];
} {
  const positives: string[] = [];
  const tradeoffs: string[] = [];

  if (trail.scenicAvg >= 0.4) positives.push('Paysage marqué (forêt, relief ou eau)');
  if (trail.isolationAvg >= 0.45) positives.push('Secteur calme et isolé des grands axes');
  if (trail.heritageAvg >= 0.35) positives.push('Patrimoine ou villages remarquables');
  if (trail.pavedRatio <= 0.15) {
    positives.push(`Très peu de bitume (${pct(trail.pavedRatio)})`);
  }
  const sourcePositive = SOURCE_POSITIVE[trail.sourceType];
  if (sourcePositive) positives.push(sourcePositive);
  if (trail.sourceType === 'osm_live' || trail.sourceType === 'geotrek') {
    positives.push('Source externe : scores de paysage non calculés localement');
  }
  if (noveltyStatus === 'new') {
    positives.push('Secteur jamais parcouru dans « Mes sorties »');
  }

  if (trail.pavedRatio >= 0.3) {
    tradeoffs.push(`Part de bitume notable (${pct(trail.pavedRatio)})`);
  }
  if (noveltyStatus === 'done_before') {
    tradeoffs.push('Boucle déjà parcourue dans « Mes sorties »');
  } else if (noveltyStatus === 'rejected_before') {
    tradeoffs.push('Déjà écartée lors d’une découverte précédente');
  }
  if (trail.elevationGainMeters !== null && trail.elevationGainMeters >= 400) {
    tradeoffs.push(`Dénivelé soutenu (+${trail.elevationGainMeters} m)`);
  }
  if (trail.kind !== 'loop') {
    tradeoffs.push('Itinéraire non bouclé (retour à prévoir)');
  }

  return {
    explanation: {
      positives,
      tradeoffs,
      uncertainties: [...trail.uncertainties],
    },
    provenance: {
      snapshotId: meta.snapshotId,
      regionName: meta.regionName,
      sources: [
        ...(trail.sourceType === 'osm_relation' || trail.sourceType === 'osm_live'
          ? ['© OpenStreetMap contributors (ODbL)']
          : []),
        ...(trail.sourceName ? [trail.sourceName] : []),
        ...(trail.sourceType === 'osm_relation' ? [meta.demSource] : []),
      ],
      sourceType: trail.sourceType,
      osmRelationId: trail.osmRelationId,
      sourceName: trail.sourceName ?? undefined,
    },
  };
}
