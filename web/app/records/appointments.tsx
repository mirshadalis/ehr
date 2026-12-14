import { appointmentKey } from '../../lib/appointment-wallet';
import { useEffect, useState } from 'react';
import { formatEther, getAddress, isAddress, parseEther } from 'viem';
import type { Address, Hex } from 'viem';
import type { Appointment, AppointmentWallet, Slot } from '../../lib/appointment-wallet';
import styles from './records.module.css';

function date(seconds: string) {
  return new Date(Number(seconds) * 1000).toLocaleString();
}

export function Appointments({ wallet, doctor, busy, run, notify }: {
  wallet: AppointmentWallet; doctor: boolean; busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>; notify: (message: string) => void;
}) {
  const [doctorInput, setDoctorInput] = useState(doctor ? wallet.account : '');
  const [shownDoctor, setShownDoctor] = useState<Address>();
  const [slots, setSlots] = useState<Slot[]>();
  const [bookings, setBookings] = useState<Appointment[]>();
  const [bookingHash, setBookingHash] = useState('');
  const [time, setTime] = useState('');
  const [fee, setFee] = useState('');
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return <section className={styles.panel}>
    <h2>Appointments</h2>
    <p>Availability and booking status update after Base Sepolia finalizes the transaction.</p>
    <fieldset disabled={busy} className={styles.controls}>
      {doctor && <>
        <label>Consultation fee (ETH) <input inputMode="decimal" value={fee} onChange={(event) => setFee(event.target.value)} /></label>
        <button onClick={() => void run(async () => {
          if (!/^\d+(\.\d{1,18})?$/.test(fee)) throw new Error('Enter an ETH amount with up to 18 decimal places');
          await wallet.setFee(parseEther(fee));
          notify('Fee transaction mined.');
        })}>Set fee</button>
        <label>Slot start (local time) <input type="datetime-local" step="1800" value={time}
          onChange={(event) => setTime(event.target.value)} /></label>
        <button onClick={() => void run(async () => {
          const start = new Date(time).getTime() / 1000;
          if (!Number.isFinite(start) || start <= Date.now() / 1000 || start % 1800 !== 0) {
            throw new Error('Choose a future half-hour boundary');
          }
          await wallet.publish(BigInt(start));
          notify('Slot publication mined.');
        })}>Publish 30-minute slot</button>
      </>}
      {!doctor && <label>Doctor wallet <input list="approved-doctors" value={doctorInput} onChange={(event) => {
        setDoctorInput(event.target.value);
        setSlots(undefined);
        setShownDoctor(undefined);
      }} /></label>}
      <div className={styles.actions}>
        <button onClick={() => void run(async () => {
          if (!isAddress(doctorInput.trim())) throw new Error('Enter a valid doctor wallet');
          const recipient = getAddress(doctorInput.trim());
          setSlots(await wallet.slots(recipient));
          setShownDoctor(recipient);
        })}>Show available slots</button>
        <button onClick={() => void run(async () => setBookings(await wallet.appointments()))}>Refresh bookings</button>
      </div>
      {slots?.length === 0 && <p>No finalized slots available.</p>}
      <ul className={styles.list}>{shownDoctor && slots?.map((slot) => <li key={slot.slotId}>
        <div>{date(slot.slotStart)}<small>{formatEther(BigInt(slot.amountWei))} ETH</small></div>
        {doctor ? <button onClick={() => void run(async () => {
          await wallet.withdraw(slot.slotId);
          setSlots((current) => current?.filter((item) => item.slotId !== slot.slotId));
          notify('Slot withdrawal mined.');
        })}>Withdraw slot</button> : <button onClick={() => void run(async () => {
          if (!window.confirm('Book this slot for ' + formatEther(BigInt(slot.amountWei)) + ' ETH?')) return;
          const hash = await wallet.book(shownDoctor, slot);
          setBookingHash(hash);
          setSlots((current) => current?.filter((item) => item.slotId !== slot.slotId));
          notify('Booking submitted. Verify after finality.');
        })}>Book and pay</button>}
      </li>)}</ul>
      {!doctor && <>
        <label>Booking transaction hash <input value={bookingHash} onChange={(event) => setBookingHash(event.target.value)} /></label>
        <button disabled={!/^0x[0-9a-f]{64}$/i.test(bookingHash)} onClick={() => void run(async () => {
          const booking = await wallet.verify(bookingHash as Hex);
          setBookings((existing) => [booking, ...(existing ?? []).filter((item) => appointmentKey(item) !== appointmentKey(booking))]);
          notify('Finalized booking verified.');
        })}>Verify booking</button>
      </>}
      {bookings?.length === 0 && <p>No finalized bookings.</p>}
      <ul className={styles.list}>{bookings?.map((booking) => {
        const start = Number(booking.slotStart);
        const actions: ('complete' | 'cancel' | 'claim' | 'dispute')[] = [];
        if (booking.status === 'BOOKED') {
          if (doctor && now < start || !doctor && now + 86400 <= start) actions.push('cancel');
          if (doctor && now >= start + 259200) actions.push('claim');
          if (!doctor) {
            actions.push('complete');
            if (now < start + 259200) actions.push('dispute');
          }
        }
        return <li key={appointmentKey(booking)}>
          <div>{date(booking.slotStart)} · {booking.status}<small><code>{doctor ? booking.patient : booking.doctor}</code></small></div>
          <div className={styles.actions}>{actions.map((action) => <button key={action} onClick={() => void run(async () => {
            if (!window.confirm(action + ' appointment at ' + date(booking.slotStart) + '?')) return;
            await wallet.settle(action, booking);
            setBookings((current) => current?.map((item) => appointmentKey(item) === appointmentKey(booking) ? { ...item, status: 'AWAITING FINALITY' } : item));
            notify('Escrow transaction mined. Refresh bookings after finality.');
          })}>{action[0].toUpperCase() + action.slice(1)}</button>)}</div>
        </li>;
      })}</ul>
    </fieldset>
  </section>;
}
