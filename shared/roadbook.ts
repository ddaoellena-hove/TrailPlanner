import type { Alert } from './alerts';
import { EXPENSE_LABELS, tripBudget } from './budget';
import {
  formatClock,
  formatDateRange,
  formatDay,
  formatDuration,
  formatElevationGain,
  formatKm,
  gpxFileName,
} from './format';
import { deriveLegs } from './itinerary';
import { daySchedule } from './schedule';
import type {
  Day,
  DayWeather,
  Hike,
  ItineraryLeg,
  Place,
  PlaceType,
  Settings,
  Trip,
} from './schema';
import { daySun } from './sun';
import { dayTotals, tripStats } from './totals';
import { nightOf } from './trip';
import { formatWeather } from './weather';

const KIND_LABELS: Record<Hike['kind'], string> = {
  loop: 'Boucle',
  'out-and-back': 'Aller-retour',
  'point-to-point': 'Traversée',
};

const DOG_LABELS: Record<Hike['dogPolicy'], string> = {
  unknown: 'Chiens à confirmer',
  allowed: 'Chiens autorisés',
  leash: 'Chiens en laisse',
  forbidden: 'Chiens interdits',
};

const PLACE_TYPE_LABELS: Record<PlaceType, string> = {
  lodging: 'Séjour',
  charging: 'Recharge',
  food: 'Ravitaillement',
  parking: 'Parking',
  poi: 'Point d’intérêt',
};

const BOOKING_LABELS: Record<NonNullable<Place['bookingStatus']>, string> = {
  idea: 'Idée',
  'to-book': 'À réserver',
  booked: 'Réservé',
  cancelled: 'Annulé',
};

const PLACE_DOG_LABELS: Record<NonNullable<Place['dogPolicy']>, string> = {
  allowed: 'Autorisés',
  forbidden: 'Interdits',
  unknown: 'À confirmer',
};

const CP1252_EXTRA = new Set([
  '€',
  '‚',
  'ƒ',
  '„',
  '…',
  '†',
  '‡',
  'ˆ',
  '‰',
  'Š',
  '‹',
  'Œ',
  'Ž',
  '‘',
  '’',
  '“',
  '”',
  '•',
  '–',
  '—',
  '˜',
  '™',
  'š',
  '›',
  'œ',
  'ž',
  'Ÿ',
]);

/**
 * Normalise une chaîne pour l'encodage WinAnsi des polices PDF standard (`pdf-lib`)
 * tout en conservant les accents français, `«»`, `€`, `°`, `·` et `œ`.
 */
export function sanitizePdfText(text: string): string {
  const normalized = text
    .replaceAll(/[\u00a0\u202f\u2007\u2009]/g, ' ')
    .replaceAll('→', ' -> ')
    .replaceAll('←', ' <- ')
    .replaceAll('↔', ' <-> ')
    .replaceAll(/[−–—]/g, '-')
    .replaceAll('…', '...')
    .replaceAll(/[’‘]/g, "'")
    .replaceAll(/[“”]/g, '"')
    .replaceAll('≥', '>=')
    .replaceAll('≤', '<=')
    .replaceAll('≈', '~')
    .replaceAll(/[★☆]/g, '*');

  let out = '';
  for (const ch of normalized) {
    const code = ch.codePointAt(0)!;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa1 && code <= 0xff) || CP1252_EXTRA.has(ch)) {
      out += ch;
    }
  }
  return out.replaceAll(/\s+/g, ' ').trim();
}

export function roadbookFileName(trip: Pick<Trip, 'name'>): string {
  const base = gpxFileName(trip.name).replace(/\.gpx$/i, '').slice(0, 70);
  return `Roadbook-${base || 'voyage'}.pdf`;
}

export type RoadbookTimelineEntry =
  | {
      kind: 'drive';
      label: string;
      detail: string;
    }
  | {
      kind: 'hike';
      name: string;
      timing: string | null;
      stats: string;
      meta: string;
      coords: string;
      notes: string | null;
    }
  | {
      kind: 'place';
      name: string;
      typeLabel: string;
      detail: string | null;
      coords: string;
      notes: string | null;
    };

export type RoadbookDay = {
  index: number;
  dateLabel: string;
  title: string | null;
  totalsLabel: string;
  sunLabel: string | null;
  weatherLabel: string | null;
  alerts: string[];
  entries: RoadbookTimelineEntry[];
  night: {
    name: string;
    detail: string;
    coords: string;
    notes: string | null;
  } | null;
  backups: string[];
  notes: string | null;
};

export type RoadbookOverviewRow = {
  day: string;
  sector: string;
  hiking: string;
  driving: string;
  night: string;
};

export type Roadbook = {
  title: string;
  dateRange: string;
  daysSummary: string;
  routeSummary: string | null;
  badges: string[];
  generatedDate: string;
  kpis: {
    hikingKm: string;
    elevationGainM: string;
    hikingDuration: string;
    drivingKm: string;
    drivingDuration: string;
    budgetTotal: string | null;
  };
  overviewRows: RoadbookOverviewRow[];
  days: RoadbookDay[];
  lodgings: Array<{
    name: string;
    nights: string;
    price: string;
    status: string;
    dogs: string;
  }>;
  checks: string[];
  budget: Array<{ label: string; amount: string }>;
  checklist: Array<{ label: string; done: boolean }>;
};

function formatCoords(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

function hikesOf(trip: Trip, day: Day): Hike[] {
  return day.stops.flatMap((stop) => {
    const hike = stop.kind === 'hike' ? trip.hikes.find(({ id }) => id === stop.hikeId) : undefined;
    return hike ? [hike] : [];
  });
}

function buildDayEntries(
  trip: Trip,
  day: Day,
  legs: ItineraryLeg[],
  dayStartTime: string,
): RoadbookTimelineEntry[] {
  const schedule = daySchedule(trip, day, legs, dayStartTime);
  const dayLegs = legs.filter((leg) => leg.dayIndex === day.index);
  const entries: RoadbookTimelineEntry[] = [];

  const pushDrives = (stopId: string | null, phase: ItineraryLeg['phase']) => {
    for (const leg of dayLegs) {
      if (leg.stopId !== stopId || leg.phase !== phase) continue;
      entries.push({
        kind: 'drive',
        label: `${leg.fromName} -> ${leg.toName}`,
        detail: `${formatDuration(leg.durationMin)} · ${formatKm(leg.distanceKm)}${leg.source === 'straight-line-fallback' ? ' (estime)' : ''}`,
      });
    }
  };

  for (const stop of day.stops) {
    pushDrives(stop.id, 'enter');
    if (stop.kind === 'hike') {
      const hike = trip.hikes.find(({ id }) => id === stop.hikeId);
      if (hike) {
        const timing = schedule.stops.find(({ stopId }) => stopId === stop.id);
        const stats = [
          formatKm(hike.stats.distanceKm),
          ...(hike.stats.elevationGainM !== null
            ? [formatElevationGain(hike.stats.elevationGainM)]
            : []),
          formatDuration(hike.stats.estimatedDurationMin),
        ].join(' · ');
        entries.push({
          kind: 'hike',
          name: hike.name,
          timing: timing
            ? `${formatClock(timing.startMin)} -> ${formatClock(timing.endMin)}`
            : null,
          stats,
          meta: `${KIND_LABELS[hike.kind]} · ${DOG_LABELS[hike.dogPolicy]}`,
          coords: formatCoords(hike.start.lat, hike.start.lng),
          notes: hike.notes?.trim() || null,
        });
      }
      pushDrives(stop.id, 'stay');
    } else {
      const place = trip.places.find(({ id }) => id === stop.placeId);
      if (place) {
        const parts = [
          ...(stop.durationMin ? [`Pause ${formatDuration(stop.durationMin)}`] : []),
          ...(place.bookingStatus ? [BOOKING_LABELS[place.bookingStatus]] : []),
        ];
        entries.push({
          kind: 'place',
          name: place.name,
          typeLabel: PLACE_TYPE_LABELS[place.type],
          detail: parts.length > 0 ? parts.join(' · ') : null,
          coords: formatCoords(place.location.lat, place.location.lng),
          notes: place.notes?.trim() || null,
        });
      }
    }
  }

  pushDrives(null, 'end');
  return entries;
}

/** Construit le modèle pur du roadbook PDF d'un voyage (SPEC V2). */
export function buildRoadbook(
  trip: Trip,
  legs: ItineraryLeg[],
  alerts: Alert[],
  settings: Settings,
  weather: Record<number, DayWeather> = {},
  generatedAt: Date = new Date(),
): Roadbook {
  const totals = tripStats(trip, legs);
  const budget = tripBudget(trip);
  const daysCount = trip.days.length;
  const nightsCount = Math.max(0, daysCount - 1);
  const departure = deriveLegs(trip)[0]?.fromName ?? trip.origin?.name ?? null;
  const arrival = trip.destination?.name ?? null;

  const badges = [
    ...(trip.travelers.withDog ? ['Avec chien'] : []),
    ...(trip.travelers.electricVehicle ? ['Voiture électrique'] : []),
  ];

  const overviewRows: RoadbookOverviewRow[] = trip.days.map((day) => {
    const dayHikes = hikesOf(trip, day);
    const dayLegs = legs.filter((leg) => leg.dayIndex === day.index);
    const sector = [day.title, ...dayHikes.map(({ name }) => name)].filter(Boolean).join(' : ');
    const km = dayHikes.reduce((sum, h) => sum + h.stats.distanceKm, 0);
    const gain = dayHikes.reduce((sum, h) => sum + (h.stats.elevationGainM ?? 0), 0);
    const driveMin = dayLegs.reduce((sum, l) => sum + l.durationMin, 0);
    return {
      day: `J${day.index}`,
      sector: sector || '-',
      hiking: dayHikes.length > 0 ? `${formatKm(km)} / ${formatElevationGain(gain)}` : '-',
      driving: dayLegs.length > 0 ? formatDuration(driveMin) : '-',
      night: nightOf(trip, day)?.name ?? '-',
    };
  });

  const days: RoadbookDay[] = trip.days.map((day) => {
    const dt = dayTotals(trip, day, legs, settings.dayStartTime);
    const sun = daySun(trip, day);
    const dayWeather = weather[day.index];
    const weatherLabel =
      dayWeather?.status === 'forecast' ? formatWeather(dayWeather) : null;
    const night = nightOf(trip, day);
    const backups = trip.hikes
      .filter(({ id }) => day.backupHikeIds.includes(id))
      .map(
        (h) =>
          `${h.name} (${formatKm(h.stats.distanceKm)}${h.stats.elevationGainM !== null ? `, ${formatElevationGain(h.stats.elevationGainM)}` : ''})`,
      );

    const totalsParts = [
      ...(dt.hikingKm > 0 ? [`Marche ${formatKm(dt.hikingKm)}`, formatElevationGain(dt.elevationGainM)] : []),
      ...(dt.drivingMin > 0 ? [`Route ${formatDuration(dt.drivingMin)} (${formatKm(dt.drivingKm)})`] : []),
      ...(dt.activeMin > 0 ? [`Fin ~ ${dt.estimatedEndTime}`] : []),
    ];

    const nightDetails = night
      ? [
          ...(night.bookingStatus ? [BOOKING_LABELS[night.bookingStatus]] : []),
          ...(night.price !== undefined ? [`${night.price} €`] : []),
          ...(trip.travelers.withDog ? [`Chiens : ${PLACE_DOG_LABELS[night.dogPolicy ?? 'unknown']}`] : []),
        ].join(' · ')
      : '';

    return {
      index: day.index,
      dateLabel: formatDay(day.date),
      title: day.title?.trim() || null,
      totalsLabel: totalsParts.length > 0 ? totalsParts.join(' · ') : 'Journée libre',
      sunLabel: sun
        ? `Soleil : ${formatClock(sun.sunriseMin)} -> ${formatClock(sun.sunsetMin)}`
        : null,
      weatherLabel,
      alerts: alerts
        .filter((a) => a.dayIndex === day.index && a.code !== 'A6')
        .map((a) => a.message),
      entries: buildDayEntries(trip, day, legs, settings.dayStartTime),
      night: night
        ? {
            name: night.name,
            detail: nightDetails,
            coords: formatCoords(night.location.lat, night.location.lng),
            notes: night.notes?.trim() || null,
          }
        : null,
      backups,
      notes: day.notes?.trim() || null,
    };
  });

  const lodgings = trip.places
    .filter(({ type }) => type === 'lodging')
    .map((place) => {
      const nights = trip.days.filter((day) => nightOf(trip, day)?.id === place.id).length;
      return {
        name: place.name,
        nights: String(nights),
        price: place.price === undefined ? '-' : `${place.price} €`,
        status: place.bookingStatus ? BOOKING_LABELS[place.bookingStatus] : '-',
        dogs: PLACE_DOG_LABELS[place.dogPolicy ?? 'unknown'],
      };
    });

  const checks = alerts.filter(({ level }) => level !== 'info').map(({ message }) => message);

  const budgetRows =
    budget.total > 0
      ? [
          ...budget.byCategory.map(({ category, amount }) => ({
            label: EXPENSE_LABELS[category],
            amount: `${amount} €`,
          })),
          { label: 'Total estimé', amount: `${budget.total} €` },
        ]
      : [];

  return {
    title: trip.name,
    dateRange: formatDateRange(trip.startDate, trip.endDate),
    daysSummary: `${daysCount} ${daysCount > 1 ? 'jours' : 'jour'} / ${nightsCount} ${nightsCount > 1 ? 'nuits' : 'nuit'}`,
    routeSummary:
      departure && arrival && departure !== arrival
        ? `${departure} -> ${arrival}`
        : departure
          ? `Départ / retour : ${departure}`
          : null,
    badges,
    generatedDate: generatedAt.toISOString().slice(0, 10),
    kpis: {
      hikingKm: formatKm(totals.hikingKm),
      elevationGainM: formatElevationGain(totals.elevationGainM),
      hikingDuration: formatDuration(totals.hikingMin),
      drivingKm: formatKm(totals.drivingKm),
      drivingDuration: formatDuration(totals.drivingMin),
      budgetTotal: budget.total > 0 ? `${budget.total} €` : null,
    },
    overviewRows,
    days,
    lodgings,
    checks,
    budget: budgetRows,
    checklist: (trip.checklist ?? []).map(({ label, done }) => ({ label, done })),
  };
}
