import { describe, expect, it } from 'vitest';
import { computeAlerts } from './alerts';
import { buildRoadbook, roadbookFileName, sanitizePdfText } from './roadbook';
import { DEFAULT_SETTINGS, type Hike, type ItineraryLeg, type Place, type Trip } from './schema';
import { generateDays } from './trip';

const hotel: Place = {
  id: '00000000-0000-4000-8000-000000000010',
  type: 'lodging',
  name: 'Refuge de l’Œil',
  location: { lat: 44.71, lng: 5.92 },
  price: 85,
  bookingStatus: 'to-book',
  dogPolicy: 'allowed',
  notes: 'Arrivée avant 19 h 🏔️',
};

const hike: Hike = {
  id: '10000000-0000-4000-8000-000000000010',
  name: 'Crête du Col',
  gpxFile: 'gpx/h1.gpx',
  kind: 'loop',
  stats: {
    distanceKm: 12.4,
    elevationGainM: 1250,
    elevationLossM: 1250,
    maxAltitudeM: 2100,
    minAltitudeM: 1100,
    estimatedDurationMin: 270,
    profile: [],
  },
  start: { lat: 44.7, lng: 5.9 },
  end: { lat: 44.7, lng: 5.9 },
  dogPolicy: 'leash',
  notes: 'Vue panoramique → sommet',
};

const trip: Trip = {
  schemaVersion: 1,
  id: '20000000-0000-4000-8000-000000000010',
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
    name: 'Lyon',
    location: { lat: 45.75, lng: 4.85 },
  },
  travelers: { withDog: true, electricVehicle: false },
  hikes: [hike],
  places: [hotel],
  days: [
    {
      ...generateDays('2027-07-01', '2027-07-02')[0]!,
      title: 'Col du Festre',
      stops: [{ id: 's1', kind: 'hike', hikeId: hike.id }],
      nightPlaceId: hotel.id,
      notes: 'Pensez aux bâtons',
    },
    generateDays('2027-07-01', '2027-07-02')[1]!,
  ],
  expenses: [{ id: 'e1', category: 'toll', label: 'Péage A51', amount: 24 }],
  checklist: [
    { id: 'c1', label: 'Frontale', done: true },
    { id: 'c2', label: 'Gamelle chien', done: false },
  ],
  createdAt: '2026-11-27T00:00:00Z',
  updatedAt: '2026-11-27T00:00:00Z',
};

const legs: ItineraryLeg[] = [
  {
    dayIndex: 1,
    stopId: 's1',
    phase: 'enter',
    fromName: 'Lyon',
    toName: hike.name,
    from: { lat: 45.75, lng: 4.85 },
    to: hike.start,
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

describe('roadbook V2', () => {
  it('sanitizePdfText normalise les caractères hors WinAnsi et garde le français et €', () => {
    expect(sanitizePdfText('1\u202f250\u00a0m D+ · Lyon → Col − 5 % 🏔️')).toBe(
      '1 250 m D+ · Lyon -> Col - 5 %',
    );
    expect(sanitizePdfText('Refuge de l’Œil — « Top » · 85 € · ≥ 2 ★')).toBe(
      "Refuge de l'Œil - « Top » · 85 € · >= 2 *",
    );
  });

  it('roadbookFileName produit un nom PDF sûr', () => {
    expect(roadbookFileName({ name: 'Dévoluy & Champsaur' })).toBe('Roadbook-Devoluy-Champsaur.pdf');
  });

  it('buildRoadbook agrège synthèse, jours, hébergements, budget et checklist', () => {
    const alerts = computeAlerts(trip, legs, DEFAULT_SETTINGS);
    const roadbook = buildRoadbook(
      trip,
      legs,
      alerts,
      DEFAULT_SETTINGS,
      {
        1: {
          status: 'forecast',
          code: 0,
          tempMinC: 9,
          tempMaxC: 21,
          precipitationMm: 0,
          windKmh: 12,
        },
      },
      new Date('2026-11-27T00:00:00Z'),
    );

    expect(roadbook.title).toBe('Dévoluy & Champsaur');
    expect(roadbook.daysSummary).toBe('2 jours / 1 nuit');
    expect(roadbook.badges).toEqual(['Avec chien']);
    expect(roadbook.kpis.budgetTotal).toBe('109 €');
    expect(roadbook.overviewRows).toHaveLength(2);
    expect(roadbook.days[0]?.weatherLabel).toContain('Ciel clair');
    expect(roadbook.days[0]?.entries.map((e) => e.kind)).toEqual(['drive', 'hike']);
    expect(roadbook.days[0]?.night?.name).toBe('Refuge de l’Œil');
    expect(roadbook.lodgings).toHaveLength(1);
    expect(roadbook.budget.at(-1)).toEqual({ label: 'Total estimé', amount: '109 €' });
    expect(roadbook.checklist).toEqual([
      { label: 'Frontale', done: true },
      { label: 'Gamelle chien', done: false },
    ]);
  });
});
