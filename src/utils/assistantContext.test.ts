import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssistantContextSnapshot,
  buildAssistantSystemPrompt,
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

test('buildAssistantContextSnapshot summarizes today, this month, upcoming visits, clients count, and Tbilisi time', () => {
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
  assert.ok(snapshot.tbilisiDateTime.includes('Asia/Tbilisi'));
  assert.ok(snapshot.currentMonthYear.length > 4);
  assert.equal(snapshot.totalClientsCount, clients.length);
  assert.equal(snapshot.todayAppointments.length, 3);
  assert.equal(snapshot.todayAppointments[0].startTime, '10:00');
  assert.equal(snapshot.todayAppointments[1].startTime, '13:30');
  assert.ok(snapshot.thisMonthAppointments.length >= 3);
  assert.equal(snapshot.upcomingAppointments.length, 3);
  assert.equal(snapshot.analytics.today.visitsCount, 3);
  assert.equal(snapshot.analytics.today.grossGel, 270);
  // Parking: 2 + 3 + 2 = 7; Travel: 0.74 + 0.55 + 0.40 = 1.69 -> total expenses 8.69
  assert.equal(snapshot.analytics.today.expensesGel, 8.69);
  assert.equal(snapshot.analytics.today.netProfitGel, 261.31);
  assert.equal(snapshot.workingHours.start, '09:00');
  assert.equal(snapshot.workingHours.end, '21:00');

  const prompt = buildAssistantSystemPrompt(snapshot);
  assert.ok(prompt.includes('Asia/Tbilisi'));
  assert.ok(prompt.includes(String(clients.length)));
  assert.ok(prompt.includes(snapshot.currentMonthYear));
});

test('resolveGeminiClientApiKey prioritizes customGeminiApiKey over VITE_GEMINI_API_KEY and ignores placeholders', () => {
  assert.equal(resolveGeminiClientApiKey('  custom-key  ', 'env-key'), 'custom-key');
  assert.equal(resolveGeminiClientApiKey('', '  env-key  '), 'env-key');
  assert.equal(resolveGeminiClientApiKey('MY_GEMINI_API_KEY', 'real-env-key'), 'real-env-key');
  assert.equal(resolveGeminiClientApiKey('', 'MY_GEMINI_API_KEY'), '');
  assert.equal(resolveGeminiClientApiKey(undefined, undefined), '');
});

test('parseGeminiAssistantReply handles JSON, fenced JSON, plain text, and empty input', () => {
  const fromJson = parseGeminiAssistantReply('{"reply":"დღეს 3 ვიზიტია.","actions":[{"type":"open_schedule","label":"განრიგი","date":"2026-12-20"}]}');
  assert.equal(fromJson?.reply, 'დღეს 3 ვიზიტია.');
  assert.equal(fromJson?.actions.length, 1);

  const fromFenced = parseGeminiAssistantReply('```json\n{"reply":"კარგი","actions":[]}\n```');
  assert.equal(fromFenced?.reply, 'კარგი');

  const fromPlain = parseGeminiAssistantReply('მარტივი ტექსტური პასუხი');
  assert.equal(fromPlain?.reply, 'მარტივი ტექსტური პასუხი');
  assert.deepEqual(fromPlain?.actions, []);

  assert.equal(parseGeminiAssistantReply('   '), null);
});

test('formatGeminiErrorKa surfaces clear Georgian reason with HTTP status codes', () => {
  assert.ok(formatGeminiErrorKa(0).includes('VITE_GEMINI_API_KEY'));
  assert.ok(formatGeminiErrorKa(401, 'API key not valid').includes('HTTP 401'));
  assert.ok(formatGeminiErrorKa(429, 'Quota exceeded').includes('HTTP 429'));
  assert.ok(formatGeminiErrorKa(404, 'Model not found').includes('HTTP 404'));
  assert.ok(formatGeminiErrorKa(null, 'Failed to fetch').includes('Failed to fetch'));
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
