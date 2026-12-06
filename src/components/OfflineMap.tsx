import { addProtocol, type Map as MapLibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crosshair, Focus, Home } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import Map, { Layer, Marker, NavigationControl, Source } from 'react-map-gl/maplibre';
import { Protocol } from 'pmtiles';
import { buildOfflineBasemapStyle } from '../../shared/basemap-style';
import type { BasemapInfo, LatLng, SuggestionResult } from '../../shared/schema';

/**
 * Carte hors-ligne de l'espace Go : fond vectoriel partagé `geodata`
 * (`base_world` + `base_regional`) via le protocole `pmtiles://`, mis en cache
 * par le service worker sans aucun repli réseau.
 */

let protocolRegistered = false;
function ensurePmtilesProtocol() {
  if (protocolRegistered) return;
  const protocol = new Protocol();
  addProtocol('pmtiles', protocol.tile);
  protocolRegistered = true;
}

ensurePmtilesProtocol();

function fitMapToTrail(map: MapLibreMap, trail: SuggestionResult, duration: number) {
  const coords = trail.geometry.coordinates;
  if (coords.length === 0) return;
  const lngs = coords.map(([lng]) => lng);
  const lats = coords.map(([, lat]) => lat);
  map.fitBounds(
    [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)],
    ],
    { padding: 60, maxZoom: 16, duration },
  );
}

export function OfflineMap({
  basemap,
  origin,
  originName,
  trail,
  position,
  followPosition,
  onToggleFollow,
  cursor = null,
  onRecenter,
}: {
  basemap: BasemapInfo | null;
  origin: LatLng | null;
  originName?: string;
  trail: SuggestionResult | null;
  position: LatLng | null;
  followPosition: boolean;
  onToggleFollow: () => void;
  cursor?: LatLng | null;
  onRecenter?: () => void;
}) {
  const mapRef = useRef<MapLibreMap | null>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const hasFittedRef = useRef(false);
  const lastTrailIdRef = useRef<string | null>(null);

  const mapStyle = useMemo(
    () => buildOfflineBasemapStyle(basemap, window.location.origin),
    [basemap],
  );

  const trailFeature = useMemo<GeoJSON.FeatureCollection | null>(() => {
    if (!trail) return null;
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: trail.geometry }],
    };
  }, [trail]);

  const center = position ?? trail?.start ?? origin;

  // Recadre sur la trace au premier chargement puis à chaque changement de pack.
  useEffect(() => {
    if (!trail) {
      lastTrailIdRef.current = null;
      return;
    }
    if (!mapLoaded || !mapRef.current) return;
    if (lastTrailIdRef.current === trail.trailId) return;
    if (trail.geometry.coordinates.length === 0) return;
    const duration = hasFittedRef.current ? 350 : 0;
    hasFittedRef.current = true;
    lastTrailIdRef.current = trail.trailId;
    fitMapToTrail(mapRef.current, trail, duration);
  }, [mapLoaded, trail]);

  // Suit la position GPS si demandé.
  useEffect(() => {
    if (followPosition && position && mapRef.current) {
      mapRef.current.flyTo({ center: [position.lng, position.lat], zoom: 16, duration: 400 });
    }
  }, [position, followPosition]);

  const handleRecenter = () => {
    if (trail && mapRef.current) {
      fitMapToTrail(mapRef.current, trail, 350);
    }
    onRecenter?.();
  };

  return (
    <div className="relative h-full w-full">
      {(trail || center) && (
        <div className="absolute top-3 right-3 z-10 flex items-center gap-2">
          {trail && (
            <button
              type="button"
              onClick={handleRecenter}
              aria-label="Recentrer sur la trace"
              title="Recentrer sur la trace"
              className="flex min-h-11 items-center gap-1.5 rounded-md border bg-background/95 px-3 text-xs font-medium shadow backdrop-blur"
            >
              <Focus className="size-4 shrink-0" aria-hidden />
              <span className="hidden sm:inline">Recentrer sur la trace</span>
            </button>
          )}
          {center && (
            <button
              type="button"
              onClick={onToggleFollow}
              className={`flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-medium shadow backdrop-blur ${
                followPosition ? 'bg-accent text-accent-foreground border-accent' : 'bg-background/95'
              }`}
              aria-pressed={followPosition}
            >
              <Crosshair className="size-4 shrink-0" aria-hidden />
              <span>{followPosition ? 'Suivi GPS actif' : 'Suivre ma position'}</span>
            </button>
          )}
        </div>
      )}
      <Map
        ref={(map) => {
          if (map) {
            mapRef.current = map.getMap();
          }
        }}
        initialViewState={
          center
            ? { longitude: center.lng, latitude: center.lat, zoom: 14 }
            : { longitude: 1.09, latitude: 49.44, zoom: 9 }
        }
        mapStyle={mapStyle}
        onLoad={(event) => {
          mapRef.current = event.target;
          setMapLoaded(true);
        }}
        interactiveLayerIds={[]}
      >
        <NavigationControl showCompass={false} position="top-left" />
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
            <div
              className="size-4 rounded-full border-2 border-white bg-blue-600 shadow-lg"
              title="Ma position"
            />
          </Marker>
        )}
        {cursor && (
          <Marker longitude={cursor.lng} latitude={cursor.lat} anchor="center">
            <span
              aria-hidden
              className="block size-3.5 rounded-full border-2 border-white bg-amber-500 shadow"
            />
          </Marker>
        )}
      </Map>
    </div>
  );
}
