import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultSettings } from '../data/sampleData';
import { Appointment } from '../types';
import {
  buildDailyScheduleMetrics,
  calculateProfitMarginPct,
} from './scheduleSummary';

function makeApt(overrides: Partial<Appointment>): Appointment {
  return {
    id: 'apt-1',
    ownerId: 'u1',
    clientId: 'c1',
    clientName: 'ნინო',
    clientPhone: '+995 599 11 22 33',
    city: 'თბილისი',
    district: 'საბურთალო',
    street: 'პეკინის 20',
    apartment: '',
    accessNotes: '',
    lat: 41.725,
    lng: 44.77,
    date: '2026-12-20',
    startMinutes: 600, // 10:00
    serviceIds: ['s1'],
    serviceNames: ['გელ-ლაქი + მოხსნა'],
    baseDurationMinutes: 90,
    bufferMinutes: 10,
    useBuffer: false,
    totalDurationMinutes: 90,
    paidParking: true,
    parkingCost: 2,
    price: 110,
    travelKm: 4.0,
    travelMinutes: 14,
    travelCost: 0,
    travelSource: 'offline',
    transportMode: 'car',
    calendarEventId: '',
    notes: '',
    status: 'scheduled',
    ...overrides,
  };
}

test('buildDailyScheduleMetrics calculates totals and finds best open gap between districts', () => {
  const settings = createDefaultSettings('u1');
  const apt1 = makeApt({
    id: 'a1',
    district: 'საბურთალო',
    startMinutes: 600, // 10:00 - 11:30
    totalDurationMinutes: 90,
    price: 110,
    lat: 41.725,
    lng: 44.77,
  });
  const apt2 = makeApt({
    id: 'a2',
    district: 'ვაკე',
    startMinutes: 810, // 13:30 - 14:30 (large gap after 11:30)
    totalDurationMinutes: 60,
    price: 80,
    lat: 41.709,
    lng: 44.757,
  });
  const apt3 = makeApt({
    id: 'a3',
    district: 'ვერა',
    startMinutes: 880, // 14:40 (tight leg after 14:30)
    totalDurationMinutes: 60,
    price: 70,
    lat: 41.705,
    lng: 44.785,
  });

  const { enriched, summary } = buildDailyScheduleMetrics([apt3, apt1, apt2], settings);

  assert.equal(summary.visits, 3);
  assert.equal(summary.revenue, 260);
  assert.ok(summary.totalDistanceKm > 0);
  assert.ok(summary.totalTravelMinutes > 0);
  assert.equal(
    summary.netProfit,
    Math.round(summary.revenue - enriched.reduce((s, e) => s + e.legCost + e.parking, 0))
  );
  assert.ok(summary.bestGap !== null);
  assert.equal(summary.bestGap?.fromDistrict, 'საბურთალო');
  assert.equal(summary.bestGap?.toDistrict, 'ვაკე');
  assert.ok((summary.bestGap?.gapMinutes ?? 0) >= 60);
  assert.equal(enriched[2].isTight, true);
});

test('buildDailyScheduleMetrics returns null bestGap when schedule has no large gaps', () => {
  const settings = createDefaultSettings('u1');
  const apt1 = makeApt({ id: 'a1', startMinutes: 600, totalDurationMinutes: 60 });
  const apt2 = makeApt({ id: 'a2', startMinutes: 675, totalDurationMinutes: 60 });

  const { summary } = buildDailyScheduleMetrics([apt1, apt2], settings);
  assert.equal(summary.bestGap, null);
});

test('calculateProfitMarginPct computes bounded percentages safely', () => {
  assert.equal(calculateProfitMarginPct(0, 0), 0);
  assert.equal(calculateProfitMarginPct(1000, 910), 91);
  assert.equal(calculateProfitMarginPct(200, -10), 0);
});
