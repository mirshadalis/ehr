import { useState } from 'react';
import { getAddress, isAddress, zeroAddress } from 'viem';
import type { OwnerRecord, OwnerRecords } from '../../lib/owner-records';
import styles from './records.module.css';

type Props = {
  client: OwnerRecords;
  records: OwnerRecord[];
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  notify: (message: string) => void;
};

export function DoctorAccess({ client, records, busy, run, notify }: Props) {
  const [wallet, setWallet] = useState('');
  const [expiry, setExpiry] = useState('');
  const [recordId, setRecordId] = useState('');
  const confirmed = records.filter((record) => record.confirmed);

  function doctor() {
    if (!isAddress(wallet.trim()) || getAddress(wallet.trim()) === zeroAddress) {
      throw new Error('Enter a valid doctor wallet address');
    }
    return getAddress(wallet.trim());
  }

  return <section className={styles.panel}>
    <h2>Doctor access</h2>
    <fieldset disabled={busy} className={styles.controls}>
      <label>Doctor wallet <input list="approved-doctors" value={wallet} onChange={(event) => setWallet(event.target.value)} /></label>
      <label>Access expires (local time) <input type="datetime-local" value={expiry}
        onChange={(event) => setExpiry(event.target.value)} /></label>
      <label>Record to share <select value={recordId} onChange={(event) => setRecordId(event.target.value)}>
        <option value="">Grant access only</option>
        {confirmed.map((record) => <option key={record.id} value={record.id}>
          {record.category} · {record.id}
        </option>)}
      </select></label>
      <div className={styles.actions}>
        <button onClick={() => void run(async () => {
          const recipient = doctor();
          const time = new Date(expiry).getTime();
          if (!Number.isFinite(time) || time <= Date.now()) throw new Error('Choose a future expiry');
          await client.grant(recipient, BigInt(Math.floor(time / 1000)));
          if (recordId) {
            try {
              await client.shareKey(recordId, recipient);
            } catch (error) {
              throw new Error('Access granted. Retry with Share record. ' + (error instanceof Error ? error.message : ''));
            }
          }
          notify(recordId ? 'Access granted and record shared.' : 'Access granted.');
        })}>Grant access</button>
        <button disabled={!confirmed.some((record) => record.id === recordId)} onClick={() => void run(async () => {
          await client.shareKey(recordId, doctor());
          notify('Record shared.');
        })}>Share record</button>
        <button onClick={() => void run(async () => {
          const recipient = doctor();
          if (!window.confirm('Revoke access for ' + recipient + '?')) return;
          await client.revoke(recipient);
          notify('Access revoked and shared keys removed.');
        })}>Revoke access</button>
        <button onClick={() => void run(async () => {
          await client.removeSharedKeys(doctor());
          notify('Shared keys removed.');
        })}>Clean up inactive keys</button>
      </div>
    </fieldset>
  </section>;
}
