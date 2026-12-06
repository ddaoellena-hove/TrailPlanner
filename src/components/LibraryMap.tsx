import type { Map as MapLibreMap, MapLayerMouseEvent, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Mountain, Route } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import Map, { Layer, type MapRef, NavigationControl, Source } from 'react-map-gl/maplibre';
import { BASE_LAYERS, mapViewOf } from '@/lib/map-layers';
import { useSettings } from '@/lib/hooks';
import { formatElevationGain, formatKm } from '../../shared/format';
import type { LibraryHike } from '../../shared/schema';

const EMPTY_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'paper', type: 'background', paint: { 'background-color': '#ffffff' } }],
};
const FRANCE_VIEW = { longitude: 2.5, latitude: 46.6, zoom: 4.6 };
const FIT_OPTIONS = { padding: 48, maxZoom: 13 };
const HIKE_COLOR = '#2f6b4b';
const HOVER_COLOR = '#b4532a';

type Bounds = [[number, number], [number, number]];

function boundsOf(hikes: LibraryHike[]): Bounds | null {
  const points = hikes.flatMap(({ stats }) => stats.profile);
  if (points.length === 0) return null;
  const lngs = points.map(({ lng }) => lng);
  const lats = points.map(({ lat }) => lat);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}

/** Tracés de la bibliothèque. Un clic ouvre la fiche de la rando. */
export function LibraryMap({
  hikes,
  hoveredHikeId,
  onHover,
  onOpen,
}: {
  hikes: LibraryHike[];
  hoveredHikeId?: string | null;
  onHover?: (hikeId: string | null) => void;
  onOpen: (hikeId: string) => void;
}) {
  const settings = useSettings();
  const { tiles, maxzoom, attribution } = BASE_LAYERS[settings.mapBaseLayer];
  const bounds = useMemo(() => boundsOf(hikes), [hikes]);
  const lines = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: hikes.map(({ id, stats }) => ({
        type: 'Feature',
        properties: { hikeId: id },
        geometry: {
          type: 'LineString',
          coordinates: stats.profile.map(({ lng, lat }) => [lng, lat]),
        },
      })),
    }),
    [hikes],
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const [mapHover, setMapHover] = useState<{
    hike: LibraryHike;
    x: number;
    y: number;
    containerWidth: number;
    containerHeight: number;
  } | null>(null);

  const activeMapHover =
    mapHover && hikes.some(({ id }) => id === mapHover.hike.id) ? mapHover : null;
  const highlightedId = hoveredHikeId ?? activeMapHover?.hike.id ?? null;

  const hoverLines = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: highlightedId
        ? hikes
            .filter(({ id }) => id === highlightedId)
            .map(({ id, stats }) => ({
              type: 'Feature',
              properties: { hikeId: id },
              geometry: {
                type: 'LineString',
                coordinates: stats.profile.map(({ lng, lat }) => [lng, lat]),
              },
            }))
        : [],
    }),
    [hikes, highlightedId],
  );

  const onMouseMove = (event: MapLayerMouseEvent) => {
    const hikeId: unknown = event.features?.[0]?.properties?.hikeId;
    const hike = typeof hikeId === 'string' ? hikes.find((item) => item.id === hikeId) : undefined;
    if (hike) {
      setMapHover({
        hike,
        x: event.point.x,
        y: event.point.y,
        containerWidth: containerRef.current?.clientWidth ?? 0,
        containerHeight: containerRef.current?.clientHeight ?? 0,
      });
      onHover?.(hike.id);
    } else {
      setMapHover(null);
      onHover?.(null);
    }
  };

  const mapRef = useRef<MapRef>(null);
  const userMoved = useRef(false);
  const isFirstBounds = useRef(true);
  const boundsRef = useRef(bounds);
  useEffect(() => {
    boundsRef.current = bounds;
  }, [bounds]);

  const boundsKey = bounds?.flat().map((v) => v.toFixed(3)).join(',') ?? 'empty';
  useEffect(() => {
    if (isFirstBounds.current) {
      isFirstBounds.current = false;
      return;
    }
    userMoved.current = false;
    const target = boundsRef.current;
    if (target) {
      mapRef.current?.fitBounds(target, { ...FIT_OPTIONS, duration: 350 });
    }
  }, [boundsKey]);

  const fit = (map: MapLibreMap) => {
    if (bounds && !userMoved.current) map.fitBounds(bounds, { ...FIT_OPTIONS, duration: 0 });
  };

  const hoverPosition = activeMapHover
    ? (() => {
        const left =
          activeMapHover.containerWidth > 0
            ? Math.min(
                Math.max(activeMapHover.x, 120),
                Math.max(120, activeMapHover.containerWidth - 120),
              )
            : Math.max(activeMapHover.x, 120);
        const placeBelow = activeMapHover.y < 150;
        const top = placeBelow
          ? activeMapHover.y + 14
          : Math.min(
              activeMapHover.y - 12,
              activeMapHover.containerHeight > 0
                ? activeMapHover.containerHeight - 8
                : activeMapHover.y - 12,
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
      <Map
        ref={mapRef}
        initialViewState={bounds ? { bounds, fitBoundsOptions: FIT_OPTIONS } : FRANCE_VIEW}
        onLoad={(event) => fit(event.target)}
        onResize={(event) => fit(event.target)}
        onMoveStart={(event) => {
          if (event.originalEvent) userMoved.current = true;
        }}
        mapStyle={EMPTY_STYLE}
        interactiveLayerIds={['library-hit']}
        cursor={activeMapHover ? 'pointer' : 'grab'}
        onMouseMove={onMouseMove}
        onMouseLeave={() => {
          setMapHover(null);
          onHover?.(null);
        }}
        onClick={(event) => {
          const hikeId: unknown = event.features?.[0]?.properties?.hikeId;
          if (typeof hikeId === 'string') onOpen(hikeId);
        }}
      >
        <NavigationControl showCompass={false} />
        <Source type="raster" tiles={[tiles]} tileSize={256} maxzoom={maxzoom} attribution={attribution}>
          <Layer
            id="library-base"
            type="raster"
            paint={{ 'raster-opacity': mapViewOf(settings).baseOpacity }}
          />
        </Source>
        <Source type="geojson" data={lines}>
          <Layer
            id="library-lines"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': HIKE_COLOR, 'line-width': 3 }}
          />
          <Layer
            id="library-hit"
            type="line"
            paint={{ 'line-color': HIKE_COLOR, 'line-width': 14, 'line-opacity': 0 }}
          />
        </Source>
        <Source type="geojson" data={hoverLines}>
          <Layer
            id="library-hover-casing"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': '#ffffff', 'line-width': 7 }}
          />
          <Layer
            id="library-hover-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': HOVER_COLOR, 'line-width': 4 }}
          />
        </Source>
      </Map>

      {activeMapHover && hoverPosition && (
        <div
          className="pointer-events-none absolute z-20 w-56 rounded-lg border bg-background/95 p-3 shadow-lg backdrop-blur"
          style={hoverPosition}
        >
          <p className="text-sm font-semibold leading-snug">{activeMapHover.hike.name}</p>
          <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1">
              <Route className="size-3" aria-hidden />
              {formatKm(activeMapHover.hike.stats.distanceKm)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Mountain className="size-3" aria-hidden />
              {activeMapHover.hike.stats.elevationGainM !== null
                ? formatElevationGain(activeMapHover.hike.stats.elevationGainM)
                : 'D+ inconnu'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
