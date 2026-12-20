import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterAndGroupBookings,
  formatBookingDateShortKa,
  formatMonthYearKa,
} from './bookingsFilter';
import { Appointment } from '../types';

function makeApt(overrides: Partial<Appointment>): Appointment {
  return {
    id: overrides.id || 'apt-1',
    ownerId: 'u1',
    clientId: 'c1',
    clientName: overrides.clientName || 'ნინო ბერიძე',
    clientPhone: overrides.clientPhone || '+995 599 11 22 33',
    city: overrides.city || 'თბილისი',
    district: overrides.district || 'საბურთალო',
    street: overrides.street || 'პეკინის 24',
    apartment: '',
    accessNotes: '',
    lat: 41.72,
    lng: 44.77,
    date: overrides.date || '2026-12-20',
    startMinutes: overrides.startMinutes ?? 600,
    serviceIds: ['s1'],
    serviceNames: overrides.serviceNames || ['გელ-ლაქი'],
    baseDurationMinutes: 60,
    bufferMinutes: 10,
    useBuffer: false,
    totalDurationMinutes: overrides.totalDurationMinutes ?? 60,
    paidParking: false,
    parkingCost: 0,
    price: overrides.price ?? 70,
    travelKm: 2,
    travelMinutes: 10,
    travelCost: 1,
    travelSource: 'offline',
    transportMode: 'car',
    calendarEventId: '',
    notes: '',
    status: overrides.status || 'scheduled',
  };
}

test('formatMonthYearKa formats Georgian month and year cleanly', () => {
  assert.equal(formatMonthYearKa('2026-12'), 'დეკემბერი 2026');
  assert.equal(formatMonthYearKa('2027-01'), 'იანვარი 2027');
  assert.equal(formatMonthYearKa('2027-05'), 'მაისი 2027');
});

test('formatBookingDateShortKa highlights today and formats future dates cleanly', () => {
  assert.equal(formatBookingDateShortKa('2026-12-20', '2026-12-20'), 'დღეს · 20 დეკ');
  assert.equal(formatBookingDateShortKa('2027-01-15', '2026-12-20'), '15 იან, პარ');
});

test('filterAndGroupBookings groups across multiple months chronologically and excludes cancelled', () => {
  const list: Appointment[] = [
    makeApt({ id: 'past-done', date: '2026-11-10', startMinutes: 600, status: 'completed', clientName: 'ანა' }),
    makeApt({ id: 'today-past', date: '2026-12-20', startMinutes: 540, totalDurationMinutes: 60, status: 'scheduled', clientName: 'თამარ' }), // 09:00-10:00 (ended before 11:00)
    makeApt({ id: 'today-future', date: '2026-12-20', startMinutes: 720, status: 'scheduled', clientName: 'მარიამ' }), // 12:00
    makeApt({ id: 'next-month', date: '2027-01-14', startMinutes: 630, status: 'scheduled', clientName: 'ელენე', district: 'ვაკე' }),
    makeApt({ id: 'cancelled-1', date: '2027-02-01', startMinutes: 600, status: 'cancelled', clientName: 'გაუქმებული' }),
  ];

  const upcoming = filterAndGroupBookings(list, {
    filter: 'upcoming',
    searchQuery: '',
    todayIso: '2026-12-20',
    nowMinutes: 660, // 11:00
  });

  assert.deepEqual(upcoming.counts, { upcoming: 2, all: 4, completed: 1 });
  assert.equal(upcoming.totalVisible, 2);
  assert.equal(upcoming.groups.length, 2);
  assert.equal(upcoming.groups[0].label, 'დეკემბერი 2026');
  assert.equal(upcoming.groups[0].items[0].id, 'today-future');
  assert.equal(upcoming.groups[1].label, 'იანვარი 2027');
  assert.equal(upcoming.groups[1].items[0].id, 'next-month');

  const allRes = filterAndGroupBookings(list, {
    filter: 'all',
    searchQuery: '',
    todayIso: '2026-12-20',
    nowMinutes: 660,
  });
  assert.equal(allRes.totalVisible, 4);
  assert.equal(allRes.groups.length, 3);
  assert.equal(allRes.groups[0].label, 'ნოემბერი 2026');

  const completedRes = filterAndGroupBookings(list, {
    filter: 'completed',
    searchQuery: '',
    todayIso: '2026-12-20',
    nowMinutes: 660,
  });
  assert.equal(completedRes.totalVisible, 1);
  assert.equal(completedRes.groups[0].items[0].id, 'past-done');
});

test('filterAndGroupBookings searches by client name, district, and phone digits', () => {
  const list: Appointment[] = [
    makeApt({ id: 'a1', clientName: 'სალომე კაპანაძე', clientPhone: '+995 577 88 99 00', district: 'ვერა', date: '2027-01-05' }),
    makeApt({ id: 'a2', clientName: 'ნინო ბერიძე', clientPhone: '+995 599 11 22 33', district: 'საბურთალო', date: '2027-01-06' }),
  ];

  const byDistrict = filterAndGroupBookings(list, {
    filter: 'all',
    searchQuery: 'ვერა',
    todayIso: '2026-12-20',
    nowMinutes: 600,
  });
  assert.equal(byDistrict.totalVisible, 1);
  assert.equal(byDistrict.groups[0].items[0].id, 'a1');

  const byPhone = filterAndGroupBookings(list, {
    filter: 'all',
    searchQuery: '5778899',
    todayIso: '2026-12-20',
    nowMinutes: 600,
  });
  assert.equal(byPhone.totalVisible, 1);
  assert.equal(byPhone.groups[0].items[0].id, 'a1');
});
