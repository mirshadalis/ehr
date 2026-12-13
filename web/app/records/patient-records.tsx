import { useState } from 'react';
import type { Address } from 'viem';
import type { OwnerRecord, OwnerRecords } from '../../lib/owner-records';
import styles from './records.module.css';

export function PatientRecords({ client, busy, run, notify }: {
  client: OwnerRecords; busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  notify: (message: string) => void;
}) {
  const [patients, setPatients] = useState<Address[]>();
  const [cursor, setCursor] = useState<Address | null>(null);
  const [selected, setSelected] = useState<Address>();
  const [records, setRecords] = useState<OwnerRecord[]>([]);

  async function load(after?: Address) {
    setSelected(undefined);
    setRecords([]);
    if (!after) {
      setPatients(undefined);
      setCursor(null);
    }
    const page = await client.patients(after);
    setPatients((previous) => after ? [...(previous ?? []), ...page.patients] : page.patients);
    setCursor(page.nextCursor);
  }

  return <section className={styles.panel}>
    <h2>Shared patient records</h2>
    <p>Publish your wallet’s encryption key so patients can share records with you.</p>
    <div className={styles.actions}>
      <button disabled={busy} onClick={() => void run(async () => {
        await client.publishKey();
        notify('Your encryption key is available to patients.');
      })}>Publish encryption key</button>
      <button disabled={busy} onClick={() => void run(() => load())}>
        {patients ? 'Refresh patients' : 'Show patients'}
      </button>
    </div>
    {patients?.length === 0 && <p>No active grants found on this page.</p>}
    <ul className={styles.list}>{patients?.map((patient) =>
      <li key={patient}><code>{patient}</code><button disabled={busy} onClick={() => void run(async () => {
        setSelected(undefined);
        setRecords([]);
        const shared = await client.list(patient);
        setRecords(shared);
        setSelected(patient);
      })}>View records</button></li>)}</ul>
    {cursor && <button disabled={busy} onClick={() => void run(() => load(cursor))}>Load more patients</button>}
    {selected && <>
      <h3>Records for <code>{selected}</code></h3>
      {records.length === 0 && <p>No confirmed records shared.</p>}
      <ul className={styles.list}>{records.map((record) => <li key={record.id}>
        <div>{record.category}<small>{new Date(record.createdAt).toLocaleString()}</small></div>
        <button disabled={busy} onClick={() => void run(() => client.saveDownload(record.id, selected))}>Download</button>
      </li>)}</ul>
    </>}
  </section>;
}
