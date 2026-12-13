import Link from 'next/link';

export default function Home() {
  return (
    <main>
      <h1>Blockchain EHR</h1>
      <p>Local setup is ready. This Base Sepolia demo uses synthetic records only.</p>
      <nav>
        <Link href="/records">Open my records</Link>{' | '}<Link href="/status">Service status</Link>
      </nav>
    </main>
  );
}
