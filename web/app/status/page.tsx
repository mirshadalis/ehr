'use client';

import { useState } from 'react';
import Link from 'next/link';
import styles from '../records/records.module.css';

const api = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://127.0.0.1:3001';
const labels = { api: 'API', database: 'Database', rpc: 'Base Sepolia RPC', pinata: 'Pinata API', indexer: 'Indexer' };
type Health = { services: Record<keyof typeof labels, 'up' | 'down'>; lagBlocks: string | null };

export default function StatusPage() {
  const [status, setStatus] = useState<Health>();
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);

  async function check() {
    setBusy(true);
    setUnavailable(false);
    setStatus(undefined);
    try {
      const response = await fetch(new URL('/health', api), { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (!response.ok && response.status !== 503) throw new Error('Status request failed');
      const result: Health = await response.json();
      if (!result.services) throw new Error('Invalid health report');
      setStatus(result);
    } catch {
      setUnavailable(true);
    } finally {
      setBusy(false);
    }
  }

  return <main className={styles.page}>
    <Link href="/">Home</Link>
    <h1>Service status</h1>
    <section className={styles.panel}>
      <button disabled={busy} onClick={() => void check()}>{busy ? 'Checking…' : 'Check status'}</button>
      {unavailable && <p role="alert">The API could not be reached.</p>}
      {status && <div role="status">
        <dl>{(Object.keys(labels) as (keyof typeof labels)[]).map((key) => <div key={key} className={styles.heading}>
          <dt>{labels[key]}</dt><dd>{status.services[key] === 'up' ? 'Up' : 'Down'}</dd>
        </div>)}</dl>
        {status.lagBlocks !== null && <p>Indexer is {status.lagBlocks} blocks behind finality.</p>}
      </div>}
    </section>
  </main>;
}
