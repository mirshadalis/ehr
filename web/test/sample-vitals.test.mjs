import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeSampleVitals, summarizeHeartRate } from '../lib/sample-vitals.ts';

test('bundled sample preserves daily metrics and matches the hand-calculated summary', () => {
  const bytes = readFileSync(new URL('../public/samples/fitbit-vitals.json', import.meta.url));
  const [first, ...otherDays] = decodeSampleVitals(bytes);
  assert.equal(otherDays.length, 6);
  assert.equal(first.steps, 11596);
  assert.equal(first.sleepMinutes, 441);
  assert.deepEqual(summarizeHeartRate(first.heartRate), {
    mean: 1498 / 24, minimum: 56, maximum: 98, restingEstimate: 56,
  });
});

test('missing dates are explicit gaps without synthetic zeroes', () => {
  const bytes = new TextEncoder().encode(JSON.stringify({ sample: true, days: [
    { date: '2016-04-14', steps: 1000 }, { date: '2016-04-12', sleepMinutes: 441 },
  ] }));
  const gaps = decodeSampleVitals(bytes);
  assert.deepEqual(gaps.map((day) => day.date), ['2016-04-12', '2016-04-13', '2016-04-14']);
  assert.deepEqual(gaps[1], { date: '2016-04-13' });
  assert.equal(summarizeHeartRate(gaps[1].heartRate), null);
});
