import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCloudSettingsPayload,
  normalizeTheme,
  normalizeUserSettings,
  sanitizeCarsList,
} from './settingsSync';
import { createDefaultSettings } from '../data/sampleData';

test('normalizeTheme validates light/dark and falls back safely', () => {
  assert.equal(normalizeTheme('dark'), 'dark');
  assert.equal(normalizeTheme('light'), 'light');
  assert.equal(normalizeTheme('auto', 'dark'), 'dark');
  assert.equal(normalizeTheme(undefined, 'light'), 'light');
});

test('normalizeUserSettings preserves theme, vehicles, fares, parking, and toggles', () => {
  const result = normalizeUserSettings(
    {
      theme: 'dark',
      transportMode: 'taxi',
      activeCarId: 'car-fit-2013',
      cars: [
        { id: 'car-prius-2008', name: 'Toyota Prius 2008', consumptionPer100Km: 5.2, fuelPricePerLiter: 3.15 },
        { id: 'car-fit-2013', name: 'Honda Fit 2013', consumptionPer100Km: 6.4, fuelPricePerLiter: 3.35 },
      ],
      taxiAvgFare: 15,
      transitFare: 1.5,
      parkingRatePerHour: 2,
      setupBufferMinutes: 15,
      googleCalendarSync: true,
      autoReminders: false,
    },
    'uid-123'
  );

  assert.equal(result.ownerId, 'uid-123');
  assert.equal(result.theme, 'dark');
  assert.equal(result.transportMode, 'taxi');
  assert.equal(result.activeCarId, 'car-fit-2013');
  assert.equal(result.cars.length, 2);
  assert.equal(result.taxiAvgFare, 15);
  assert.equal(result.transitFare, 1.5);
  assert.equal(result.parkingRatePerHour, 2);
  assert.equal(result.setupBufferMinutes, 15);
  assert.equal(result.googleCalendarSync, true);
  assert.equal(result.autoReminders, false);
});

test('normalizeUserSettings clamps out-of-bounds values and repairs invalid activeCarId', () => {
  const result = normalizeUserSettings(
    {
      theme: 'dark',
      activeCarId: 'missing-car',
      cars: [{ id: 'bad id!', name: '   ', consumptionPer100Km: 999, fuelPricePerLiter: -5 }],
      taxiAvgFare: 5000,
      transitFare: -3,
      parkingRatePerHour: 250,
      setupBufferMinutes: 999,
    },
    'uid-abc'
  );

  assert.equal(result.cars.length, 1);
  assert.equal(result.cars[0].id, 'car-1');
  assert.equal(result.cars[0].consumptionPer100Km, 40);
  assert.equal(result.cars[0].fuelPricePerLiter, 0);
  assert.equal(result.activeCarId, 'car-1');
  assert.equal(result.taxiAvgFare, 1000);
  assert.equal(result.transitFare, 0);
  assert.equal(result.parkingRatePerHour, 100);
  assert.equal(result.setupBufferMinutes, 120);
});

test('buildCloudSettingsPayload emits exact Firestore UserSettings keys including theme', () => {
  const base = createDefaultSettings('local-user');
  const payload = buildCloudSettingsPayload('user-777', { ...base, theme: 'dark' });

  const keys = Object.keys(payload).sort();
  assert.deepEqual(keys, [
    'activeCarId',
    'autoReminders',
    'backupFrequency',
    'cars',
    'googleCalendarSync',
    'gpsTrackingEnabled',
    'lastBackupAt',
    'ownerId',
    'parkingRatePerHour',
    'recurringMaxDays',
    'recurringMinDays',
    'setupBufferMinutes',
    'taxiAvgFare',
    'theme',
    'transitFare',
    'transportMode',
    'workEndTime',
    'workStartTime',
  ]);
  assert.equal(payload.ownerId, 'user-777');
  assert.equal(payload.theme, 'dark');
  assert.equal(payload.recurringMinDays, 20);
  assert.equal(payload.recurringMaxDays, 25);
  assert.equal(payload.workStartTime, '09:00');
  assert.equal(payload.workEndTime, '21:00');
  assert.equal(payload.backupFrequency, '1m');
  assert.equal(payload.gpsTrackingEnabled, false);
});

test('sanitizeCarsList caps vehicles at 10 and deduplicates IDs', () => {
  const defaults = createDefaultSettings().cars;
  const many = Array.from({ length: 14 }, (_, i) => ({
    id: 'dup-id',
    name: `Car ${i + 1}`,
    consumptionPer100Km: 6,
    fuelPricePerLiter: 3.1,
  }));
  const cleaned = sanitizeCarsList(many, defaults);
  assert.equal(cleaned.length, 10);
  assert.equal(new Set(cleaned.map((c) => c.id)).size, 10);
});
