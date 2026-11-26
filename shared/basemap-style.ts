import { layers as protomapsLayers, namedFlavor } from '@protomaps/basemaps';
import type { LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';
import type { BasemapInfo } from './schema';

export const WORLD_MAXZOOM = 7;

export const EMPTY_OFFLINE_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eef2ee' } }],
};

function remapFontValue(value: unknown, availableFontstacks: readonly string[]): unknown {
  if (typeof value === 'string') {
    if (
      value.startsWith('Noto ') &&
      availableFontstacks.length > 0 &&
      !availableFontstacks.includes(value)
    ) {
      return availableFontstacks[0];
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => remapFontValue(item, availableFontstacks));
  }
  return value;
}

function remapLayerFonts(
  layer: LayerSpecification,
  availableFontstacks: readonly string[],
): LayerSpecification {
  if (!('layout' in layer) || !layer.layout || !('text-font' in layer.layout)) {
    return layer;
  }
  return {
    ...layer,
    layout: {
      ...layer.layout,
      'text-font': remapFontValue(layer.layout['text-font'], availableFontstacks),
    },
  } as LayerSpecification;
}

/**
 * Construit le style MapLibre hors-ligne d'Itinera à partir de `BasemapInfo` (ADR-0001) :
 * - Deux sources vectorielles : `protomaps-world` (z0–7) et `protomaps` (`base_regional`, z0–15)
 * - Glyphs et sprite `light` servis localement par `/basemap/:dataVersion/...`
 * - Attributions issues du manifeste
 * - Mode dégradé sur fond neutre `#eef2ee` sans aucun repli réseau si indisponible.
 */
export function buildOfflineBasemapStyle(
  info: BasemapInfo | null,
  origin = '',
): StyleSpecification {
  const world = info?.available ? info.archives.find((a) => a.id === 'base_world') : undefined;
  const regional = info?.available
    ? info.archives.find((a) => a.id === 'base_regional')
    : undefined;

  if (!info?.available || !world || !regional) {
    return EMPTY_OFFLINE_STYLE;
  }

  const sources: Record<string, SourceSpecification> = {
    'protomaps-world': {
      type: 'vector',
      url: `pmtiles://${origin}${world.url}`,
      attribution: world.attribution,
    },
    protomaps: {
      type: 'vector',
      url: `pmtiles://${origin}${regional.url}`,
      attribution: regional.attribution,
    },
  };

  const flavor = namedFlavor('light');

  const worldLayers = (
    protomapsLayers('protomaps-world', flavor, { lang: 'fr' }) as unknown as LayerSpecification[]
  ).map((raw) => {
    const remapped = remapLayerFonts(raw, info.fontstacks);
    if (remapped.type === 'background') {
      return { ...remapped, id: 'background' } as LayerSpecification;
    }
    return {
      ...remapped,
      id: `world-${remapped.id}`,
      maxzoom: WORLD_MAXZOOM,
    } as LayerSpecification;
  });

  const regionalLayers = (
    protomapsLayers('protomaps', flavor, { lang: 'fr' }) as unknown as LayerSpecification[]
  )
    .filter((raw) => raw.type !== 'background')
    .map((raw) => remapLayerFonts(raw, info.fontstacks));

  return {
    version: 8,
    sources,
    layers: [...worldLayers, ...regionalLayers],
    ...(info.glyphsUrl ? { glyphs: `${origin}${info.glyphsUrl}` } : {}),
    ...(info.spriteUrl ? { sprite: `${origin}${info.spriteUrl}` } : {}),
  };
}
