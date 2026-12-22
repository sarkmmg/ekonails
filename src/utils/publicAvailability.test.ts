import assert from 'node:assert/strict';
import test from 'node:test';
import { Appointment, CustomerProfile } from '../types';
import {
  buildPublicAvailabilityPayload,
  checkCustomerProfileBookingReadiness,
  computeFreeSlotsForDuration,
  groupCartItemsIntoVisits,
  resolvePublicWorkingHours,
} from './publicAvailability';

function makeApt(partial: Partial<Appointment>): Appointment {
  return {
    id: 'apt-1',
    ownerId: 'admin-1',
    clientId: 'cli-1',
    clientName: 'მარიამ კვარაცხელია',
    clientPhone: '599 11 22 33',
    city: 'თბილისი',
    district: 'საბურთალო',
    street: 'ვაჟა-ფშაველას 10',
    apartment: 'ბ. 12',
    accessNotes: 'კოდი 1234',
    lat: 41.72,
    lng: 44.75,
    date: '2026-12-22',
    startMinutes: 600, // 10:00
    serviceIds: ['svc-1'],
    serviceNames: ['გელ-ლაქი'],
    baseDurationMinutes: 90,
    bufferMinutes: 0,
    useBuffer: false,
    totalDurationMinutes: 90,
    paidParking: false,
    parkingCost: 0,
    price: 70,
    travelKm: 3,
    travelMinutes: 15,
    travelCost: 2,
    travelSource: 'offline',
    transportMode: 'car',
    calendarEventId: '',
    notes: 'საიდუმლო შენიშვნა',
    status: 'scheduled',
    ...partial,
  };
}

test('buildPublicAvailabilityPayload outputs strictly anonymized busy intervals with ZERO PII', () => {
  const payload = buildPublicAvailabilityPayload(
    [
      makeApt({ id: 'a1', date: '2026-12-22', startMinutes: 600, totalDurationMinutes: 90 }),
      makeApt({ id: 'a2', date: '2026-12-22', startMinutes: 660, totalDurationMinutes: 60 }), // overlaps -> merges to 600..720
      makeApt({ id: 'a3', date: '2026-12-22', startMinutes: 900, status: 'cancelled' }), // excluded
      makeApt({ id: 'a4', date: '2026-12-23', startMinutes: -1 }), // timeUnknown -> excluded
    ],
    { workStartTime: '09:00', workEndTime: '20:00', daysOff: ['2026-12-24', '2026-12-20'] },
    '2026-12-22'
  );

  const serialized = JSON.stringify(payload);
  assert.equal(serialized.includes('მარიამ'), false);
  assert.equal(serialized.includes('599'), false);
  assert.equal(serialized.includes('ვაჟა'), false);
  assert.equal(serialized.includes('საიდუმლო'), false);

  assert.deepEqual(payload.restDays, ['2026-12-24']);
  assert.deepEqual(payload.busyByDate['2026-12-22'], [{ startMin: 600, endMin: 720 }]);
  assert.equal(payload.busyByDate['2026-12-23'], undefined);
  assert.equal(payload.workStart, '09:00');
  assert.equal(payload.workEnd, '20:00');
});

test('computeFreeSlotsForDuration skips rest days, busy blocks + buffer, and past hours on today', () => {
  const availability = {
    restDays: ['2026-12-23'],
    busyByDate: {
      '2026-12-22': [{ startMin: 660, endMin: 840 }], // 11:00 - 14:00 (padded 10:45 - 14:15)
    },
    workStart: '09:00',
    workEnd: '18:00',
  };

  const days = computeFreeSlotsForDuration(availability, 90, '2026-12-22', {
    daysAhead: 3,
    nowMinutes: 510, // 08:30 -> earliest today is 09:30 (1h notice); 09:30+90=11:00 > 10:45 so morning skipped!
    travelBufferMinutes: 15,
    stepMinutes: 60,
  });

  // 2026-12-22 should start at 14:15 (after padded busy block)
  assert.equal(days[0].date, '2026-12-22');
  assert.equal(days[0].slots[0].time, '14:15');
  assert.equal(days[0].slots[0].endTime, '15:45');

  // 2026-12-23 is a rest day -> skipped!
  assert.equal(days.some((d) => d.date === '2026-12-23'), false);

  // 2026-12-24 starts cleanly at 09:00
  assert.equal(days[1].date, '2026-12-24');
  assert.equal(days[1].slots[0].time, '09:00');
});

test('groupCartItemsIntoVisits merges same-visit items and separates split visits', () => {
  const groups = groupCartItemsIntoVisits([
    {
      serviceId: 's1',
      serviceName: 'გელ-ლაქი',
      durationMinutes: 60,
      price: 50,
      quantity: 2,
      visitGroupId: 'visit-1',
    },
    {
      serviceId: 's2',
      serviceName: 'პედიკური',
      durationMinutes: 75,
      price: 70,
      quantity: 1,
      visitGroupId: 'visit-2',
    },
  ]);

  assert.equal(groups.length, 2);
  assert.equal(groups[0].totalDurationMinutes, 120);
  assert.equal(groups[0].totalPrice, 100);
  assert.equal(groups[0].serviceSummary, 'გელ-ლაქი ×2');
  assert.equal(groups[1].totalDurationMinutes, 75);
  assert.equal(groups[1].serviceSummary, 'პედიკური');
});

test('checkCustomerProfileBookingReadiness validates Georgian phone, city, district (for Tbilisi), and address', () => {
  const baseProfile: CustomerProfile = {
    uid: 'u1',
    email: 'nino@example.com',
    name: 'ნინო',
    phone: '599 12 34 56',
    city: 'თბილისი',
    district: 'საბურთალო',
    address: 'პეკინის 14',
  };

  assert.equal(checkCustomerProfileBookingReadiness(baseProfile).complete, true);
  assert.equal(
    checkCustomerProfileBookingReadiness({ ...baseProfile, phone: '123' }).missingPhone,
    true
  );
  assert.equal(
    checkCustomerProfileBookingReadiness({ ...baseProfile, address: '' }).missingAddress,
    true
  );
  assert.equal(
    checkCustomerProfileBookingReadiness({ ...baseProfile, district: '' }).missingDistrict,
    true
  );
  // Smaller town without predefined districts should not block on empty district
  assert.equal(
    checkCustomerProfileBookingReadiness({ ...baseProfile, city: 'გუდაური', district: '' }).complete,
    true
  );
});

test('resolvePublicWorkingHours prioritizes config/site_settings, then public_availability/slots, then 09:00–23:00', () => {
  assert.deepEqual(
    resolvePublicWorkingHours(
      { workStart: '10:00', workEnd: '22:30' },
      { workStart: '09:00', workEnd: '21:00', updatedAt: '2026-12-22T00:00:00.000Z' }
    ),
    { workStart: '10:00', workEnd: '22:30', label: '10:00–22:30' }
  );

  assert.deepEqual(
    resolvePublicWorkingHours(
      {},
      { workStart: '09:30', workEnd: '22:00', updatedAt: '2026-12-22T00:00:00.000Z' }
    ),
    { workStart: '09:30', workEnd: '22:00', label: '09:30–22:00' }
  );

  assert.deepEqual(resolvePublicWorkingHours(null, null), {
    workStart: '09:00',
    workEnd: '23:00',
    label: '09:00–23:00',
  });
});
