import { describe, expect, it } from 'vitest';
import {
  buildOfflineBasemapStyle,
  EMPTY_OFFLINE_STYLE,
  WORLD_MAXZOOM,
} from './basemap-style';
import type { BasemapInfo } from './schema';

const sampleInfo: BasemapInfo = {
  available: true,
  reason: null,
  dataVersion: '2026.11.0',
  terrain: false,
  terrainReason: null,
  archives: [
    {
      id: 'base_world',
      url: '/basemap/2026.11.0/base_world.pmtiles',
      kind: 'vector',
      schemaName: 'protomaps-basemap',
      schemaMajor: 4,
      minzoom: 0,
      maxzoom: 6,
      bbox: [-180, -85, 180, 85],
      attribution: '© OpenStreetMap contributors · Protomaps',
    },
    {
      id: 'base_regional',
      url: '/basemap/2026.11.0/base_regional.pmtiles',
      kind: 'vector',
      schemaName: 'protomaps-basemap',
      schemaMajor: 4,
      minzoom: 0,
      maxzoom: 15,
      bbox: [-5.7, 41.0, 10.0, 51.45],
      attribution: '© OpenStreetMap contributors · Protomaps',
    },
  ],
  glyphsUrl: '/basemap/2026.11.0/glyphs/{fontstack}/{range}.pbf',
  fontstacks: ['Noto Sans Regular', 'Noto Sans Medium'],
  spriteUrl: '/basemap/2026.11.0/sprites/light',
  inputs: [],
};

describe('buildOfflineBasemapStyle', () => {
  it('retourne EMPTY_OFFLINE_STYLE sans source réseau si le fond est indisponible', () => {
    expect(buildOfflineBasemapStyle(null)).toBe(EMPTY_OFFLINE_STYLE);
    expect(
      buildOfflineBasemapStyle({
        ...sampleInfo,
        available: false,
        reason: 'dir_absent',
        archives: [],
      }),
    ).toBe(EMPTY_OFFLINE_STYLE);
    expect(Object.keys(EMPTY_OFFLINE_STYLE.sources)).toHaveLength(0);
  });

  it('construit un style Protomaps deux sources avec couches monde bornées à z7 et attributions', () => {
    const style = buildOfflineBasemapStyle(sampleInfo, 'http://127.0.0.1:5175');

    expect(style.sources['protomaps-world']).toEqual({
      type: 'vector',
      url: 'pmtiles://http://127.0.0.1:5175/basemap/2026.11.0/base_world.pmtiles',
      attribution: '© OpenStreetMap contributors · Protomaps',
    });
    expect(style.sources.protomaps).toEqual({
      type: 'vector',
      url: 'pmtiles://http://127.0.0.1:5175/basemap/2026.11.0/base_regional.pmtiles',
      attribution: '© OpenStreetMap contributors · Protomaps',
    });
    expect(style.glyphs).toBe(
      'http://127.0.0.1:5175/basemap/2026.11.0/glyphs/{fontstack}/{range}.pbf',
    );
    expect(style.sprite).toBe('http://127.0.0.1:5175/basemap/2026.11.0/sprites/light');

    const backgrounds = style.layers.filter((l) => l.type === 'background');
    expect(backgrounds).toHaveLength(1);
    expect(backgrounds[0]?.id).toBe('background');

    const worldLayers = style.layers.filter(
      (l) => 'source' in l && l.source === 'protomaps-world',
    );
    expect(worldLayers.length).toBeGreaterThan(0);
    for (const layer of worldLayers) {
      expect(layer.id.startsWith('world-')).toBe(true);
      expect(layer.maxzoom).toBe(WORLD_MAXZOOM);
    }

    // Vérifie le repli sur le premier fontstack disponible si Noto Sans Italic manque.
    const italicLayers = style.layers.filter(
      (l) =>
        'layout' in l &&
        l.layout &&
        'text-font' in l.layout &&
        JSON.stringify(l.layout['text-font']).includes('Noto Sans Italic'),
    );
    expect(italicLayers).toHaveLength(0);
  });
});
