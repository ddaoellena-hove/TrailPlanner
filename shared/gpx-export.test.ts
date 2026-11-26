import { describe, expect, it } from 'vitest';
import { buildTripGpxXml, tripGpxFileName } from './gpx-export';
import { DEFAULT_SETTINGS, type Hike, type ItineraryLeg, type Place, type Trip } from './schema';
import { generateDays, updateDay } from './trip';

const originPlace: Place = {
  id: '00000000-0000-4000-8000-000000000001',
  type: 'parking',
  name: 'Parking Col & Vue <Nord>',
  location: { lat: 44.7, lng: 5.9 },
  notes: 'Place gratuite',
};

const hotelPlace: Place = {
  id: '00000000-0000-4000-8000-000000000002',
  type: 'lodging',
  name: 'Gîte du Festre',
  location: { lat: 44.71, lng: 5.92 },
  bookingStatus: 'booked',
};

const hike1: Hike = {
  id: '10000000-0000-4000-8000-000000000001',
  name: 'Boucle des Crêtes & Aiguilles',
  alltrailsUrl: 'https://www.alltrails.com/trail/france/test',
  gpxFile: 'gpx/h1.gpx',
  kind: 'loop',
  stats: {
    distanceKm: 10.2,
    elevationGainM: 650,
    elevationLossM: 650,
    maxAltitudeM: 1850,
    minAltitudeM: 1200,
    estimatedDurationMin: 240,
    profile: [
      { distKm: 0, altM: 1200, lat: 44.7, lng: 5.9 },
      { distKm: 5, altM: 1850, lat: 44.72, lng: 5.91 },
    ],
  },
  start: { lat: 44.7, lng: 5.9 },
  end: { lat: 44.7, lng: 5.9 },
  dogPolicy: 'allowed',
};

const hike2: Hike = {
  ...hike1,
  id: '10000000-0000-4000-8000-000000000002',
  name: 'Lac du Vallon',
  gpxFile: 'gpx/h2.gpx',
  start: { lat: 44.73, lng: 5.93 },
  end: { lat: 44.73, lng: 5.93 },
};

const backupHike: Hike = {
  ...hike1,
  id: '10000000-0000-4000-8000-000000000003',
  name: 'Sentier de repli',
  gpxFile: 'gpx/h3.gpx',
};

const baseTrip: Trip = {
  schemaVersion: 1,
  id: '20000000-0000-4000-8000-000000000001',
  slug: 'devoluy-champsaur',
  name: 'Dévoluy & Champsaur',
  startDate: '2027-07-01',
  endDate: '2027-07-02',
  origin: {
    id: '00000000-0000-4000-8000-000000000090',
    type: 'poi',
    name: 'Lyon',
    location: { lat: 45.75, lng: 4.85 },
  },
  destination: {
    id: '00000000-0000-4000-8000-000000000091',
    type: 'poi',
    name: 'Grenoble',
    location: { lat: 45.18, lng: 5.72 },
  },
  travelers: { withDog: true, electricVehicle: false },
  hikes: [hike1, hike2, backupHike],
  places: [originPlace, hotelPlace],
  days: generateDays('2027-07-01', '2027-07-02'),
  createdAt: '2026-11-27T00:00:00Z',
  updatedAt: '2026-11-27T00:00:00Z',
};

let trip: Trip = {
  ...baseTrip,
  days: [
    {
      ...baseTrip.days[0]!,
      stops: [
        { id: 's1', kind: 'hike', hikeId: hike1.id, departurePlaceId: originPlace.id },
        { id: 's2', kind: 'place', placeId: originPlace.id },
      ],
      nightPlaceId: hotelPlace.id,
      backupHikeIds: [backupHike.id],
    },
    {
      ...baseTrip.days[1]!,
      stops: [{ id: 's3', kind: 'hike', hikeId: hike2.id }],
    },
  ],
};
trip = updateDay(trip, 1, { title: 'Col du Festre' });
void DEFAULT_SETTINGS;

const legs: ItineraryLeg[] = [
  {
    dayIndex: 1,
    stopId: 's1',
    phase: 'enter',
    fromName: 'Lyon',
    toName: hike1.name,
    from: { lat: 45.75, lng: 4.85 },
    to: hike1.start,
    distanceKm: 135,
    durationMin: 110,
    geometry: {
      type: 'LineString',
      coordinates: [
        [4.85, 45.75],
        [5.9, 44.7],
      ],
    },
    source: 'ors',
    trailToStay: false,
  },
];

describe('export GPX V2 (fusionné & par jour)', () => {
  it('génère des noms de fichiers propres pour le voyage complet et par jour', () => {
    expect(tripGpxFileName({ name: 'Dévoluy & Champsaur' })).toBe('Devoluy-Champsaur.gpx');
    expect(tripGpxFileName({ name: 'Dévoluy & Champsaur' }, 2)).toBe('Devoluy-Champsaur-J2.gpx');
  });

  it('exporte tout le voyage fusionné avec altitudes, waypoints dédupliqués et échappement XML', () => {
    const result = buildTripGpxXml(
      trip,
      {
        [hike1.id]: [
          { lat: 44.7, lng: 5.9, altM: 1200 },
          { lat: 44.72, lng: 5.91, altM: 1850 },
        ],
        [hike2.id]: [
          { lat: 44.73, lng: 5.93, altM: null },
          { lat: 44.74, lng: 5.94, altM: null },
        ],
      },
      legs,
      { exportedAt: new Date('2026-11-27T00:00:00Z') },
    );

    expect(result.fileName).toBe('Devoluy-Champsaur.gpx');
    expect(result.trackCount).toBe(2);
    expect(result.xml).toContain('<name>Dévoluy &amp; Champsaur</name>');
    expect(result.xml).toContain('<name>Parking Col &amp; Vue &lt;Nord&gt;</name>');
    expect(result.xml).toContain('<name>J1 · Boucle des Crêtes &amp; Aiguilles</name>');
    expect(result.xml).toContain('<name>J2 · Lac du Vallon</name>');
    expect(result.xml).toContain('<ele>1200.0</ele>');
    // origin + destination + originPlace (dédupliqué) + hotelPlace + 2 départs de randos = 6
    expect(result.waypointCount).toBe(6);
    expect(result.xml.match(/Parking Col &amp; Vue &lt;Nord&gt;/g)).toHaveLength(1);
  });

  it('exporte uniquement le jour demandé et inclut replis/trajets sur option', () => {
    const day1Only = buildTripGpxXml(trip, {}, legs, {
      dayIndex: 1,
      includeBackups: true,
      includeDrives: true,
    });
    expect(day1Only.fileName).toBe('Devoluy-Champsaur-J1.gpx');
    expect(day1Only.trackCount).toBe(3); // hike1 + backup + 1 leg
    expect(day1Only.xml).toContain('J1 · Boucle des Crêtes &amp; Aiguilles');
    expect(day1Only.xml).toContain('J1 (repli) · Sentier de repli');
    expect(day1Only.xml).toContain('J1 · Route : Lyon → Boucle des Crêtes &amp; Aiguilles');
    expect(day1Only.xml).not.toContain('Lac du Vallon');
    expect(day1Only.xml).not.toContain('Grenoble');
  });

  it('lève une erreur si le jour demandé est inexistant', () => {
    expect(() => buildTripGpxXml(trip, {}, legs, { dayIndex: 99 })).toThrow('Jour J99 introuvable');
  });
});
