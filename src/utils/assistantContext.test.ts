import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssistantContextSnapshot,
  sanitizeAssistantActions,
} from './assistantContext';
import {
  createDefaultAppointments,
  createDefaultClients,
  createDefaultServices,
  createDefaultSettings,
  getLocalIsoDate,
} from '../data/sampleData';

test('buildAssistantContextSnapshot summarizes today visits, upcoming visits, and accurate net profit', () => {
  const today = getLocalIsoDate(0);
  const appointments = createDefaultAppointments('u1');
  const clients = createDefaultClients('u1');
  const services = createDefaultServices('u1');
  const settings = createDefaultSettings('u1');

  const snapshot = buildAssistantContextSnapshot({
    appointments,
    clients,
    services,
    settings,
    todayIso: today,
    currentMinutes: 690, // 11:30
  });

  assert.equal(snapshot.todayIso, today);
  assert.equal(snapshot.currentTime, '11:30');
  assert.equal(snapshot.todayAppointments.length, 3);
  assert.equal(snapshot.todayAppointments[0].startTime, '10:00');
  assert.equal(snapshot.todayAppointments[1].startTime, '13:30');
  assert.equal(snapshot.upcomingAppointments.length, 3);
  assert.equal(snapshot.analytics.today.visitsCount, 3);
  assert.equal(snapshot.analytics.today.grossGel, 270);
  // Parking: 2 + 3 + 2 = 7; Travel: 0.74 + 0.55 + 0.40 = 1.69 -> total expenses 8.69
  assert.equal(snapshot.analytics.today.expensesGel, 8.69);
  assert.equal(snapshot.analytics.today.netProfitGel, 261.31);
  assert.equal(snapshot.workingHours.start, '09:00');
  assert.equal(snapshot.workingHours.end, '21:00');
});

test('sanitizeAssistantActions filters invalid action types, clamps shiftMinutes, and caps at 3', () => {
  const actions = sanitizeAssistantActions([
    {
      type: 'shift_appointment',
      label: 'გადაწევა +15 წთ',
      appointmentId: 'apt-today-2',
      shiftMinutes: 15,
    },
    {
      type: 'invalid_action',
      label: 'უცნობი',
    },
    {
      type: 'open_whatsapp',
      label: 'WhatsApp მარიამს',
      clientPhone: '+995 577 31 09 44',
      whatsappText: 'გამარჯობა, 15 წუთით დამაგვიანდება',
    },
    {
      type: 'open_booking',
      label: 'ჩაწერა 12:00-ზე',
      date: '2026-05-10',
      startTime: '12:00',
    },
    {
      type: 'open_districts',
      label: 'უბნების ნახვა',
    },
  ]);

  assert.equal(actions.length, 3);
  assert.equal(actions[0].type, 'shift_appointment');
  assert.equal(actions[0].shiftMinutes, 15);
  assert.equal(actions[1].type, 'open_whatsapp');
  assert.equal(actions[2].type, 'open_booking');
  assert.equal(actions[2].date, '2026-05-10');
  assert.equal(actions[2].startTime, '12:00');
});
