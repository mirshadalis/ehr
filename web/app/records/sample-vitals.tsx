import { useState } from 'react';
import type { Address } from 'viem';
import type { OwnerRecord, OwnerRecords } from '../../lib/owner-records';
import { decodeSampleVitals, summarizeHeartRate } from '../../lib/sample-vitals';
import type { VitalsDay } from '../../lib/sample-vitals';
import styles from './records.module.css';

export const vitalsCategory = 'sample-vitals';

async function sampleId(address: Address, bytes: ArrayBuffer) {
  const fileHash = await crypto.subtle.digest('SHA-256', bytes);
  const identity = new TextEncoder().encode('ehr:sample-vitals:' + address.toLowerCase() + ':' +
    Array.from(new Uint8Array(fileHash), (byte) => byte.toString(16).padStart(2, '0')).join(''));
  const id = new Uint8Array(await crypto.subtle.digest('SHA-256', identity)).slice(0, 16);
  id[6] = (id[6] & 15) | 128;
  id[8] = (id[8] & 63) | 128;
  const hex = Array.from(id, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function SampleVitals({ address, client, records, busy, run, notify, updateRecords, markSubmitted }: {
  address: Address; client: OwnerRecords; records: OwnerRecord[]; busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>; notify: (message: string) => void;
  updateRecords: () => Promise<void>; markSubmitted: (id: string) => void;
}) {
  const [days, setDays] = useState<VitalsDay[]>();
  const sample = records.find((record) => record.category === vitalsCategory && record.confirmed);

  async function load() {
    const response = await fetch('/samples/fitbit-vitals.json');
    if (!response.ok) throw new Error('Sample file is unavailable');
    const bytes = await response.arrayBuffer();
    decodeSampleVitals(new Uint8Array(bytes));
    const id = await sampleId(address, bytes);
    const existing = records.find((record) => record.id === id);
    if (existing) {
      notify(existing.confirmed ? 'This sample is already saved.' : 'The sample is pending. Submit its hash from Records if needed.');
      return;
    }
    const file = new File([bytes], 'fitbit-vitals.json', { type: 'application/json' });
    let uploaded;
    try {
      uploaded = await client.upload(file, vitalsCategory, address, id);
    } catch (error) {
      if (!(error instanceof Error) || error.cause !== 409) throw error;
      await updateRecords();
      notify('This sample has already been uploaded for this wallet.');
      return;
    }
    await updateRecords();
    await client.anchor(uploaded.ciphertextHash);
    markSubmitted(id);
    notify('Sample hash submitted. Refresh records after finality.');
  }

  return <section className={styles.panel}>
    <h2>Sample vitals</h2>
    <p>Sample Fitbit data. Heart-rate summaries use the first reading available in each hour.</p>
    <div className={styles.actions}>
      <button disabled={busy} onClick={() => void run(load)}>Load sample data</button>
      {sample && <button disabled={busy} onClick={() => void run(async () => {
        setDays(decodeSampleVitals(await client.download(sample.id)));
      })}>Analyze saved sample</button>}
    </div>
    {days && <>
      <SampleTrends days={days} />
      <div className={styles.table}>
      <table>
        <caption>Daily sample readings. The resting estimate averages the three lowest readings when available.</caption>
        <thead><tr><th>Date</th><th>Steps</th><th>Sleep (min)</th><th>Mean BPM</th><th>Min BPM</th><th>Max BPM</th><th>Resting estimate</th></tr></thead>
        <tbody>{days.map((day) => {
          const summary = summarizeHeartRate(day.heartRate);
          return <tr key={day.date}><th scope="row">{day.date}</th><td>{day.steps ?? '—'}</td><td>{day.sleepMinutes ?? '—'}</td>
            <td>{summary?.mean.toFixed(1) ?? '—'}</td>
            <td>{summary?.minimum ?? '—'}</td><td>{summary?.maximum ?? '—'}</td>
            <td>{summary?.restingEstimate?.toFixed(1) ?? '—'}</td></tr>;
        })}</tbody>
      </table>
      </div>
    </>}
  </section>;
}


function SampleTrends({ days }: { days: VitalsDay[] }) {
  const series = [
    { key: 'steps', label: 'Daily steps', unit: 'steps' },
    { key: 'sleepMinutes', label: 'Sleep duration', unit: 'minutes' },
  ] as const;
  return <div className={styles.trends}>{series.map(({ key, label, unit }) => {
    const max = Math.max(1, ...days.map((day) => day[key] ?? 0));
    return <section key={key}>
      <h3>{label}</h3>
      <ul className={styles.trendList}>{days.map((day) => {
        const value = day[key];
        return <li key={day.date}><time dateTime={day.date}>{day.date.slice(5)}</time>
          {value === undefined ? <span>No reading</span> : <>
            <meter aria-label={day.date + ' ' + label.toLowerCase()} min={0} max={max} value={value} />
            <span>{value} {unit}</span>
          </>}
        </li>;
      })}</ul>
    </section>;
  })}</div>;
}
