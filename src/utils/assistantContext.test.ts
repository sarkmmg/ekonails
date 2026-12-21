import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssistantContextSnapshot,
  buildAssistantSystemPrompt,
  computeRemainingFreeSlotsToday,
  computeTodayVisitTimeState,
  formatGeminiErrorKa,
  parseGeminiAssistantReply,
  resolveGeminiClientApiKey,
  sanitizeAssistantActions,
} from './assistantContext';
import {
  createDefaultAppointments,
  createDefaultClients,
  createDefaultServices,
  createDefaultSettings,
  getLocalIsoDate,
} from '../data/sampleData';

function makeTodayTestAppointments(today: string) {
  return [
    {
      id: 'apt-test-1',
      ownerId: 'u1',
      clientId: 'c1',
      clientName: 'დიკა',
      clientPhone: '',
      city: 'თბილისი',
      district: 'საბურთალო',
      street: '',
      apartment: '',
      accessNotes: '',
      lat: 41.7278,
      lng: 44.7495,
      date: today,
      time: '10:00',
      startMinutes: 10 * 60,
      serviceIds: ['srv-1'],
      serviceNames: ['გელ-ლაქი + მოხსნა'],
      baseDurationMinutes: 80,
      bufferMinutes: 15,
      useBuffer: false,
      totalDurationMinutes: 80,
      paidParking: false,
      parkingCost: 2,
      price: 65,
      travelKm: 4,
      travelMinutes: 15,
      travelCost: 1.5,
      travelSource: 'offline' as const,
      transportMode: 'car' as const,
      calendarEventId: '',
      notes: '',
      status: 'scheduled' as const,
    },
    {
      id: 'apt-test-2',
      ownerId: 'u1',
      clientId: 'c2',
      clientName: 'მარინკა',
      clientPhone: '',
      city: 'თბილისი',
      district: 'ვაკე',
      street: '',
      apartment: '',
      accessNotes: '',
      lat: 41.7095,
      lng: 44.7568,
      date: today,
      time: '13:30',
      startMinutes: 13 * 60 + 30,
      serviceIds: ['srv-2'],
      serviceNames: ['დაგრძელება'],
      baseDurationMinutes: 135,
      bufferMinutes: 15,
      useBuffer: false,
      totalDurationMinutes: 135,
      paidParking: false,
      parkingCost: 2,
      price: 120,
      travelKm: 5,
      travelMinutes: 18,
      travelCost: 1.69,
      travelSource: 'offline' as const,
      transportMode: 'car' as const,
      calendarEventId: '',
      notes: '',
      status: 'scheduled' as const,
    },
    {
      id: 'apt-test-3',
      ownerId: 'u1',
      clientId: 'c3',
      clientName: 'ვიტა',
      clientPhone: '',
      city: 'თბილისი',
      district: 'ვერა',
      street: '',
      apartment: '',
      accessNotes: '',
      lat: 41.7042,
      lng: 44.7826,
      date: today,
      time: '16:30',
      startMinutes: 16 * 60 + 30,
      serviceIds: ['srv-3'],
      serviceNames: ['პედიკური'],
      baseDurationMinutes: 90,
      bufferMinutes: 15,
      useBuffer: false,
      totalDurationMinutes: 90,
      paidParking: false,
      parkingCost: 0,
      price: 85,
      travelKm: 4.5,
      travelMinutes: 16,
      travelCost: 1.5,
      travelSource: 'offline' as const,
      transportMode: 'car' as const,
      calendarEventId: '',
      notes: '',
      status: 'scheduled' as const,
    },
  ];
}

test('buildAssistantContextSnapshot summarizes today, real-time visit states, remaining work minutes, and free slots', () => {
  const today = getLocalIsoDate(0);
  const futureApts = createDefaultAppointments('u1')
    .filter((a) => a.date > today && a.status === 'scheduled')
    .slice(0, 3);
  const appointments = [...makeTodayTestAppointments(today), ...futureApts];
  const clients = createDefaultClients('u1');
  const services = createDefaultServices('u1');
  const settings = createDefaultSettings('u1');

  // At 14:10 (850 min): 10:00-11:20 is completed, 13:30-15:45 is in_progress, 16:30-18:00 is upcoming
  const snapshot = buildAssistantContextSnapshot({
    appointments,
    clients,
    services,
    settings,
    todayIso: today,
    currentMinutes: 850, // 14:10
  });

  assert.equal(snapshot.currentDate, today);
  assert.equal(snapshot.todayIso, today);
  assert.equal(snapshot.currentTime, '14:10');
  assert.ok(snapshot.tbilisiDateTime.includes('Asia/Tbilisi'));
  assert.ok(snapshot.currentMonthYear.length > 4);
  assert.equal(snapshot.totalClientsCount, clients.length);
  assert.equal(snapshot.todayAppointments.length, 3);
  assert.equal(snapshot.todayAppointments[0].timeState, 'completed');
  assert.equal(snapshot.todayAppointments[0].timeStateLabelKa, 'დასრულებული / დრო გავიდა');
  assert.equal(snapshot.todayAppointments[1].timeState, 'in_progress');
  assert.equal(snapshot.todayAppointments[1].timeStateLabelKa, 'მიმდინარეობს');
  assert.equal(snapshot.todayAppointments[2].timeState, 'upcoming');
  assert.equal(snapshot.todayAppointments[2].timeStateLabelKa, 'დარჩენილი / მომავალი');
  assert.deepEqual(snapshot.todayStatusCounts, { completed: 1, inProgress: 1, upcoming: 1 });
  // 21:00 (1260) - 14:10 (850) = 410 min = 6 სთ 50 წთ
  assert.equal(snapshot.remainingWorkMinutes, 410);
  assert.equal(snapshot.remainingWorkFormattedKa, '6 სთ 50 წთ');
  assert.deepEqual(snapshot.remainingFreeSlotsToday, [
    { startTime: '15:45', endTime: '16:30', durationMinutes: 45 },
    { startTime: '18:00', endTime: '21:00', durationMinutes: 180 },
  ]);

  assert.ok(snapshot.thisMonthAppointments.length >= 3);
  assert.equal(snapshot.upcomingAppointments.length, 3);
  assert.equal(snapshot.analytics.today.visitsCount, 3);
  assert.equal(snapshot.analytics.today.grossGel, 270);
  assert.equal(snapshot.analytics.today.expensesGel, 8.69);
  assert.equal(snapshot.analytics.today.netProfitGel, 261.31);
  assert.equal(snapshot.workingHours.start, '09:00');
  assert.equal(snapshot.workingHours.end, '21:00');

  const prompt = buildAssistantSystemPrompt(snapshot);
  assert.ok(prompt.includes('Asia/Tbilisi'));
  assert.ok(prompt.includes(String(clients.length)));
  assert.ok(prompt.includes('დასრულებული / გასული ვიზიტები (1)'));
  assert.ok(prompt.includes('მიმდინარე ვიზიტი ახლა (1)'));
  assert.ok(prompt.includes('დარჩენილი / მომავალი ვიზიტები დღეს (1)'));
  assert.ok(prompt.includes('არაუშავს'));
  assert.ok(prompt.includes('open_new_booking'));
  assert.ok(prompt.includes('open_edit_booking'));
  assert.ok(prompt.includes('open_settings'));
});

test('18:35 with workHours.end 21:00 marks all earlier visits completed and computes exact 145 min (2 სთ 25 წთ) remaining', () => {
  const today = getLocalIsoDate(0);
  const appointments = makeTodayTestAppointments(today);
  const clients = createDefaultClients('u1');
  const services = createDefaultServices('u1');
  const settings = createDefaultSettings('u1');

  const snapshot = buildAssistantContextSnapshot({
    appointments,
    clients,
    services,
    settings,
    todayIso: today,
    currentMinutes: 18 * 60 + 35, // 18:35 = 1115
  });

  assert.equal(snapshot.currentTime, '18:35');
  assert.deepEqual(snapshot.todayStatusCounts, { completed: 3, inProgress: 0, upcoming: 0 });
  assert.equal(snapshot.remainingWorkMinutes, 145);
  assert.equal(snapshot.remainingWorkFormattedKa, '2 სთ 25 წთ');
  assert.deepEqual(snapshot.remainingFreeSlotsToday, [
    { startTime: '18:35', endTime: '21:00', durationMinutes: 145 },
  ]);

  const prompt = buildAssistantSystemPrompt(snapshot);
  assert.ok(prompt.includes('145 წუთი (2 სთ 25 წთ)'));
  assert.ok(prompt.includes('დღეს დარჩენილი ვიზიტები აღარ არის'));
});

test('computeTodayVisitTimeState treats manually completed future visit as completed', () => {
  const res = computeTodayVisitTimeState(
    { status: 'completed', startMinutes: 1000, totalDurationMinutes: 60 },
    800
  );
  assert.equal(res.timeState, 'completed');
  assert.equal(res.timeStateLabelKa, 'დასრულებული / დრო გავიდა');
});

test('computeRemainingFreeSlotsToday returns 0 minutes and no slots after workEndTime', () => {
  const res = computeRemainingFreeSlotsToday({
    todayAppointments: [],
    currentMinutes: 21 * 60 + 30,
    workStartTime: '09:00',
    workEndTime: '21:00',
  });
  assert.equal(res.remainingWorkMinutes, 0);
  assert.equal(res.remainingWorkFormattedKa, '0 წთ');
  assert.deepEqual(res.freeSlots, []);
});

test('resolveGeminiClientApiKey prioritizes customGeminiApiKey over VITE_GEMINI_API_KEY and ignores placeholders', () => {
  assert.equal(resolveGeminiClientApiKey('  custom-key  ', 'env-key'), 'custom-key');
  assert.equal(resolveGeminiClientApiKey('', '  env-key  '), 'env-key');
  assert.equal(resolveGeminiClientApiKey('MY_GEMINI_API_KEY', 'real-env-key'), 'real-env-key');
  assert.equal(resolveGeminiClientApiKey('', 'MY_GEMINI_API_KEY'), '');
  assert.equal(resolveGeminiClientApiKey(undefined, undefined), '');
});

test('parseGeminiAssistantReply parses structured auto-executing action, merges clickable chip, and strips hidden JSON blocks', () => {
  const withAutoAction = parseGeminiAssistantReply(
    JSON.stringify({
      reply: 'გასაგებია, გიხსნი დღევანდელ ახალ ჩაწერას!',
      action: {
        type: 'open_new_booking',
        payload: {
          date: '2026-12-20',
          time: '19:00',
          clientName: 'ანა',
          district: 'ვაკე',
          serviceIds: ['srv-1'],
          allowOutsideHours: true,
        },
      },
      actions: [],
    })
  );

  assert.equal(withAutoAction?.reply, 'გასაგებია, გიხსნი დღევანდელ ახალ ჩაწერას!');
  assert.equal(withAutoAction?.action?.type, 'open_new_booking');
  assert.equal(withAutoAction?.action?.payload?.date, '2026-12-20');
  assert.equal(withAutoAction?.action?.payload?.time, '19:00');
  assert.equal(withAutoAction?.action?.payload?.clientName, 'ანა');
  assert.equal(withAutoAction?.action?.payload?.district, 'ვაკე');
  assert.deepEqual(withAutoAction?.action?.payload?.serviceIds, ['srv-1']);
  assert.equal(withAutoAction?.action?.payload?.allowOutsideHours, true);
  // Automatically mirrored into clickable button chips
  assert.equal(withAutoAction?.actions.length, 1);
  assert.equal(withAutoAction?.actions[0].type, 'open_new_booking');
  assert.ok(withAutoAction?.actions[0].label.includes('19:00'));

  const withHiddenBlock = parseGeminiAssistantReply(
    'გიხსნი პარამეტრების რეზერვის განყოფილებას.\n```json\n{"action":{"type":"open_settings","payload":{"section":"backup"}}}\n```'
  );
  assert.equal(withHiddenBlock?.reply, 'გიხსნი პარამეტრების რეზერვის განყოფილებას.');
  assert.equal(withHiddenBlock?.action?.type, 'open_settings');
  assert.equal(withHiddenBlock?.action?.payload?.section, 'backup');
  assert.equal(withHiddenBlock?.actions.length, 1);

  const fromFenced = parseGeminiAssistantReply('```json\n{"reply":"კარგი","action":null,"actions":[]}\n```');
  assert.equal(fromFenced?.reply, 'კარგი');
  assert.equal(fromFenced?.action, null);

  const fromPlain = parseGeminiAssistantReply('მარტივი ტექსტური პასუხი');
  assert.equal(fromPlain?.reply, 'მარტივი ტექსტური პასუხი');
  assert.equal(fromPlain?.action, null);
  assert.deepEqual(fromPlain?.actions, []);

  assert.equal(parseGeminiAssistantReply('   '), null);
});

test('parseGeminiAssistantReply supports all 7 workspace actions cleanly', () => {
  const cases = [
    { type: 'open_edit_booking', payload: { appointmentId: 'apt-1', clientName: 'ნინო', date: '2026-12-20' } },
    { type: 'open_schedule', payload: { date: '2026-12-21' } },
    { type: 'open_bookings', payload: {} },
    { type: 'open_clients', payload: { search: 'მარიამ', district: 'ვაკე' } },
    { type: 'open_stats', payload: {} },
    { type: 'open_settings', payload: { section: 'services' } },
  ] as const;

  for (const c of cases) {
    const parsed = parseGeminiAssistantReply(
      JSON.stringify({ reply: 'შესრულებულია', action: c })
    );
    assert.equal(parsed?.action?.type, c.type);
    assert.ok(parsed?.actions[0]?.label.length);
  }
});

test('formatGeminiErrorKa surfaces clear Georgian reason with HTTP status codes', () => {
  assert.ok(formatGeminiErrorKa(0).includes('VITE_GEMINI_API_KEY'));
  assert.ok(formatGeminiErrorKa(401, 'API key not valid').includes('HTTP 401'));
  assert.ok(formatGeminiErrorKa(429, 'Quota exceeded').includes('HTTP 429'));
  assert.ok(formatGeminiErrorKa(404, 'Model not found').includes('HTTP 404'));
  assert.ok(formatGeminiErrorKa(null, 'Failed to fetch').includes('Failed to fetch'));
});

test('sanitizeAssistantActions filters invalid action types, normalizes legacy aliases, clamps shiftMinutes, and caps at 3', () => {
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
  assert.equal(actions[2].type, 'open_new_booking');
  assert.equal(actions[2].date, '2026-05-10');
  assert.equal(actions[2].startTime, '12:00');
});
