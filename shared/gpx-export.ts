import { formatDuration, formatElevationGain, formatKm, gpxFileName } from './format';
import type { Day, Hike, ItineraryLeg, LatLng, Place, Trip } from './schema';
import { nightOf } from './trip';

export type GpxPoint = {
  lat: number;
  lng: number;
  altM?: number | null;
};

export type HikeTrackPoints = Readonly<Record<string, readonly GpxPoint[]>>;

export type TripGpxExportOptions = {
  /** Exporte uniquement ce jour (`1..N`), ou tout le voyage si omis. */
  dayIndex?: number;
  includeBackups?: boolean;
  includeDrives?: boolean;
  exportedAt?: Date;
};

export type TripGpxExportResult = {
  xml: string;
  fileName: string;
  trackCount: number;
  waypointCount: number;
};

function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/** Nom de fichier GPX pour un voyage complet ou un jour donné. */
export function tripGpxFileName(trip: Pick<Trip, 'name'>, dayIndex?: number): string {
  if (dayIndex === undefined) return gpxFileName(trip.name);
  const base = gpxFileName(trip.name).replace(/\.gpx$/i, '').slice(0, 74);
  return `${base}-J${dayIndex}.gpx`;
}

function pointsForHike(hike: Hike, tracksByHikeId: HikeTrackPoints): readonly GpxPoint[] {
  const full = tracksByHikeId[hike.id];
  if (full && full.length > 0) return full;
  return hike.stats.profile.map(({ lat, lng, altM }) => ({ lat, lng, altM }));
}

function renderTrack(
  name: string,
  type: 'hiking' | 'driving',
  points: readonly GpxPoint[],
  desc?: string,
): string {
  const trkpts = points
    .map(({ lat, lng, altM }) => {
      const attrs = `lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"`;
      if (altM !== null && altM !== undefined && Number.isFinite(altM)) {
        return `      <trkpt ${attrs}><ele>${altM.toFixed(1)}</ele></trkpt>`;
      }
      return `      <trkpt ${attrs}></trkpt>`;
    })
    .join('\n');

  return [
    '  <trk>',
    `    <name>${escapeXml(name)}</name>`,
    ...(desc ? [`    <desc>${escapeXml(desc)}</desc>`] : []),
    `    <type>${type}</type>`,
    '    <trkseg>',
    trkpts,
    '    </trkseg>',
    '  </trk>',
  ].join('\n');
}

function hikeDescription(hike: Hike): string {
  const parts = [
    formatKm(hike.stats.distanceKm),
    ...(hike.stats.elevationGainM !== null ? [formatElevationGain(hike.stats.elevationGainM)] : []),
    formatDuration(hike.stats.estimatedDurationMin),
    ...(hike.alltrailsUrl ? [hike.alltrailsUrl] : []),
  ];
  return parts.join(' · ');
}

function sameLocation(a: LatLng, b: LatLng): boolean {
  return Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5;
}

/**
 * Construit un document GPX 1.1 valide contenant les traces et points d'intérêt
 * d'un voyage complet (fusionné) ou d'un jour donné (SPEC V2).
 */
export function buildTripGpxXml(
  trip: Trip,
  tracksByHikeId: HikeTrackPoints,
  legs: ItineraryLeg[],
  options: TripGpxExportOptions = {},
): TripGpxExportResult {
  const {
    dayIndex,
    includeBackups = false,
    includeDrives = false,
    exportedAt = new Date(),
  } = options;

  const selectedDays: Day[] =
    dayIndex === undefined
      ? trip.days
      : trip.days.filter((candidate) => candidate.index === dayIndex);

  if (dayIndex !== undefined && selectedDays.length === 0) {
    throw new Error(`Jour J${dayIndex} introuvable`);
  }

  const waypoints = new Map<
    string,
    { lat: number; lng: number; name: string; type: string; desc?: string }
  >();
  const addWaypoint = (
    key: string,
    location: LatLng,
    name: string,
    type: string,
    desc?: string,
  ) => {
    if (!waypoints.has(key)) {
      waypoints.set(key, { lat: location.lat, lng: location.lng, name, type, desc });
    }
  };
  const addPlaceWaypoint = (place: Place | undefined) => {
    if (!place) return;
    addWaypoint(`place:${place.id}`, place.location, place.name, place.type, place.notes);
  };

  const firstDayIndex = trip.days[0]?.index;
  const lastDayIndex = trip.days.at(-1)?.index;
  if (
    trip.origin &&
    firstDayIndex !== undefined &&
    selectedDays.some((d) => d.index === firstDayIndex)
  ) {
    addWaypoint('trip:origin', trip.origin.location, trip.origin.name, 'origin');
  }
  if (
    trip.destination &&
    lastDayIndex !== undefined &&
    selectedDays.some((d) => d.index === lastDayIndex) &&
    (!trip.origin || !sameLocation(trip.origin.location, trip.destination.location))
  ) {
    addWaypoint('trip:destination', trip.destination.location, trip.destination.name, 'destination');
  }

  const tracks: string[] = [];

  for (const day of selectedDays) {
    for (const stop of day.stops) {
      if (stop.departurePlaceId) {
        addPlaceWaypoint(trip.places.find(({ id }) => id === stop.departurePlaceId));
      }
      if (stop.kind === 'hike') {
        const hike = trip.hikes.find(({ id }) => id === stop.hikeId);
        if (hike) {
          addWaypoint(
            `hike:${hike.id}`,
            hike.start,
            `Départ : ${hike.name}`,
            'hike-start',
            hikeDescription(hike),
          );
          const pts = pointsForHike(hike, tracksByHikeId);
          if (pts.length >= 2) {
            tracks.push(
              renderTrack(`J${day.index} · ${hike.name}`, 'hiking', pts, hikeDescription(hike)),
            );
          }
        }
        if (stop.stayPlaceId) {
          addPlaceWaypoint(trip.places.find(({ id }) => id === stop.stayPlaceId));
        }
      } else {
        addPlaceWaypoint(trip.places.find(({ id }) => id === stop.placeId));
      }
    }

    if (includeBackups) {
      for (const backupId of day.backupHikeIds) {
        const hike = trip.hikes.find(({ id }) => id === backupId);
        if (!hike) continue;
        addWaypoint(
          `hike:${hike.id}`,
          hike.start,
          `Départ (repli) : ${hike.name}`,
          'hike-start',
          hikeDescription(hike),
        );
        const pts = pointsForHike(hike, tracksByHikeId);
        if (pts.length >= 2) {
          tracks.push(
            renderTrack(
              `J${day.index} (repli) · ${hike.name}`,
              'hiking',
              pts,
              hikeDescription(hike),
            ),
          );
        }
      }
    }

    if (includeDrives) {
      for (const leg of legs) {
        if (leg.dayIndex !== day.index || leg.geometry.coordinates.length < 2) continue;
        const pts: GpxPoint[] = leg.geometry.coordinates.map(([lng, lat]) => ({
          lat: lat!,
          lng: lng!,
        }));
        tracks.push(
          renderTrack(
            `J${day.index} · Route : ${leg.fromName} → ${leg.toName}`,
            'driving',
            pts,
            `${formatDuration(leg.durationMin)}, ${formatKm(leg.distanceKm)}`,
          ),
        );
      }
    }

    addPlaceWaypoint(nightOf(trip, day));
  }

  const wptXml = Array.from(waypoints.values()).map((w) =>
    [
      `  <wpt lat="${w.lat.toFixed(6)}" lon="${w.lng.toFixed(6)}">`,
      `    <name>${escapeXml(w.name)}</name>`,
      ...(w.desc ? [`    <desc>${escapeXml(w.desc)}</desc>`] : []),
      `    <type>${escapeXml(w.type)}</type>`,
      '  </wpt>',
    ].join('\n'),
  );

  const metaName =
    dayIndex === undefined ? trip.name : `${trip.name} — J${dayIndex}`;
  const metaDesc =
    dayIndex === undefined
      ? `Export complet du voyage (${trip.startDate} → ${trip.endDate})`
      : `Export du jour J${dayIndex} (${selectedDays[0]!.date})`;

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Itinera" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${escapeXml(metaName)}</name>`,
    `    <desc>${escapeXml(metaDesc)}</desc>`,
    `    <time>${exportedAt.toISOString()}</time>`,
    '  </metadata>',
    ...wptXml,
    ...tracks,
    '</gpx>',
    '',
  ].join('\n');

  return {
    xml,
    fileName: tripGpxFileName(trip, dayIndex),
    trackCount: tracks.length,
    waypointCount: waypoints.size,
  };
}
