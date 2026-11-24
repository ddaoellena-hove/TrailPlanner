import { GEOMETRY_GAP_MAX_KM } from '../catalog';
import type { DiscoveryIntent, SuggestionResult } from '../schema';
import type { CatalogTrail } from './types';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Score déterministe pondéré par l'intention (paysage, isolement, patrimoine, nouveauté),
 * pénalisé par le bitume et un tracé troué. Aucun LLM.
 */
export function scoreTrail(
  trail: CatalogTrail,
  noveltyScore: number,
  intent: DiscoveryIntent,
): SuggestionResult['scores'] {
  // Seul le catalogue local (osm_relation) a des scores de paysage H3 mesurés.
  // Pour les sources externes (pdipr, geotrek, osm_live…), ces poids passent à 0 :
  // on ne pénalise pas une source parce qu'on n'a pas mesuré son paysage localement.
  const hasLocalScores = trail.sourceType === 'osm_relation';
  const wScenic = hasLocalScores ? intent.scenic : 0;
  const wIsolation = hasLocalScores ? intent.isolation : 0;
  const wHeritage = hasLocalScores ? intent.heritage : 0;
  const wNovelty = intent.novelty;
  const weightSum = wScenic + wIsolation + wHeritage + wNovelty || 1;
  const weighted =
    (wScenic * trail.scenicAvg +
      wIsolation * trail.isolationAvg +
      wHeritage * trail.heritageAvg +
      wNovelty * noveltyScore) /
    weightSum;
  const pavedPenalty = 0.35 * trail.pavedRatio;
  const gapPenalty = trail.gapKm > GEOMETRY_GAP_MAX_KM ? 0.2 : 0;
  // Petit bonus aux itinéraires officiels balisés (PDIPR…).
  const officialBonus = trail.official ? 0.05 : 0;
  const total = clamp01(weighted - pavedPenalty - gapPenalty + officialBonus);
  return {
    total: round3(total),
    scenic: round3(trail.scenicAvg),
    isolation: round3(trail.isolationAvg),
    heritage: round3(trail.heritageAvg),
    novelty: round3(noveltyScore),
    pavedPenalty: round3(pavedPenalty),
  };
}
