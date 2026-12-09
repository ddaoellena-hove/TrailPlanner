import { Button } from '@heroui/react';
import { Box, Map as MapIcon } from 'lucide-react';
import type {
  Map as MapLibreMap,
  RasterDEMSourceSpecification,
  StyleSpecification,
  TerrainSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useMemo, useRef, useState } from 'react';
import Map, {
  FullscreenControl,
  Layer,
  type MapRef,
  Marker,
  NavigationControl,
  Source,
} from 'react-map-gl/maplibre';
import { PLANNED_COLOR } from '@/components/TrackMap';
import { BASE_LAYERS, mapViewOf, TERRAIN_DEM } from '@/lib/map-layers';
import { useSettings } from '@/lib/hooks';
import { nearestPointIndex, type ProfilePoint } from '../../shared/profile';

/** Relief légèrement accentué : à 1, les pentes paraissent plus douces qu'elles ne sont. */
const TERRAIN: TerrainSpecification = { source: 'dem', exaggeration: 1.4 };
const PITCH_3D = 60;
const FIT_PADDING = 36;
/** Même couleur que le point du profil altimétrique. */
const CURSOR_COLOR = '#f59e0b';

type Bounds = [[number, number], [number, number]];

function boundsOf(points: ProfilePoint[]): Bounds | null {
  if (points.length === 0) return null;
  const lngs = points.map((point) => point.lng);
  const lats = points.map((point) => point.lat);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}

/**
 * Fond, ombrage et relief dans le style lui-même : le relief doit trouver sa source dès le
 * chargement, avant que les <Source> enfants ne soient ajoutés.
 */
function styleOf(
  base: (typeof BASE_LAYERS)[keyof typeof BASE_LAYERS],
  baseOpacity: number,
  is3D: boolean,
): StyleSpecification {
  const dem: RasterDEMSourceSpecification = {
    type: 'raster-dem',
    tiles: [TERRAIN_DEM.tiles],
    tileSize: TERRAIN_DEM.tileSize,
    maxzoom: TERRAIN_DEM.maxzoom,
    encoding: TERRAIN_DEM.encoding,
  };
  return {
    version: 8,
    sources: {
      base: {
        type: 'raster',
        tiles: [base.tiles],
        tileSize: 256,
        maxzoom: base.maxzoom,
        attribution: base.attribution,
      },
      dem,
      // Source distincte pour l'ombrage : MapLibre le recommande pour ne pas dégrader le relief.
      // Elle porte l'attribution, car l'ombrage reste affiché en 2D.
      shade: { ...dem, attribution: TERRAIN_DEM.attribution },
    },
    layers: [
      { id: 'paper', type: 'background', paint: { 'background-color': '#ffffff' } },
      { id: 'base', type: 'raster', source: 'base', paint: { 'raster-opacity': baseOpacity } },
      {
        id: 'hillshade',
        type: 'hillshade',
        source: 'shade',
        paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': '#3b3b3b' },
      },
    ],
    ...(is3D && { terrain: TERRAIN }),
    sky: {
      'sky-color': '#9cc3e6',
      'horizon-color': '#e6eef5',
      'sky-horizon-blend': 0.6,
      'fog-color': '#ffffff',
      'horizon-fog-blend': 0.4,
      'fog-ground-blend': 0.9,
    },
  };
}

/** Tracé d'une rando sur le relief en 3D, relié au curseur du profil altimétrique. */
export function HikeMap3D({
  points,
  cursorIndex,
  onCursorChange,
}: {
  points: ProfilePoint[];
  cursorIndex: number | null;
  onCursorChange: (index: number | null) => void;
}) {
  const settings = useSettings();
  const mapRef = useRef<MapRef>(null);
  const [is3D, setIs3D] = useState(true);
  const base = BASE_LAYERS[settings.mapBaseLayer];
  const { baseOpacity } = mapViewOf(settings);
  const mapStyle = useMemo(() => styleOf(base, baseOpacity, is3D), [base, baseOpacity, is3D]);
  const bounds = useMemo(() => boundsOf(points), [points]);
  const line = useMemo<GeoJSON.Feature>(
    () => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: points.map((point) => [point.lng, point.lat]) },
    }),
    [points],
  );
  const start = points[0];
  const end = points.at(-1);
  const cursor = cursorIndex === null ? undefined : points[cursorIndex];

  // Comme pour TrackMap : un tiroir qui s'ouvre change la taille de la carte. On recadre tant
  // que l'utilisateur n'a pas bougé la carte lui-même.
  const userMoved = useRef(false);
  const frame = (map: MapLibreMap, pitch: number, duration: number) => {
    if (!bounds) return;
    const camera = map.cameraForBounds(bounds, { padding: FIT_PADDING, maxZoom: 16 });
    if (camera) map.easeTo({ ...camera, pitch, bearing: 0, duration });
  };

  const toggle = () => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    const next = !is3D;
    // Le relief suit le style (voir styleOf) ; seule la caméra change ici.
    setIs3D(next);
    map.easeTo({ pitch: next ? PITCH_3D : 0, bearing: next ? map.getBearing() : 0, duration: 600 });
  };

  if (!bounds) return null;

  return (
    <div className="relative h-full overflow-hidden rounded-md border">
      <Map
        ref={mapRef}
        initialViewState={{ bounds, fitBoundsOptions: { padding: FIT_PADDING }, pitch: PITCH_3D }}
        maxPitch={80}
        onLoad={(event) => frame(event.target, PITCH_3D, 0)}
        onResize={(event) => {
          if (!userMoved.current) frame(event.target, is3D ? PITCH_3D : 0, 0);
        }}
        onMoveStart={(event) => {
          if (event.originalEvent) userMoved.current = true;
        }}
        mapStyle={mapStyle}
        interactiveLayerIds={['hike-hit']}
        cursor="grab"
        onMouseMove={(event) => {
          onCursorChange(event.features?.length ? nearestPointIndex(points, event.lngLat) : null);
        }}
        onMouseLeave={() => onCursorChange(null)}
      >
        <NavigationControl visualizePitch />
        <FullscreenControl />
        <Source type="geojson" data={line}>
          <Layer
            id="hike-casing"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': '#ffffff', 'line-width': 6 }}
          />
          <Layer
            id="hike-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': PLANNED_COLOR, 'line-width': 3.5 }}
          />
          <Layer id="hike-hit" type="line" paint={{ 'line-width': 16, 'line-opacity': 0 }} />
        </Source>
        {start && (
          <Marker longitude={start.lng} latitude={start.lat} anchor="center">
            <span title="Départ" className="block size-3 rounded-full border-2 border-white bg-[#2f6b4b] shadow" />
          </Marker>
        )}
        {end && end !== start && (
          <Marker longitude={end.lng} latitude={end.lat} anchor="center">
            <span title="Arrivée" className="block size-3 rounded-full border-2 border-white bg-[#1f2937] shadow" />
          </Marker>
        )}
        {cursor && (
          <Marker longitude={cursor.lng} latitude={cursor.lat} anchor="center">
            <span
              className="block size-3.5 rounded-full border-2 border-white shadow"
              style={{ backgroundColor: CURSOR_COLOR }}
            />
          </Marker>
        )}
      </Map>
      <Button
        size="sm"
        variant="secondary"
        className="absolute left-2 top-2 shadow"
        onPress={toggle}
        aria-label={is3D ? 'Passer en vue 2D' : 'Passer en vue 3D'}
      >
        {is3D ? <MapIcon className="size-4" aria-hidden /> : <Box className="size-4" aria-hidden />}
        {is3D ? '2D' : '3D'}
      </Button>
    </div>
  );
}
