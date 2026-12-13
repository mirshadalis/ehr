export type VitalsDay = {
  date: string; steps?: number; sleepMinutes?: number;
  heartRate?: { time: string; bpm: number }[];
};

const millisecondsPerDay = 86_400_000;

export function decodeSampleVitals(bytes: Uint8Array): VitalsDay[] {
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (value?.sample !== true || !Array.isArray(value.days) || value.days.length > 31 || !value.days.every((day: VitalsDay) =>
    typeof day?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day.date) &&
    (day.steps === undefined || Number.isFinite(day.steps)) &&
    (day.sleepMinutes === undefined || Number.isFinite(day.sleepMinutes)) &&
    (day.heartRate === undefined || Array.isArray(day.heartRate) && day.heartRate.length <= 24 &&
      day.heartRate.every((reading) => Number.isFinite(reading?.bpm))))) {
    throw new Error('Invalid sample vitals record');
  }

  const recorded = new Map<string, VitalsDay>();
  const timestamps = (value.days as VitalsDay[]).map((day) => {
    const time = Date.parse(day.date);
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== day.date || recorded.has(day.date)) {
      throw new Error('Invalid sample date');
    }
    recorded.set(day.date, day);
    return time;
  });

  if (!timestamps.length) return [];
  const first = Math.min(...timestamps);
  const last = Math.max(...timestamps);
  const days = (last - first) / millisecondsPerDay + 1;
  if (days > 31) throw new Error('Sample exceeds 31 days');

  return Array.from({ length: days }, (_, index) => {
    const date = new Date(first + index * millisecondsPerDay).toISOString().slice(0, 10);
    return recorded.get(date) ?? { date };
  });
}

function average(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function summarizeHeartRate(readings: VitalsDay['heartRate']) {
  const values = (readings ?? []).map((reading) => reading.bpm).sort((a, b) => a - b);
  if (values.length === 0) return null;
  return {
    mean: average(values),
    minimum: values[0],
    maximum: values.at(-1),
    restingEstimate: values.length >= 3 ? average(values.slice(0, 3)) : null,
  };
}
