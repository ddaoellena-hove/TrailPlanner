import type { Map as MapLibreMap, MapLayerMouseEvent, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Car, Clock, Home, Landmark, Mountain, Route } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import Map, { Layer, type MapRef, Marker, NavigationControl, Source } from 'react-map-gl/maplibre';
import { LayersMenu } from '@/components/LayersMenu';
import { BASE_LAYERS, mapViewOf, OVERLAYS } from '@/lib/map-layers';
import { useSettings } from '@/lib/hooks';
import { DIFFICULTY_LABELS } from '../../shared/escapade';
import {
  formatDuration,
  formatElevationGain,
  formatMeters,
} from '../../shared/format';
import { sourceLabel } from '../../shared/discovery';
import type { BonusStop, LatLng, SuggestionResult } from '../../shared/schema';

const EMPTY_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'paper', type: 'background', paint: { 'background-color': '#ffffff' } }],
};
const NORMANDIE_VIEW = { longitude: 1.0993, latitude: 49.4431, zoom: 9.5 };
const FIT_OPTIONS = { padding: 48, maxZoom: 13.5 };
const TRAIL_COLOR = '#2f6b4b';
const ACTIVE_COLOR = '#b4532a';

type Bounds = [[number, number], [number, number]];

function boundsOf(
  origin: LatLng,
  suggestions: SuggestionResult[],
  activeTrailId: string | null,
  bonusStop: BonusStop | null,
): Bounds | null {
  const active = activeTrailId
    ? suggestions.find((s) => s.trailId === activeTrailId)
    : undefined;
  const targets = active ? [active] : suggestions;
  const points: [number, number][] = [[origin.lng, origin.lat]];
  for (const s of targets) {
    for (const coord of s.geometry.coordinates) {
      points.push(coord);
    }
  }
  if (bonusStop) points.push([bonusStop.location.lng, bonusStop.location.lat]);
  if (points.length < 2) return null;
  const lngs = points.map(([lng]) => lng);
  const lats = points.map(([, lat]) => lat);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}

export function DiscoverMap({
  origin,
  originName,
  suggestions,
  activeTrailId,
  bonusStop,
  pickOriginMode,
  onSelectTrail,
  onPickOrigin,
}: {
  origin: LatLng;
  originName: string;
  suggestions: SuggestionResult[];
  activeTrailId: string | null;
  bonusStop: BonusStop | null;
  pickOriginMode: boolean;
  onSelectTrail: (trailId: string) => void;
  onPickOrigin: (location: LatLng) => void;
}) {
  const settings = useSettings();
  const view = mapViewOf(settings);
  const { tiles, maxzoom, attribution } = BASE_LAYERS[settings.mapBaseLayer];

  const bounds = useMemo(
    () => boundsOf(origin, suggestions, activeTrailId, bonusStop),
    [origin, suggestions, activeTrailId, bonusStop],
  );

  const inactiveFeatures = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: suggestions
        .filter((s) => s.trailId !== activeTrailId)
        .map((s) => ({
          type: 'Feature',
          properties: { trailId: s.trailId },
          geometry: s.geometry,
        })),
    }),
    [suggestions, activeTrailId],
  );

  const activeFeatures = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: suggestions
        .filter((s) => s.trailId === activeTrailId)
        .map((s) => ({
          type: 'Feature',
          properties: { trailId: s.trailId },
          geometry: s.geometry,
        })),
    }),
    [suggestions, activeTrailId],
  );

  const activeTrail = useMemo(
    () => suggestions.find((s) => s.trailId === activeTrailId) ?? null,
    [suggestions, activeTrailId],
  );

  /** Tooltip au survol d'un tracé : trail + position pixel du curseur et taille du conteneur. */
  const containerRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{
    trail: SuggestionResult;
    x: number;
    y: number;
    containerWidth: number;
    containerHeight: number;
  } | null>(null);

  const onMouseMove = (event: MapLayerMouseEvent) => {
    if (pickOriginMode) {
      setHover(null);
      return;
    }
    const trailId: unknown = event.features?.[0]?.properties?.trailId;
    const trail =
      typeof trailId === 'string' ? suggestions.find((s) => s.trailId === trailId) : undefined;
    if (trail) {
      setHover({
        trail,
        x: event.point.x,
        y: event.point.y,
        containerWidth: containerRef.current?.clientWidth ?? 0,
        containerHeight: containerRef.current?.clientHeight ?? 0,
      });
    } else {
      setHover(null);
    }
  };

  const mapRef = useRef<MapRef>(null);
  const userMoved = useRef(false);
  const boundsRef = useRef(bounds);
  useEffect(() => {
    boundsRef.current = bounds;
  }, [bounds]);

  const boundsKey = bounds?.flat().map((v) => v.toFixed(3)).join(',') ?? 'empty';
  useEffect(() => {
    userMoved.current = false;
    const target = boundsRef.current;
    if (target && !userMoved.current) {
      mapRef.current?.fitBounds(target, { ...FIT_OPTIONS, duration: 350 });
    }
  }, [boundsKey]);

  const fit = (map: MapLibreMap) => {
    if (bounds && !userMoved.current) map.fitBounds(bounds, { ...FIT_OPTIONS, duration: 0 });
  };

  const hoverPosition = hover
    ? (() => {
        const left =
          hover.containerWidth > 0
            ? Math.min(Math.max(hover.x, 120), Math.max(120, hover.containerWidth - 120))
            : Math.max(hover.x, 120);
        const placeBelow = hover.y < 150;
        const top = placeBelow
          ? hover.y + 14
          : Math.min(
              hover.y - 12,
              hover.containerHeight > 0 ? hover.containerHeight - 8 : hover.y - 12,
            );
        return {
          left,
          top,
          transform: placeBelow ? 'translateX(-50%)' : 'translate(-50%, -100%)',
        };
      })()
    : null;

  return (
    <div ref={containerRef} className="relative h-full w-full">
      <div className="absolute top-3 left-3 z-10">
        <LayersMenu settings={settings} showTripLayers={false} placement="bottom start" />
      </div>
      {pickOriginMode && (
        <div className="pointer-events-none absolute top-14 left-3 z-10 rounded-md border bg-background/95 px-3 py-1.5 text-xs font-medium shadow">
          Cliquez sur la carte pour placer votre point de départ
        </div>
      )}
      <Map
        ref={mapRef}
        initialViewState={bounds ? { bounds, fitBoundsOptions: FIT_OPTIONS } : NORMANDIE_VIEW}
        onLoad={(event) => fit(event.target)}
        onResize={(event) => fit(event.target)}
        onMoveStart={(event) => {
          if (event.originalEvent) userMoved.current = true;
        }}
        mapStyle={EMPTY_STYLE}
        interactiveLayerIds={pickOriginMode ? [] : ['discover-hit', 'discover-active-hit']}
        cursor={pickOriginMode ? 'crosshair' : hover ? 'pointer' : 'grab'}
        onMouseMove={onMouseMove}
        onMouseLeave={() => setHover(null)}
        onClick={(event) => {
          if (pickOriginMode) {
            onPickOrigin({ lat: event.lngLat.lat, lng: event.lngLat.lng });
            return;
          }
          const trailId: unknown = event.features?.[0]?.properties?.trailId;
          if (typeof trailId === 'string') onSelectTrail(trailId);
        }}
      >
        <NavigationControl showCompass={false} />
        <Source
          type="raster"
          tiles={[tiles]}
          tileSize={256}
          maxzoom={maxzoom}
          attribution={attribution}
        >
          <Layer
            id="discover-base"
            type="raster"
            paint={{ 'raster-opacity': view.baseOpacity }}
          />
        </Source>
        {OVERLAYS.map(({ id, tiles: overlayTiles, maxzoom: overlayMaxzoom, opacity }) => (
          <Source
            key={id}
            type="raster"
            tiles={[overlayTiles]}
            tileSize={256}
            maxzoom={overlayMaxzoom}
            attribution="© IGN"
          >
            <Layer
              id={`discover-overlay-${id}`}
              type="raster"
              layout={{ visibility: view.overlays.includes(id) ? 'visible' : 'none' }}
              paint={{ 'raster-opacity': opacity }}
            />
          </Source>
        ))}

        <Source type="geojson" data={inactiveFeatures}>
          <Layer
            id="discover-casing"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': '#ffffff', 'line-width': 5, 'line-opacity': 0.85 }}
          />
          <Layer
            id="discover-lines"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': TRAIL_COLOR, 'line-width': 3, 'line-opacity': 0.85 }}
          />
          <Layer
            id="discover-hit"
            type="line"
            paint={{ 'line-color': TRAIL_COLOR, 'line-width': 16, 'line-opacity': 0 }}
          />
        </Source>

        <Source type="geojson" data={activeFeatures}>
          <Layer
            id="discover-active-casing"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': '#ffffff', 'line-width': 7 }}
          />
          <Layer
            id="discover-active-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': ACTIVE_COLOR, 'line-width': 4 }}
          />
          <Layer
            id="discover-active-hit"
            type="line"
            paint={{ 'line-color': ACTIVE_COLOR, 'line-width': 16, 'line-opacity': 0 }}
          />
        </Source>

        <Marker longitude={origin.lng} latitude={origin.lat} anchor="center">
          <div
            title={`Départ : ${originName}`}
            className="flex size-7 items-center justify-center rounded-full border-2 border-white bg-accent text-accent-foreground shadow-md"
          >
            <Home className="size-3.5" aria-hidden />
          </div>
        </Marker>

        {activeTrail && (
          <Marker longitude={activeTrail.start.lng} latitude={activeTrail.start.lat} anchor="center">
            <span
              title={`Départ de la boucle : ${activeTrail.name}`}
              className="block size-3.5 rounded-full border-2 border-white bg-[#b4532a] shadow"
            />
          </Marker>
        )}

        {bonusStop && (
          <Marker longitude={bonusStop.location.lng} latitude={bonusStop.location.lat} anchor="center">
            <div
              title={`Étape bonus : ${bonusStop.name}`}
              className="flex size-7 items-center justify-center rounded-full border-2 border-white bg-amber-600 text-white shadow-md"
            >
              <Landmark className="size-3.5" aria-hidden />
            </div>
          </Marker>
        )}
      </Map>

      {hover && hoverPosition && (
        <div
          className="pointer-events-none absolute z-20 w-56 rounded-lg border bg-background/95 p-3 shadow-lg backdrop-blur"
          style={hoverPosition}
        >
          <p className="text-sm font-semibold leading-snug">{hover.trail.name}</p>
          <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1">
              <Route className="size-3" aria-hidden />
              {formatMeters(hover.trail.distanceMeters)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Mountain className="size-3" aria-hidden />
              {hover.trail.elevationGainMeters !== null
                ? formatElevationGain(hover.trail.elevationGainMeters)
                : 'D+ inconnu'}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3" aria-hidden />
              {formatDuration(hover.trail.estimatedDurationMin)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Car className="size-3" aria-hidden />~{hover.trail.estimatedDriveMin} min
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1 text-[11px]">
            <span className="rounded-full bg-default px-1.5 py-0.5">
              {DIFFICULTY_LABELS[hover.trail.difficulty]}
            </span>
            <span className="rounded-full bg-default px-1.5 py-0.5">
              {sourceLabel(hover.trail.sourceType)}
            </span>
            {hover.trail.official && (
              <span className="rounded-full bg-accent/15 px-1.5 py-0.5 text-accent">Officiel</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
