import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildImporterSystemPrompt,
  parseGeminiImporterItems,
  stripJsonFences,
} from './importerParser';

test('stripJsonFences removes markdown code fences around JSON cleanly', () => {
  assert.equal(stripJsonFences('```json\n[{"clientName":"ნინო"}]\n```'), '[{"clientName":"ნინო"}]');
  assert.equal(stripJsonFences('```\n[1,2]\n```'), '[1,2]');
  assert.equal(stripJsonFences('  [{"a":1}]  '), '[{"a":1}]');
});

test('parseGeminiImporterItems parses fenced JSON array and sanitizes fields accurately', () => {
  const raw = '```json\n' + JSON.stringify([
    {
      clientName: 'თეონა მამულაშვილი',
      phone: '595 44 18 22',
      city: 'თბილისი',
      district: 'ვაკე',
      street: 'აბაშიძის 48',
      date: '2026-12-21',
      time: '16:30',
      services: ['გელ-ლაქი + მოხსნა'],
      price: 75,
      destination: 'schedule',
    },
    {
      clientName: 'ლიკა ხუციშვილი',
      phone: '577 81 90 11',
      city: 'რუსთავი',
      street: 'მეგობრობის 14',
      date: '',
      time: '',
      services: [],
      price: 0,
      destination: 'schedule', // missing date/time -> safely coerced to districts
    },
  ]) + '\n```';

  const items = parseGeminiImporterItems(raw, 'გელ-ლაქი + მოხსნა', 1000);
  assert.equal(items.length, 2);
  assert.equal(items[0].clientName, 'თეონა მამულაშვილი');
  assert.equal(items[0].destination, 'schedule');
  assert.equal(items[0].price, 75);
  assert.equal(items[1].destination, 'districts');
  assert.deepEqual(items[1].services, ['გელ-ლაქი + მოხსნა']);
  assert.equal(items[1].price, null);
});

test('parseGeminiImporterItems handles wrapped { items: [...] } object and rejects invalid JSON', () => {
  const wrapped = JSON.stringify({
    items: [{ clientName: 'სალომე', city: 'თბილისი', services: ['პედიკური'] }],
  });
  const items = parseGeminiImporterItems(wrapped, 'მანიკური', 2000);
  assert.equal(items.length, 1);
  assert.equal(items[0].clientName, 'სალომე');

  assert.throws(() => parseGeminiImporterItems('<!doctype html><html></html>', 'მანიკური'));
});

test('buildImporterSystemPrompt includes reference date and service catalog', () => {
  const prompt = buildImporterSystemPrompt('2026-12-20', ['გელ-ლაქი', 'პედიკური']);
  assert.ok(prompt.includes('2026-12-20'));
  assert.ok(prompt.includes('გელ-ლაქი, პედიკური'));
});
