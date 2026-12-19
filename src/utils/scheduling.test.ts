import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeBidirectionalFit,
  calculateHourlyParking,
  calculateTravelCost,
  computeCascadeShifts,
  estimateOfflineRoute,
  filterCities,
  filterDistricts,
  filterStreets,
  formatDurationKa,
  minutesToTime,
} from './scheduling';
import { createDefaultSettings } from '../data/sampleData';
import { Appointment } from '../types';

function makeApt(overrides: Partial<Appointment>): Appointment {
  return {
    id: 'apt-1',
    ownerId: 'u1',
    clientId: 'c1',
    clientName: 'ნინო',
    clientPhone: '+995 599 00 00 00',
    city: 'თბილისი',
    district: 'საბურთალო',
    street: 'პეკინის გამზირი 24',
    apartment: '',
    accessNotes: '',
    lat: 41.7248,
    lng: 44.7736,
    date: '2026-12-20',
    startMinutes: 600,
    serviceIds: ['srv-1'],
    serviceNames: ['გელ-ლაქი'],
    baseDurationMinutes: 60,
    bufferMinutes: 15,
    useBuffer: false,
    totalDurationMinutes: 60,
    paidParking: true,
    parkingCost: 1,
    price: 55,
    travelKm: 3,
    travelMinutes: 12,
    travelCost: 0.5,
    travelSource: 'offline',
    transportMode: 'car',
    calendarEventId: '',
    notes: '',
    status: 'scheduled',
    ...overrides,
  };
}

test('Georgia live autocomplete filters cities, districts, and streets accurately', () => {
  const cities = filterCities('რუს');
  assert.equal(cities[0].name, 'რუსთავი');

  const tbilisiDistricts = filterDistricts('თბილისი', 'საბ');
  assert.equal(tbilisiDistricts[0].name, 'საბურთალო');

  const tbilisiStreets = filterStreets('თბილისი', '', 'რუს');
  const streetNames = tbilisiStreets.map((s) => s.name);
  assert.ok(streetNames.includes('რუსთაველის გამზირი'));
  assert.ok(streetNames.includes('რუსთავის გზატკეცილი'));
});

test('Hourly parking bills Math.ceil(totalMins / 60) * rate ONLY for own car + paidParking', () => {
  assert.equal(calculateHourlyParking(60, 1, 'car', true), 1);
  assert.equal(calculateHourlyParking(75, 1, 'car', true), 2);
  assert.equal(calculateHourlyParking(135, 1, 'car', true), 3);
  assert.equal(calculateHourlyParking(120, 1.5, 'car', true), 3);
  assert.equal(calculateHourlyParking(135, 1, 'car', false), 0);
  assert.equal(calculateHourlyParking(135, 1, 'taxi', true), 0);
  assert.equal(calculateHourlyParking(135, 1, 'transit', true), 0);
});

test('Transport cost & transit 1.45x travel duration', () => {
  const settings = createDefaultSettings();
  // 100km at 5.5 L/100km * 3.20 GEL/L = 17.60 GEL
  assert.equal(calculateTravelCost(100, 'car', settings), 17.6);
  assert.equal(calculateTravelCost(10, 'taxi', settings), 12);
  assert.equal(calculateTravelCost(10, 'transit', settings), 1);

  const carRoute = estimateOfflineRoute({ lat: 41.7248, lng: 44.7736 }, { lat: 41.7082, lng: 44.7659 }, 'car');
  const transitRoute = estimateOfflineRoute({ lat: 41.7248, lng: 44.7736 }, { lat: 41.7082, lng: 44.7659 }, 'transit');
  assert.ok(transitRoute.durationMinutes > carRoute.durationMinutes);
});

test('Bidirectional squeeze-in checker detects previous conflict & suggests 5-min rounded start', () => {
  const settings = createDefaultSettings();
  const prevA = makeApt({
    id: 'apt-a',
    clientName: 'ნინო ბერიძე',
    startMinutes: 600, // 10:00
    totalDurationMinutes: 80, // ends 11:20
  });
  const nextB = makeApt({
    id: 'apt-b',
    clientName: 'მარიამ კალანდაძე',
    startMinutes: 900, // 15:00
    totalDurationMinutes: 90,
  });

  // Proposed start 11:25 conflicts with prevA (11:20 + travel 12 + setup 10 = 11:42 -> rounded 11:45)
  const analysis = analyzeBidirectionalFit({
    date: '2026-12-20',
    proposedStartMinutes: 685, // 11:25
    totalDurationMinutes: 60,
    targetCoords: { lat: 41.7082, lng: 44.7659 },
    dayAppointments: [prevA, nextB],
    settings,
    routeOverrideFromPrev: { distanceKm: 3.1, durationMinutes: 12, source: 'offline' },
    routeOverrideToNext: { distanceKm: 2.0, durationMinutes: 10, source: 'offline' },
  });

  assert.equal(analysis.verdict, 'conflict');
  assert.equal(analysis.prevConflict, true);
  assert.equal(analysis.suggestedStartMinutes, 705); // 11:45
  assert.equal(minutesToTime(analysis.suggestedStartMinutes!), '11:45');
  assert.equal(analysis.requiredShiftBMinutes, 0);
});

test('Bidirectional checker excludes edited appointment and computes requiredShiftB > 0 only on real overlap', () => {
  const settings = createDefaultSettings();
  const selfApt = makeApt({
    id: 'apt-self',
    clientName: 'ნინო',
    startMinutes: 600,
    totalDurationMinutes: 90,
  });
  const nextB = makeApt({
    id: 'apt-b',
    clientName: 'თამარ',
    startMinutes: 710, // 11:50
    totalDurationMinutes: 60,
  });

  // Editing apt-self to last 105 mins (ends 11:45) + 15 min travel + 10 min setup = 12:10 vs B 11:50 -> 20 min overlap
  const analysis = analyzeBidirectionalFit({
    date: '2026-12-20',
    proposedStartMinutes: 600,
    totalDurationMinutes: 105,
    targetCoords: { lat: 41.7248, lng: 44.7736 },
    dayAppointments: [selfApt, nextB],
    settings,
    editingAppointmentId: 'apt-self',
    routeOverrideToNext: { distanceKm: 4.0, durationMinutes: 15, source: 'offline' },
  });

  assert.equal(analysis.prevAppointment, null);
  assert.equal(analysis.verdict, 'conflict');
  assert.equal(analysis.requiredShiftBMinutes, 20);
  assert.equal(formatDurationKa(analysis.requiredShiftBMinutes), '20 წთ');
});

test('Cascade detection detects B -> C collision and shifts C automatically', () => {
  const settings = createDefaultSettings();
  const aptB = makeApt({
    id: 'apt-b',
    clientName: 'მარიამი',
    startMinutes: 780, // 13:00 - 14:30
    totalDurationMinutes: 90,
    lat: 41.7082,
    lng: 44.7659,
  });
  const aptC = makeApt({
    id: 'apt-c',
    clientName: 'თამარი',
    startMinutes: 900, // 15:00 - 16:00
    totalDurationMinutes: 60,
    lat: 41.7052,
    lng: 44.7824,
  });

  // Shifting B by 45 mins moves B to 13:45 - 15:15 -> collides with C at 15:00!
  const cascade = computeCascadeShifts(aptB, 45, [aptB, aptC], settings);
  assert.equal(cascade.length, 2);
  assert.equal(cascade[0].appointmentId, 'apt-b');
  assert.equal(cascade[0].newStartMinutes, 825); // 13:45
  assert.equal(cascade[1].appointmentId, 'apt-c');
  assert.ok(cascade[1].newStartMinutes > 915);
  assert.equal(cascade[1].newStartMinutes % 5, 0);
});
