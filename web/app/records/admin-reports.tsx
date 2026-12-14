import { appointmentKey } from '../../lib/appointment-wallet';
import { useState } from 'react';
import type { Address } from 'viem';
import type { OwnerRecords } from '../../lib/owner-records';
import type { Appointment, AppointmentWallet } from '../../lib/appointment-wallet';
import styles from './records.module.css';

type Reports = {
  doctors: { wallet: Address; name: string; registrationNumber: string | null; status: string }[];
  users: { role: string; status: string; count: number }[];
  audit: { action: string; doctor: Address; transactionHash: string }[];
  disputes: Appointment[];
};

export function AdminReports({ request, client, wallet, busy, run, notify }: {
  request: (path: string) => Promise<unknown>;
  client: OwnerRecords; wallet: AppointmentWallet; busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>; notify: (message: string) => void;
}) {
  const [reports, setReports] = useState<Reports>();
  const [submitted, setSubmitted] = useState<string[]>([]);
  return <section className={styles.panel}>
    <h2>Administration</h2>
    <button disabled={busy} onClick={() => void run(async () => {
      const [doctors, users, audit, disputes] = await Promise.all(
        ['/admin/doctors', '/admin/users', '/admin/audit', '/admin/appointments/disputes'].map((path) => request(path)),
      );
      const updated = { doctors, users, audit, disputes } as Reports;
      setSubmitted((pending) => pending.filter((key) => {
        const previousDoctor = reports?.doctors.find((doctor) => doctor.wallet === key);
        if (previousDoctor) return updated.doctors.some((doctor) => doctor.wallet === key && doctor.status === previousDoctor.status);
        return updated.disputes.some((dispute) => appointmentKey(dispute) === key);
      }));
      setReports(updated);
    })}>{reports ? 'Refresh reports' : 'Show reports'}</button>
    {reports && <>
      <h3>Account counts</h3>
      <ul className={styles.list}>{reports.users.map((group) =>
        <li key={group.role + group.status}>{group.role} · {group.status} · {group.count}</li>)}</ul>
      <h3>Doctors</h3>
      {reports.doctors.length === 0 && <p>No doctors registered.</p>}
      <ul className={styles.list}>{reports.doctors.map((doctor) => <li key={doctor.wallet}>
        <div><strong>{doctor.name}</strong><small>{doctor.registrationNumber} · {doctor.status}</small><code>{doctor.wallet}</code></div>
        <button disabled={busy || submitted.includes(doctor.wallet)} onClick={() => void run(async () => {
          const approve = doctor.status !== 'ACTIVE';
          if (!window.confirm((approve ? 'Verify ' : 'Suspend ') + doctor.wallet + '?')) return;
          await client.reviewDoctor(doctor.wallet, approve);
          setSubmitted((existing) => [...existing, doctor.wallet]);
          notify('Doctor review mined. Updated status follows finality.');
        })}>{doctor.status === 'ACTIVE' ? 'Suspend' : 'Verify'}</button>
      </li>)}</ul>
      <h3>Escrow disputes</h3>
      {reports.disputes.length === 0 && <p>No finalized disputes.</p>}
      <ul className={styles.list}>{reports.disputes.map((dispute) => <li key={appointmentKey(dispute)}>
        <div>Appointment {dispute.id}<small><code>{dispute.patient}</code> · <code>{dispute.doctor}</code></small></div>
        <div className={styles.actions}>{[true, false].map((pay) => <button key={String(pay)}
          disabled={busy || submitted.includes(appointmentKey(dispute))} onClick={() => void run(async () => {
            if (!window.confirm((pay ? 'Pay the doctor' : 'Refund the patient') + ' for appointment ' + dispute.id + '?')) return;
            await wallet.resolve(dispute, pay);
            setSubmitted((existing) => [...existing, appointmentKey(dispute)]);
            notify('Resolution mined. Updated status follows finality.');
          })}>{pay ? 'Pay doctor' : 'Refund patient'}</button>)}</div>
      </li>)}</ul>
      <h3>Doctor audit</h3>
      {reports.audit.length === 0 && <p>No finalized doctor events.</p>}
      <ul className={styles.list}>{reports.audit.map((event, index) =>
        <li key={event.transactionHash + index}>{event.action} <code>{event.doctor}</code></li>)}</ul>
    </>}
  </section>;
}
