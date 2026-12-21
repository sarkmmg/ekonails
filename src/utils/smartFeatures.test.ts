import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkWorkingHoursViolation,
  findDistrictSmartSuggestions,
  getClientEffectiveInterval,
  getClientRenewalStatus,
} from './smartScheduling.ts';
import {
  buildFullBackupPayload,
  isAutoBackupDue,
  validateBackupPayload,
} from './backupUtils.ts';
import {
  createDefaultAppointments,
  createDefaultClients,
  createDefaultServices,
  createDefaultSettings,
} from '../data/sampleData.ts';
import { normalizeUserSettings } from './settingsSync.ts';

describe('Recurring client visit intervals', () => {
  it('uses global 20-25 day window by default and respects custom client override', () => {
    const settings = createDefaultSettings();
    const globalClient = { recurringMode: 'global' as const, customIntervalDays: null, lastVisitDate: '2026-11-28' };
    const customClient = { recurringMode: 'custom' as const, customIntervalDays: 22, lastVisitDate: '2026-11-27' };

    const gInt = getClientEffectiveInterval(globalClient, settings);
    assert.deepEqual(gInt, { minDays: 20, maxDays: 25, isCustom: false });

    const cInt = getClientEffectiveInterval(customClient, settings);
    assert.deepEqual(cInt, { minDays: 22, maxDays: 22, isCustom: true });

    const gStatus = getClientRenewalStatus(globalClient, settings, '2026-12-19');
    assert.equal(gStatus.daysSinceLastVisit, 21);
    assert.equal(gStatus.isDueNow, true);
    assert.equal(gStatus.isOverdue, false);

    const cStatus = getClientRenewalStatus(customClient, settings, '2026-12-20');
    assert.equal(cStatus.daysSinceLastVisit, 23);
    assert.equal(cStatus.isOverdue, true);
  });

  it('normalizes recurringMinDays <= recurringMaxDays and working hours safely', () => {
    const normalized = normalizeUserSettings({
      recurringMinDays: 28,
      recurringMaxDays: 20,
      workStartTime: '08:30',
      workEndTime: '20:30',
      backupFrequency: '2w',
    });
    assert.equal(normalized.recurringMinDays, 28);
    assert.equal(normalized.recurringMaxDays, 28);
    assert.equal(normalized.workStartTime, '08:30');
    assert.equal(normalized.workEndTime, '20:30');
    assert.equal(normalized.backupFrequency, '2w');
  });
});

describe('Working hours enforcement', () => {
  it('detects appointments starting before 09:00 or ending after 21:00', () => {
    const settings = createDefaultSettings();
    assert.equal(checkWorkingHoursViolation(8 * 60 + 30, 60, settings).isOutside, true);
    assert.equal(checkWorkingHoursViolation(9 * 60, 60, settings).isOutside, false);
    assert.equal(checkWorkingHoursViolation(20 * 60 + 15, 60, settings).isOutside, true);
    assert.equal(checkWorkingHoursViolation(19 * 60 + 30, 90, settings).isOutside, false);
  });
});

describe('District-aware smart time suggestions', () => {
  it('proposes 1-3 conflict-free slots near same/neighboring district strictly within working hours', () => {
    const settings = createDefaultSettings();
    const baseDate = '2026-12-22';
    const appointments = [
      {
        ...createDefaultAppointments()[0],
        id: 'apt-anchor-1',
        date: baseDate,
        time: '12:00',
        timeUnknown: false,
        serviceUnknown: false,
        priceUnknown: false,
        startMinutes: 12 * 60,
        totalDurationMinutes: 75,
        baseDurationMinutes: 75,
        price: 65,
        city: 'თბილისი',
        district: 'საბურთალო',
        lat: 41.7278,
        lng: 44.7495,
        status: 'scheduled' as const,
      },
    ];

    const suggestions = findDistrictSmartSuggestions({
      city: 'თბილისი',
      district: 'საბურთალო',
      targetCoords: { lat: 41.7255, lng: 44.769 },
      totalDurationMinutes: 60,
      appointments,
      settings,
      baseDateIso: baseDate,
    });

    assert.ok(suggestions.length >= 1 && suggestions.length <= 3);
    assert.equal(suggestions[0].proximity, 'same_district');
    for (const s of suggestions) {
      assert.equal(
        checkWorkingHoursViolation(s.startMinutes, s.endMinutes - s.startMinutes, settings).isOutside,
        false
      );
    }
  });

  it('never suggests slots outside tight working hours', () => {
    const settings = {
      ...createDefaultSettings(),
      workStartTime: '11:00',
      workEndTime: '14:00',
    };
    const baseDate = '2026-12-22';
    const appointments = createDefaultAppointments();

    const suggestions = findDistrictSmartSuggestions({
      city: 'თბილისი',
      district: 'საბურთალო',
      targetCoords: { lat: 41.7255, lng: 44.769 },
      totalDurationMinutes: 60,
      appointments,
      settings,
      baseDateIso: baseDate,
    });

    for (const s of suggestions) {
      assert.ok(s.startMinutes >= 11 * 60);
      assert.ok(s.endMinutes <= 14 * 60);
    }
  });
});

describe('Backup payload & auto-backup frequency', () => {
  it('builds and validates full JSON backup payload including theme, settings, and analytics summary', () => {
    const settings = { ...createDefaultSettings(), theme: 'dark' as const };
    const services = createDefaultServices();
    const clients = createDefaultClients();
    const appointments = createDefaultAppointments().map((a, idx) =>
      idx === 0 ? { ...a, price: 80, priceUnknown: false, serviceUnknown: false } : a
    );

    const payload = buildFullBackupPayload({ settings, services, clients, appointments });
    assert.equal(payload.app, 'EkoNails');
    assert.equal(payload.settings.theme, 'dark');
    assert.ok(payload.analyticsSummary.grossRevenue > 0);

    const validated = validateBackupPayload(JSON.parse(JSON.stringify(payload)), 'u-1');
    assert.equal(validated.ok, true);
    if (validated.ok) {
      assert.equal(validated.data.settings.theme, 'dark');
      assert.equal(validated.data.clients.length, clients.length);
    }

    const invalid = validateBackupPayload({ foo: 'bar' });
    assert.equal(invalid.ok, false);
  });

  it('computes auto-backup due state accurately across frequencies', () => {
    const now = Date.parse('2026-12-19T12:00:00Z');
    assert.equal(isAutoBackupDue('', '1w', now), true);
    assert.equal(isAutoBackupDue('2026-12-15T12:00:00Z', '1w', now), false);
    assert.equal(isAutoBackupDue('2026-12-10T12:00:00Z', '1w', now), true);
    assert.equal(isAutoBackupDue('2026-11-15T12:00:00Z', '1m', now), true);
    assert.equal(isAutoBackupDue('2026-12-01T12:00:00Z', '1m', now), false);
  });
});
