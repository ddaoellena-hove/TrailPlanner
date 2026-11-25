import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crosshair, Home } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import Map, { Layer, Marker, NavigationControl, Source } from 'react-map-gl/maplibre';
import { Protocol } from 'pmtiles';
import type { LatLng, SuggestionResult } from '../../shared/schema';

/**
 * V6 — Carte hors-ligne : fond PMTiles local (offline/tiles.pmtiles) via le
 * protocole pmtiles://, servi par notre API avec support Range et mis en cache
 * par le service worker.
 */

let protocolRegistered = false;
function ensureProtocol(map: MapLibreMap) {
  if (protocolRegistered) return;
  const protocol = new Protocol();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (map as any).addProtocol('pmtiles', protocol.tile);
  protocolRegistered = true;
}

const PMTILES_URL = 'pmtiles:///offline/tiles.pmtiles';

const EMPTY_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'paper', type: 'background', paint: { 'background-color': '#eef2ee' } }],
};

/** Style PMTiles minimal (Protomaps) : fond + routes + eau + bâtiments + toponymes. */
function pmtilesStyle(): StyleSpecification {
  const source = 'offline';
  const layer = (id: string, type: StyleSpecification['layers'][number]['type'], sourceLayer: string, paint: Record<string, unknown>, minzoom = 0) =>
    ({ id, type, source, 'source-layer': sourceLayer, paint, minzoom }) as StyleSpecification['layers'][number];
  return {
    version: 8,
    sources: { [source]: { type: 'vector', url: PMTILES_URL, attribution: '© OpenStreetMap · © Protomaps' } },
    layers: [
      layer('background', 'background', '', { 'background-color': '#eef2ee' }),
      layer('earth', 'fill', 'earth', { 'fill-color': '#e8e4d8' }, 0),
      layer('water', 'fill', 'water', { 'fill-color': '#b8d4e8' }, 0),
      layer('buildings', 'fill', 'buildings', { 'fill-color': '#d4d0c4', 'fill-opacity': 0.7 }, 13),
      layer('roads-minor', 'line', 'roads', { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 14, 3] }, 8),
      layer('roads-major', 'line', 'roads', { 'line-color': '#f5c26b', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 14, 5], 'line-opacity': 0.9 }, 10),
      layer('roads-case', 'line', 'roads', { 'line-color': '#d4a04a', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 14, 3], 'line-opacity': 0.6 }, 12),
      layer('labels', 'symbol', 'places', {
        'text-field': ['coalesce', ['get', 'name:fr'], ['get', 'name']],
        'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10, 16, 16],
        'text-font': ['Noto Sans Regular'],
      }, 10),
    ],
  };
}

export function OfflineMap({
  origin,
  originName,
  trail,
  position,
  followPosition,
  onToggleFollow,
}: {
  origin: LatLng | null;
  originName?: string;
  trail: SuggestionResult | null;
  position: LatLng | null;
  followPosition: boolean;
  onToggleFollow: () => void;
}) {
  const mapRef = useRef<MapLibreMap | null>(null);
  const [styleReady, setStyleReady] = useState(false);

  const trailFeature = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (!trail) return null;
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: trail.geometry }],
    };
  }, [trail]);

  const center = position ?? trail?.start ?? origin;

  // Suit la position GPS si demandé.
  useEffect(() => {
    if (followPosition && position && mapRef.current) {
      mapRef.current.flyTo({ center: [position.lng, position.lat], zoom: 16, duration: 400 });
    }
  }, [position, followPosition]);

  return (
    <div className="relative h-full w-full">
      {center && (
        <button
          type="button"
          onClick={onToggleFollow}
          className={`absolute top-3 right-3 z-10 flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium shadow ${
            followPosition ? 'bg-accent text-accent-foreground border-accent' : 'bg-background/95'
          }`}
          aria-pressed={followPosition}
        >
          <Crosshair className="size-3.5" aria-hidden />
          {followPosition ? 'Suivi GPS actif' : 'Suivre ma position'}
        </button>
      )}
      <Map
        ref={(map) => {
          if (map) {
            mapRef.current = map.getMap();
            ensureProtocol(map.getMap());
          }
        }}
        initialViewState={
          center ? { longitude: center.lng, latitude: center.lat, zoom: 14 } : { longitude: 1.09, latitude: 49.44, zoom: 9 }
        }
        mapStyle={styleReady ? pmtilesStyle() : EMPTY_STYLE}
        onLoad={(event) => {
          ensureProtocol(event.target);
          setStyleReady(true);
          if (trail) {
            const coords = trail.geometry.coordinates;
            const lngs = coords.map(([lng]) => lng);
            const lats = coords.map(([, lat]) => lat);
            event.target.fitBounds(
              [
                [Math.min(...lngs), Math.min(...lats)],
                [Math.max(...lngs), Math.max(...lats)],
              ],
              { padding: 60, maxZoom: 16, duration: 0 },
            );
          }
        }}
        interactiveLayerIds={[]}
      >
        <NavigationControl showCompass={false} />
        {trailFeature && (
          <Source type="geojson" data={trailFeature}>
            <Layer
              id="go-trail-casing"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': '#ffffff', 'line-width': 7 }}
            />
            <Layer
              id="go-trail"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': '#b4532a', 'line-width': 4 }}
            />
          </Source>
        )}
        {origin && (
          <Marker longitude={origin.lng} latitude={origin.lat} anchor="center">
            <div
              title={originName ? `Départ : ${originName}` : 'Départ'}
              className="flex size-7 items-center justify-center rounded-full border-2 border-white bg-accent text-accent-foreground shadow-md"
            >
              <Home className="size-3.5" aria-hidden />
            </div>
          </Marker>
        )}
        {position && (
          <Marker longitude={position.lng} latitude={position.lat} anchor="center">
            <div className="size-4 rounded-full border-2 border-white bg-blue-600 shadow-lg" title="Ma position" />
          </Marker>
        )}
      </Map>
    </div>
  );
}
