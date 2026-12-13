import { useState } from 'react';
import type { FormEvent } from 'react';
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

  const [submitted, setSubmitted] = useState<string[]>([]);

  async function anchor(record: Pick<OwnerRecord, 'id' | 'ciphertextHash'>, patient: Address) {
    await client.anchor(record.ciphertextHash, patient);
    setSubmitted((previous) => [...previous, record.id]);
    notify('Record hash submitted. Refresh after finality.');
  }

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get('file');
    const category = data.get('category');
    if (!(file instanceof File) || !file.name || typeof category !== 'string') return;
    void run(async () => {
      const uploaded = await client.upload(file, category, selected);
      form.reset();
      setRecords(await client.list(selected));
      await anchor(uploaded, selected);
    });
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
      <form onSubmit={upload}>
        <fieldset disabled={busy} className={styles.controls}>
          <label>Category <input required name="category" maxLength={64} /></label>
          <label>File <input type="file" name="file" required /></label>
          <button>Encrypt and add patient record</button>
        </fieldset>
      </form>
      {records.length === 0 && <p>No records available.</p>}
      <ul className={styles.list}>{records.map((record) => <li key={record.id}>
        <div>{record.category}<small>{new Date(record.createdAt).toLocaleString()}</small></div>
        {record.confirmed
          ? <button disabled={busy} onClick={() => void run(() => client.saveDownload(record.id, selected))}>Download</button>
          : <button disabled={busy || submitted.includes(record.id)} onClick={() => void run(() => anchor(record, selected))}>
            {submitted.includes(record.id) ? 'Awaiting finality' : 'Submit hash'}
          </button>}
      </li>)}</ul>
    </>}
  </section>;
}
