import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMiniMonthGrid,
  computeTopServicesBreakdown,
  pickDefaultSelectedAppointmentId,
  shiftCalendarMonth,
} from './calendarGrid';
import { Appointment } from '../types';

function makeApt(overrides: Partial<Appointment>): Appointment {
  return {
    id: 'apt-1',
    ownerId: 'local',
    clientId: 'cli-1',
    clientName: 'ნინო ბერიძე',
    clientPhone: '+995599000001',
    city: 'თბილისი',
    district: 'ვაკე',
    street: 'აბაშიძის 10',
    apartment: '',
    accessNotes: '',
    lat: 41.7,
    lng: 44.77,
    date: '2026-12-20',
    startMinutes: 600,
    serviceIds: ['s1'],
    serviceNames: ['გელ-ლაქი + მოხსნა'],
    baseDurationMinutes: 60,
    bufferMinutes: 0,
    useBuffer: false,
    totalDurationMinutes: 60,
    price: 70,
    paidParking: false,
    parkingCost: 0,
    travelKm: 2,
    travelMinutes: 10,
    travelCost: 0,
    transportMode: 'car',
    travelSource: 'offline',
    calendarEventId: '',
    notes: '',
    status: 'scheduled',
    ...overrides,
  };
}

test('buildMiniMonthGrid generates 42 Monday-first cells with accurate booking dots and excludes cancelled', () => {
  const appointments: Appointment[] = [
    makeApt({ id: 'a1', date: '2026-12-20', status: 'scheduled' }),
    makeApt({ id: 'a2', date: '2026-12-20', status: 'completed' }),
    makeApt({ id: 'a3', date: '2026-12-20', status: 'cancelled' }),
    makeApt({ id: 'a4', date: '2026-12-25', status: 'scheduled' }),
  ];

  // December 2026 starts on Tuesday (index 1 in Mon..Sun)
  const grid = buildMiniMonthGrid(2026, 11, '2026-12-20', '2026-12-20', appointments);
  assert.equal(grid.cells.length, 42);
  assert.equal(grid.cells[0].iso, '2026-11-30');
  assert.equal(grid.cells[0].inCurrentMonth, false);
  assert.equal(grid.cells[1].iso, '2026-12-01');
  assert.equal(grid.cells[1].inCurrentMonth, true);

  const dec20 = grid.cells.find((c) => c.iso === '2026-12-20');
  assert.ok(dec20);
  assert.equal(dec20.isToday, true);
  assert.equal(dec20.isSelected, true);
  assert.equal(dec20.bookingCount, 2); // excludes cancelled

  const dec25 = grid.cells.find((c) => c.iso === '2026-12-25');
  assert.ok(dec25);
  assert.equal(dec25.bookingCount, 1);
});

test('shiftCalendarMonth rolls over year boundaries cleanly', () => {
  assert.deepEqual(shiftCalendarMonth(2026, 11, 1), { year: 2027, monthIndex: 0 });
  assert.deepEqual(shiftCalendarMonth(2026, 0, -1), { year: 2025, monthIndex: 11 });
});

test('pickDefaultSelectedAppointmentId prioritizes first scheduled visit, then falls back to first visit', () => {
  const completed = makeApt({ id: 'c1', status: 'completed', startMinutes: 600 });
  const upcoming = makeApt({ id: 'u1', status: 'scheduled', startMinutes: 720 });
  assert.equal(pickDefaultSelectedAppointmentId([completed, upcoming]), 'u1');
  assert.equal(pickDefaultSelectedAppointmentId([completed]), 'c1');
  assert.equal(pickDefaultSelectedAppointmentId([]), null);
});

test('computeTopServicesBreakdown counts and apportions revenue sorted by frequency', () => {
  const appointments: Appointment[] = [
    makeApt({ id: 'a1', serviceNames: ['გელ-ლაქი', 'ფრენჩი'], price: 100 }),
    makeApt({ id: 'a2', serviceNames: ['გელ-ლაქი'], price: 60 }),
    makeApt({ id: 'a3', serviceNames: ['პედიკური'], price: 90, status: 'cancelled' }),
  ];

  const rows = computeTopServicesBreakdown(appointments);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, 'გელ-ლაქი');
  assert.equal(rows[0].count, 2);
  assert.equal(rows[0].revenue, 110);
  assert.equal(rows[1].name, 'ფრენჩი');
  assert.equal(rows[1].count, 1);
  assert.equal(rows[1].revenue, 50);
});
