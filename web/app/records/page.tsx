'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { createWalletClient, custom, getAddress } from 'viem';
import type { EIP1193Provider } from 'viem';
import { baseSepolia } from 'viem/chains';
import { OwnerRecords } from '../../lib/owner-records';
import type { OwnerRecord } from '../../lib/owner-records';
import { AppointmentWallet } from '../../lib/appointment-wallet';
import { SampleVitals } from './sample-vitals';
import { AdminReports } from './admin-reports';
import { Appointments } from './appointments';
import { PatientRecords } from './patient-records';
import { DoctorAccess } from './doctor-access';
import styles from './records.module.css';

const api = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://127.0.0.1:3001';

async function apiJson(path: string, init?: RequestInit) {
  const response = await fetch(new URL(path, api), {
    ...init, credentials: 'include', cache: 'no-store',
  });
  if (!response.ok) throw new Error('Request failed (' + response.status + ')');
  return response.json();
}

function json(method: string, body: object) {
  return { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } };
}

type AccessHistory = {
  grants: { name: 'AccessGranted' | 'AccessRevoked'; doctor: string; expiresAt: string | null; transactionHash: string }[];
  views: { recordId: string; doctor: string; doctorName: string | null; viewedAt: string }[];
};

export default function RecordsPage() {
  const [appointmentWallet, setAppointmentWallet] = useState<AppointmentWallet>();
  const [client, setClient] = useState<OwnerRecords>();
  const [address, setAddress] = useState<string>();
  const [role, setRole] = useState<'PATIENT' | 'DOCTOR' | 'ADMIN'>();
  const [status, setStatus] = useState<'PENDING' | 'ACTIVE' | 'SUSPENDED'>();
  const [applicationRole, setApplicationRole] = useState('PATIENT');
  const doctor = role === 'DOCTOR' && status === 'ACTIVE';
  const patient = role === 'PATIENT' && status === 'ACTIVE';
  const [history, setHistory] = useState<AccessHistory>();
  const [needsProfile, setNeedsProfile] = useState(false);
  const [records, setRecords] = useState<OwnerRecord[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [dayFilter, setDayFilter] = useState('');
  const categories = Array.from(new Set(records.map((record) => record.category))).sort();
  const visibleRecords = records.filter((record) =>
    (!categoryFilter || record.category === categoryFilter) && (!dayFilter || record.createdAt.startsWith(dayFilter)));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [directory, setDirectory] = useState<{ wallet: string; name: string }[]>();
  const [submitted, setSubmitted] = useState<string[]>([]);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setFailure('');
    setNotice('');
    try {
      await operation();
    } catch (error) {
      setFailure(error instanceof Error ? error.message.split('\n')[0] : 'Request failed');
    } finally {
      setBusy(false);
    }
  }

  async function connect() {
    const provider = (window as Window & { ethereum?: EIP1193Provider }).ethereum;
    if (!provider) throw new Error('Open this page in a browser with an Ethereum wallet');
    const wallet = createWalletClient({ chain: baseSepolia, transport: custom(provider) });
    const [account] = await wallet.requestAddresses();
    if (!account) throw new Error('Select a wallet account');
    if (await wallet.getChainId() !== baseSepolia.id) await wallet.switchChain({ id: baseSepolia.id });
    const { message } = await apiJson('/auth/nonce?wallet=' + account);
    const signature = await wallet.signMessage({ account, message });
    await apiJson('/auth/verify', json('POST', { message, signature }));
    const { profile } = await apiJson('/me');
    const recordClient = new OwnerRecords(api, provider, getAddress(account));
    const canRead = profile?.status === 'ACTIVE' && ['PATIENT', 'DOCTOR'].includes(profile.role);
    const owned = canRead ? await recordClient.list() : [];
    setClient(recordClient);
    setAppointmentWallet(new AppointmentWallet(api, provider, getAddress(account)));
    setAddress(account);
    setRole(profile?.role);
    setStatus(profile?.status);
    setNeedsProfile(!profile);
    setRecords(owned);
  }

  function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(async () => {
      const profile = await apiJson('/me', json('PATCH', {
        role: applicationRole, name: data.get('name'),
        ...(applicationRole === 'DOCTOR' ? { registrationNumber: data.get('registrationNumber') } : {}),
      }));
      setRole(profile.role);
      setStatus(profile.status);
      setNeedsProfile(false);
      if (profile.role === 'DOCTOR') {
        await client?.applyDoctor();
        setNotice('Application submitted. Approval updates after chain finality.');
      }
    });
  }

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get('file');
    const category = data.get('category');
    if (!(file instanceof File) || !file.name || typeof category !== 'string') return;
    void run(async () => {
      const uploaded = await client.upload(file, category);
      form.reset();
      setRecords(await client.list());
      await client.anchor(uploaded.ciphertextHash);
      setSubmitted((items) => [...items, uploaded.id]);
      setNotice('Hash submitted. Refresh after Base Sepolia finalizes it.');
    });
  }

  return (
    <main className={styles.page}>
      <header className={styles.heading}>
        <div><p>Blockchain EHR</p><h1>My records</h1></div>
        {client && <button disabled={busy} onClick={() => void run(async () => {
          await apiJson('/auth/logout', json('POST', {}));
          setRole(undefined); setStatus(undefined); setHistory(undefined); setDirectory(undefined);
          setAppointmentWallet(undefined);
          setClient(undefined); setAddress(undefined); setNeedsProfile(false); setRecords([]); setSubmitted([]);
          setCategoryFilter(''); setDayFilter('');
        })}>Sign out</button>}
      </header>

      {failure && <p role="alert" className={styles.failure}>{failure}</p>}
      <p role="status">{notice || (busy ? 'Working. Check your wallet if a signature is requested.' : '')}</p>

      {!client && <section className={styles.panel}>
        <p>Connect a Base Sepolia wallet to manage encrypted records. Use synthetic data only.</p>
        <button disabled={busy} onClick={() => void run(connect)}>Connect wallet</button>
      </section>}

      {client && needsProfile && <form className={styles.panel} onSubmit={register}>
        <h2>Create profile</h2>
        <label>Role <select value={applicationRole} onChange={(event) => setApplicationRole(event.target.value)}>
          <option value="PATIENT">Patient</option><option value="DOCTOR">Doctor</option>
        </select></label>
        <label>Name <input name="name" maxLength={120} required /></label>
        {applicationRole === 'DOCTOR' && <label>Registration number <input name="registrationNumber" maxLength={80} required /></label>}
        <button disabled={busy}>Create profile</button>
      </form>}

      {client && role === 'DOCTOR' && status !== 'ACTIVE' && <section className={styles.panel}>
        <h2>Doctor application</h2>
        <p>{status === 'SUSPENDED' ? 'Your doctor access is suspended.' : 'Your doctor application is pending approval.'}</p>
        <div className={styles.actions}>
          {status === 'PENDING' && <button disabled={busy} onClick={() => void run(async () => {
            await client.applyDoctor();
            setNotice('Application recorded on-chain. Approval updates after chain finality.');
          })}>Submit on-chain application</button>}
          <button disabled={busy} onClick={() => void run(async () => {
            const { profile } = await apiJson('/me');
            if (profile.status === 'ACTIVE') setRecords(await client.list());
            setStatus(profile.status);
          })}>Refresh status</button>
        </div>
      </section>}
      {client && appointmentWallet && role === 'ADMIN' && status === 'ACTIVE' &&
        <AdminReports request={apiJson} client={client} wallet={appointmentWallet} busy={busy} run={run} notify={setNotice} />}
      {client && (patient || doctor) && <>
        <form className={styles.panel} onSubmit={upload}>
          <h2>Upload a record</h2>
          <p>Signed in as <code>{address}</code>. Maximum file size is 10 MiB.</p>
          <label>Category <input name="category" maxLength={64} required /></label>
          <label>File <input name="file" type="file" required /></label>
          <button disabled={busy}>Encrypt and upload</button>
        </form>
        <section className={styles.panel}>
          <div className={styles.heading}><h2>Records</h2><button disabled={busy} onClick={() =>
            void run(async () => setRecords(await client.list()))}>Refresh</button></div>
          {records.length > 0 && <div className={styles.actions}>
            <label>Category <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
              <option value="">All categories</option>
              {categories.map((category) => <option key={category}>{category}</option>)}
            </select></label>
            <label>Upload date (UTC) <input type="date" value={dayFilter} onChange={(event) => setDayFilter(event.target.value)} /></label>
          </div>}
          {records.length === 0 && <p>No uploaded records.</p>}
          {records.length > 0 && visibleRecords.length === 0 && <p>No records match these filters.</p>}
          <ul className={styles.list}>
            {visibleRecords.map((record) => <li key={record.id}>
              <div><strong>{record.category}</strong><small>{record.confirmed ? 'Confirmed' : 'Pending'}</small></div>
              <div className={styles.actions}>
                {record.confirmed ? <button disabled={busy} onClick={() => void run(() => client.saveDownload(record.id))}>Download</button> : <button disabled={busy || submitted.includes(record.id)} onClick={() => void run(async () => {
                  await client.anchor(record.ciphertextHash);
                  setSubmitted((items) => [...items, record.id]);
                  setNotice('Hash submitted. Refresh after finality.');
                })}>{submitted.includes(record.id) ? 'Awaiting finality' : 'Submit hash'}</button>}
                <button disabled={busy} onClick={() => {
                  if (!window.confirm('Delete this record and its wrapped keys?')) return;
                  void run(async () => { await client.remove(record.id); setRecords(await client.list()); });
                }}>Delete</button>
              </div>
            </li>)}
          </ul>
        </section>
        {patient && address && <SampleVitals address={getAddress(address)} client={client} records={records} busy={busy}
          run={run} notify={setNotice} updateRecords={async () => setRecords(await client.list())}
          markSubmitted={(id) => setSubmitted((items) => [...items, id])} />}
        {appointmentWallet && (patient || doctor) && <Appointments wallet={appointmentWallet} doctor={doctor} busy={busy} run={run} notify={setNotice} />}
        {doctor && <PatientRecords client={client} busy={busy} run={run} notify={setNotice} />}
        {patient && <section className={styles.panel}>
          <div className={styles.heading}>
            <h2>Verified doctors</h2>
            <button disabled={busy} onClick={() => void run(async () => setDirectory(await apiJson('/doctors')))}>
              {directory ? 'Refresh directory' : 'Load directory'}
            </button>
          </div>
          {directory?.length === 0 && <p>No approved doctors found.</p>}
          {directory && <datalist id="approved-doctors">
            {directory.map((entry) => <option key={entry.wallet} value={entry.wallet}>{entry.name}</option>)}
          </datalist>}
          {directory && <ul className={styles.list}>{directory.map((entry) =>
            <li key={entry.wallet}><strong>{entry.name}</strong><code>{entry.wallet}</code></li>)}</ul>}
        </section>}
        {patient && <DoctorAccess client={client} records={records} busy={busy} run={run} notify={setNotice} />}
        {patient && <section className={styles.panel}>
          <div className={styles.heading}>
            <h2>Access history</h2>
            <button disabled={busy} onClick={() => void run(async () => {
              setHistory(await apiJson('/access-history'));
            })}>{history ? 'Refresh history' : 'Show history'}</button>
          </div>
          {history && <>
            <h3>Finalized grants and revocations</h3>
            {history.grants.length === 0 && <p>No finalized grants or revocations.</p>}
            <ul className={styles.list}>{history.grants.map((grant, index) =>
              <li key={grant.transactionHash + index}><div>
                <strong>{grant.name === 'AccessGranted' ? 'Granted' : 'Revoked'}</strong> <code>{grant.doctor}</code>
                {grant.expiresAt && <small>Expiry {new Date(Number(grant.expiresAt) * 1000).toLocaleString()}</small>}
              </div></li>)}</ul>
            <h3>Doctor views</h3>
            {history.views.length === 0 && <p>No doctor views recorded.</p>}
            <ul className={styles.list}>{history.views.map((view, index) =>
              <li key={view.viewedAt + index}><div>
                {view.doctorName && <strong>{view.doctorName} </strong>}<code>{view.doctor}</code> viewed record <code>{view.recordId}</code>
                <small>{new Date(view.viewedAt).toLocaleString()}</small>
              </div></li>)}</ul>
          </>}
        </section>}
      </>}
    </main>
  );
}
