'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import styles from '../records/records.module.css';

const api = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://127.0.0.1:3001';
const labels = { api: 'API', database: 'Database', rpc: 'Base Sepolia RPC', pinata: 'Pinata API', indexer: 'Indexer' };
type Health = { services: Record<keyof typeof labels, 'up' | 'down'>; lagBlocks: string | null };

async function fetchHealth(signal?: AbortSignal): Promise<Health> {
  const timeout = AbortSignal.timeout(8000);
  const response = await fetch(new URL('/health', api), {
    cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok && response.status !== 503) throw new Error('Status request failed');
  const result: Health = await response.json();
  if (!result.services) throw new Error('Invalid health report');
  return result;
}

export default function StatusPage() {
  const [status, setStatus] = useState<Health>();
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    void fetchHealth(controller.signal).then(
      (result) => { if (!controller.signal.aborted) setStatus(result); },
      () => { if (!controller.signal.aborted) setUnavailable(true); },
    ).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, []);

  async function refresh() {
    setBusy(true);
    setUnavailable(false);
    setStatus(undefined);
    try {
      setStatus(await fetchHealth());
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
      <button disabled={busy} onClick={() => void refresh()}>{busy ? 'Checking…' : 'Refresh status'}</button>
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
