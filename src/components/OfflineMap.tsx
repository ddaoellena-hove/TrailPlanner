import { addProtocol, type Map as MapLibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crosshair, Home } from 'lucide-react';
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

export function OfflineMap({
  basemap,
  origin,
  originName,
  trail,
  position,
  followPosition,
  onToggleFollow,
}: {
  basemap: BasemapInfo | null;
  origin: LatLng | null;
  originName?: string;
  trail: SuggestionResult | null;
  position: LatLng | null;
  followPosition: boolean;
  onToggleFollow: () => void;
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
    const coords = trail.geometry.coordinates;
    if (coords.length === 0) return;
    const lngs = coords.map(([lng]) => lng);
    const lats = coords.map(([, lat]) => lat);
    const duration = hasFittedRef.current ? 350 : 0;
    hasFittedRef.current = true;
    lastTrailIdRef.current = trail.trailId;
    mapRef.current.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: 60, maxZoom: 16, duration },
    );
  }, [mapLoaded, trail]);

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
            <div
              className="size-4 rounded-full border-2 border-white bg-blue-600 shadow-lg"
              title="Ma position"
            />
          </Marker>
        )}
      </Map>
    </div>
  );
}
