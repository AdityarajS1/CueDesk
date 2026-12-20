import { useEffect, useRef, useState } from 'react';
import { KeyRound, X, Clock3, BadgeCheck, Printer, Smartphone, UserRound } from 'lucide-react';
import { bill, MINUTE, TABLES, validMinutes, remainingMinutes } from '../../shared/club.js';
import { localDateKey, localDateTimeToEpoch, localTimeKey } from '../../shared/hours.js';
import { date, duration, money, time } from './format';
import TableArt from './TableArt';
import { Status } from './Board';

export function Modal({ close, busy, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="dialog-title" onCancel={event => {
      event.preventDefault();
      if (!busy) close();
    }} onClick={event => {
      if (event.target === ref.current && !busy) close();
    }}>
      <section className="dialog-panel">
        <button className="close" aria-label="Close" disabled={busy} onClick={close}><X size={20} /></button>
        {children}
      </section>
    </dialog>
  );
}

export function Login({ busy, action, error }) {
  const [role, setRole] = useState('customer');
  const [mode, setMode] = useState('login');
  const [step, setStep] = useState('details');
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [otp, setOtp] = useState('');
  const [demoOtp, setDemoOtp] = useState('');
  const [notice, setNotice] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  async function requestCode(event) {
    event.preventDefault();
    const registration = mode === 'register';
    const response = await action(
      registration ? '/auth/register/request' : '/auth/customer/request',
      registration ? { name, mobile } : { mobile }
    );
    if (response) {
      setDemoOtp(response.demoOtp);
      setStep('otp');
      setNotice('');
    }
  }

  async function verifyCode(event) {
    event.preventDefault();
    const registration = mode === 'register';
    const response = await action(
      registration ? '/auth/register/verify' : '/auth/customer/verify',
      { mobile, otp }
    );
    if (registration && response?.user) {
      setMode('login');
      setStep('details');
      setOtp('');
      setDemoOtp('');
      setNotice('Your number is verified. Sign in with a new one-time code.');
    }
  }

  function chooseRole(nextRole) {
    setRole(nextRole);
    setMode('login');
    setStep('details');
    setNotice('');
  }

  return (
    <div>
      <div className="symbol">{role === 'staff' ? <KeyRound size={24} /> : <UserRound size={24} />}</div>
      <h2 id="dialog-title">Welcome to CueDesk</h2>
      <p>Sign in to continue to the table board.</p>
      <div className="options login-roles" aria-label="Account type">
        <button type="button" aria-pressed={role === 'customer'} onClick={() => chooseRole('customer')}>
          Client
        </button>
        <button type="button" aria-pressed={role === 'staff'} onClick={() => chooseRole('staff')}>
          Staff
        </button>
      </div>
      {role === 'staff' ? (
        <form onSubmit={event => {
          event.preventDefault();
          action('/login', { username, password }, 'Staff signed in');
        }}>
          <label className="field">Username
            <input autoComplete="username" required value={username}
              onChange={event => setUsername(event.target.value)} />
          </label>
          <label className="field">Password
            <input type="password" autoComplete="current-password" required value={password}
              onChange={event => setPassword(event.target.value)} />
          </label>
          <p className="hint">Staff demo credentials: <strong>admin / admin</strong></p>
          {error && <p role="alert">{error}</p>}
          <button className="primary wide" disabled={busy}>{busy ? 'Signing in…' : 'Staff sign in'}</button>
        </form>
      ) : (
        <>
          <div className="login-mode">
            <button type="button" aria-pressed={mode === 'login'} onClick={() => {
              setMode('login'); setStep('details'); setNotice('');
            }}>Sign in</button>
            <button type="button" aria-pressed={mode === 'register'} onClick={() => {
              setMode('register'); setStep('details'); setNotice('');
            }}>Create account</button>
          </div>
          {step === 'details' ? (
            <form onSubmit={requestCode}>
              {mode === 'register' && <label className="field">Full name
                <input autoComplete="name" required maxLength={80} value={name}
                  onChange={event => setName(event.target.value)} />
              </label>}
              <label className="field">Mobile number
                <input type="tel" autoComplete="tel" inputMode="tel" required placeholder="+91 98765 43210"
                  value={mobile} onChange={event => setMobile(event.target.value)} />
              </label>
              {notice && <p role="status">{notice}</p>}
              {error && <p role="alert">{error}</p>}
              <button className="primary wide" disabled={busy}>
                <Smartphone size={17} />{busy ? 'Sending…' : mode === 'register' ? 'Verify mobile number' : 'Send login OTP'}
              </button>
              <p className="hint">A one-time code is required. SMS delivery is not configured in this demo.</p>
            </form>
          ) : (
            <form onSubmit={verifyCode}>
              <p>Enter the six-digit code for <strong>{mobile}</strong>.</p>
              {demoOtp && <p className="hint" role="status">Development OTP: <strong>{demoOtp}</strong></p>}
              <label className="field">One-time password
                <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
                  required minLength={6} maxLength={6} value={otp}
                  onChange={event => setOtp(event.target.value)} />
              </label>
              {error && <p role="alert">{error}</p>}
              <button className="primary wide" disabled={busy}>{busy ? 'Verifying…' : 'Verify and continue'}</button>
              <button type="button" className="text-button" disabled={busy} onClick={() => {
                setStep('details'); setOtp(''); setDemoOtp('');
              }}>Use a different number or request a new code</button>
            </form>
          )}
        </>
      )}
    </div>
  );
}

function StartForm({ table, now, action, busy }) {
  const [choice, setChoice] = useState(30);
  const [custom, setCustom] = useState('');
  const minutes = choice === 'Custom' ? Number(custom) : choice;
  const valid = validMinutes(minutes);
  return (
    <form onSubmit={event => {
      event.preventDefault();
      if (valid) action('/sessions', { tableId: table.id, minutes }, table.name + ' started');
    }}>
      <fieldset>
        <legend>Expected duration</legend>
        <div className="options">
          {[30, 60, 90, 'Custom'].map(option => (
            <button type="button" key={option} aria-pressed={choice === option}
              onClick={() => setChoice(option)}>
              {typeof option === 'number' ? option + ' min' : option}
            </button>
          ))}
        </div>
      </fieldset>
      {choice === 'Custom' && <label className="field">Minutes
        <input required type="number" inputMode="numeric" min="5" max="480" step="1" placeholder="5–480"
          value={custom} onChange={event => setCustom(event.target.value)} />
      </label>}
      {valid && <dl>
        <div><dt>Expected finish</dt><dd>{time(now + minutes * MINUTE)}</dd></div>
        <div><dt>Estimated amount</dt><dd>{money(Math.round(table.rate * minutes / 60))}</dd></div>
      </dl>}
      <button className="primary wide" disabled={!valid || busy}>Start session</button>
    </form>
  );
}

function CurrentSession({ session, now, staff, action, busy }) {
  const [confirm, setConfirm] = useState(false);
  const left = remainingMinutes(session, now);
  const { minutes, amount } = bill(session.startedAt, now, session.rate);
  const path = '/sessions/' + session.id;
  return (
    <>
      <dl>
        {staff && session.customerName && <div><dt>Customer</dt><dd>{session.customerName}</dd></div>}
        {staff && session.bookingId && <div><dt>Booking ID</dt><dd>{session.bookingId}</dd></div>}
        <div><dt>Started</dt><dd>{time(session.startedAt)}</dd></div>
        <div><dt>Expected finish</dt><dd>{time(session.expectedEndAt)}</dd></div>
        <div><dt>Time left</dt><dd>{left > 0 ? 'About ' + duration(left) : 'Past expected finish'}</dd></div>
        {staff && session.bookingDuration &&
          <div><dt>Booking duration</dt><dd>{duration(session.bookingDuration)}</dd></div>}
        {staff && session.paymentStatus && <div><dt>Payment status</dt><dd>{session.paymentStatus}</dd></div>}
        {staff && session.source && <div><dt>Booking source</dt><dd>{session.source}</dd></div>}
        {staff && session.estimatedAmount !== null &&
          <div><dt>Estimated amount</dt><dd>{money(session.estimatedAmount)}</dd></div>}
        {staff && <div><dt>Charge so far · {duration(minutes)}</dt><dd>{money(amount)}</dd></div>}
      </dl>
      {staff ? (
        confirm ? (
          <>
            <p>End this session and make the table available? Each started minute is billed.</p>
            <div className="dialog-actions">
              <button className="secondary" disabled={busy} onClick={() => setConfirm(false)}>Go back</button>
              <button className="primary" disabled={busy} onClick={() => action(path + '/end', {})}>Confirm end</button>
            </div>
          </>
        ) : (
          <div className="dialog-actions">
            <button className="secondary" disabled={busy} onClick={() =>
              action(path + '/extend', { expectedEndAt: session.expectedEndAt }, 'Session extended by 15 minutes')
            }>+15 min</button>
            <button className="primary" disabled={busy} onClick={() => setConfirm(true)}>End session</button>
          </div>
        )
      ) : <p>Finish times are estimates. Staff will update the board when play ends.</p>}
    </>
  );
}

function BookingForm({ table, account, now, clubStatus, action, busy }) {
  const [choice, setChoice] = useState(60);
  const [custom, setCustom] = useState('');
  const [date, setDate] = useState(() => localDateKey(now));
  const [startTime, setStartTime] = useState(() => nextStartTime(now));
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const minutes = choice === 'Custom' ? Number(custom) : choice;
  const valid = validMinutes(minutes);
  const startedAt = localDateTimeToEpoch(date, startTime);
  const expectedEnd = startedAt === null ? 0 : startedAt + minutes * MINUTE;
  const withinHours = clubStatus.open && startedAt >= now &&
    startedAt >= clubStatus.openAt && expectedEnd <= clubStatus.closeAt;
  const overlapsSession = table.session && startedAt < table.session.expectedEndAt &&
    expectedEnd > table.session.startedAt;
  const overlapsReservation = table.reservations?.some(reservation =>
    startedAt < reservation.expectedEndAt && expectedEnd > reservation.startedAt
  );
  const available = withinHours && !overlapsSession && !overlapsReservation;

  function change(key, value) {
    if (key === 'date') setDate(value);
    if (key === 'startTime') setStartTime(value);
    setIdempotencyKey(crypto.randomUUID());
  }

  return (
    <form onSubmit={event => {
      event.preventDefault();
      if (valid && available) {
        action('/bookings', { tableId: table.id, minutes, date, startTime, idempotencyKey }, 'Booking successful');
      }
    }}>
      <label className="field">Customer Full Name
        <input value={account.name} readOnly />
      </label>
      <dl>
        <div><dt>Table Number</dt><dd>{table.name}</dd></div>
        <div><dt>Table Type</dt><dd>{table.type}</dd></div>
      </dl>
      <fieldset>
        <legend>Booking Duration</legend>
        <div className="options">
          {[30, 60, 90, 'Custom'].map(option => (
            <button type="button" key={option} aria-pressed={choice === option}
              onClick={() => {
                setChoice(option);
                setIdempotencyKey(crypto.randomUUID());
              }}>
              {typeof option === 'number' ? option + ' min' : option}
            </button>
          ))}
        </div>
      </fieldset>
      {choice === 'Custom' && <label className="field">Minutes
        <input required type="number" inputMode="numeric" min="5" max="480" step="1"
          value={custom} onChange={event => {
            setCustom(event.target.value);
            setIdempotencyKey(crypto.randomUUID());
          }} />
      </label>}
      <label className="field">Booking Date
        <input type="date" value={date} min={localDateKey(now)} max={localDateKey(now)}
          onChange={event => change('date', event.target.value)} />
      </label>
      <label className="field">Start Time
        <input type="time" value={startTime} min={localTimeKey(now)}
          onChange={event => change('startTime', event.target.value)} />
      </label>
      {valid && <dl>
        <div><dt>Start Time</dt><dd>{time(startedAt)}</dd></div>
        <div><dt>Expected End Time</dt><dd>{time(expectedEnd)}</dd></div>
        <div><dt>Booking Date</dt><dd>{date}</dd></div>
        <div><dt>Hourly Rate</dt><dd>{money(table.rate)} / hr</dd></div>
        <div><dt>Total Estimated Amount</dt><dd>{money(Math.round(table.rate * minutes / 60))}</dd></div>
      </dl>}
      {!clubStatus.open && <p role="alert">The club is closed. {clubStatus.label}.</p>}
      {clubStatus.open && startedAt < now && <p role="alert">Choose a future start time.</p>}
      {clubStatus.open && withinHours && overlapsSession &&
        <p role="alert">This table is occupied during the selected time.</p>}
      {clubStatus.open && withinHours && overlapsReservation &&
        <p role="alert">This table is already reserved during the selected time.</p>}
      {clubStatus.open && startedAt >= now && !withinHours &&
        <p role="alert">Choose a time today when the club is open, and finish before closing.</p>}
      <p className="hint">Online reservations are available for today only.</p>
      <button className="primary wide" disabled={!valid || !available || busy}>
        {busy ? 'Processing demo payment…' : 'Pay & Book (Demo)'}
      </button>
      <p className="hint">Demo payment only. No real payment method is used.</p>
    </form>
  );
}

function nextStartTime(now) {
  const ist = new Date(now + 330 * 60_000);
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const next = Math.ceil((minutes + 1) / 15) * 15 % (24 * 60);
  return `${String(Math.floor(next / 60)).padStart(2, '0')}:${String(next % 60).padStart(2, '0')}`;
}

function UpcomingReservations({ table, now }) {
  const reservations = table.reservations?.filter(row => row.bookingStatus === 'scheduled') ?? [];
  if (!reservations.length) return null;
  return (
    <section className="upcoming-reservations">
      <h3>Today’s reservations</h3>
      {reservations.map(reservation => (
        <dl key={reservation.id}>
          <div><dt>Customer</dt><dd>{reservation.customerName}</dd></div>
          <div><dt>Booking ID</dt><dd>{reservation.bookingId}</dd></div>
          <div><dt>Booking Start</dt><dd>{time(reservation.startedAt)}</dd></div>
          <div><dt>Expected End</dt><dd>{time(reservation.expectedEndAt)}</dd></div>
          <div><dt>Remaining time</dt><dd>{reservation.startedAt > now
            ? 'Starts in ' + duration(remainingMinutes({ expectedEndAt: reservation.startedAt }, now))
            : 'Starting now'}</dd></div>
          <div><dt>Booking Duration</dt><dd>{duration(reservation.bookingDuration)}</dd></div>
          <div><dt>Estimated Amount</dt><dd>{money(reservation.estimatedAmount)}</dd></div>
          <div><dt>Payment Status</dt><dd>{reservation.paymentStatus}</dd></div>
          <div><dt>Booking Source</dt><dd>{reservation.source}</dd></div>
        </dl>
      ))}
    </section>
  );
}

export function TableDetails({ table, now, staff, account, clubStatus, action, busy, error, openLogin }) {
  const rate = table.session?.rate ?? table.rate;
  return (
    <>
      <div className="detail-heading">
        <h2 id="dialog-title">{table.name}</h2>
        <Status table={table} now={now} closed={!clubStatus.open} />
      </div>
      <p className="per-hour"><Clock3 size={16} />{money(rate)} per hour · {money(rate / 60)} per minute</p>
      <TableArt table={table} />
      {error && <p role="alert">{error}</p>}
      {table.session ? (
        <>
          <CurrentSession {...{ session: table.session, now, staff, action, busy }} />
          {staff && <UpcomingReservations table={table} now={now} />}
          {!staff && account?.type === 'customer' &&
            <BookingForm {...{ table, account, now, clubStatus, action, busy }} />}
        </>
      ) : staff ? (
        <>
          <UpcomingReservations table={table} now={now} />
          <StartForm {...{ table, now, action, busy }} />
        </>
      ) : account?.type === 'customer' ? (
        <BookingForm {...{ table, account, now, clubStatus, action, busy }} />
      ) : (
        <>
          <p>Sign in with a customer account to book this table online.</p>
          <button className="primary wide" onClick={openLogin}>Sign in to book</button>
        </>
      )}
    </>
  );
}

export function BookingReceipt({ session, table, close }) {
  return (
    <>
      <div className="symbol"><BadgeCheck size={26} /></div>
      <h2 id="dialog-title">Booking Successful</h2>
      <p>Demo Payment Successful</p>
      <dl>
        <div><dt>Customer Name</dt><dd>{session.customerName}</dd></div>
        <div><dt>Booking ID</dt><dd>{session.bookingId}</dd></div>
        <div><dt>Table Number</dt><dd>{table.name}</dd></div>
        <div><dt>Booking Date</dt><dd>{date(session.startedAt)}</dd></div>
        <div><dt>Booking Duration</dt><dd>{duration(session.bookingDuration)}</dd></div>
        <div><dt>Start and End Time</dt>
          <dd>{time(session.startedAt)} – {time(session.expectedEndAt)}</dd></div>
        <div><dt>Estimated Amount</dt><dd>{money(session.estimatedAmount)}</dd></div>
        <div><dt>Payment Status</dt><dd>Demo Payment Successful</dd></div>
      </dl>
      <button className="primary wide" onClick={close}>Done</button>
    </>
  );
}

export function BookingReceiptPanel({ bookings, now }) {
  const visibleBookings = (bookings ?? []).filter(session =>
    !session.endedAt || session.endedAt + 60 * MINUTE > now
  );
  if (!visibleBookings.length) return null;
  return (
    <section className="booking-receipt" aria-label="Booking payment receipt">
      <div className="booking-receipt-heading">
        <div>
          <h2>Your booking receipts</h2>
          <p>Present the relevant demo booking confirmation to staff at check-in.</p>
        </div>
        <BadgeCheck aria-hidden="true" size={26} />
      </div>
      <div className="booking-receipt-list">
        {visibleBookings.map(session => {
          const table = TABLES.find(row => row.id === session.tableId);
          if (!table) return null;
          const status = session.bookingStatus === 'scheduled'
            ? 'Confirmed · Upcoming'
            : session.bookingStatus === 'active' ? 'In play' : 'Completed';
          return (
            <article className="booking-receipt-item" key={session.id}>
              <h3>{table.name} · {session.bookingId}</h3>
              <p className="booking-receipt-status">Demo Payment Successful · {status}</p>
              <dl>
                <div><dt>Customer Name</dt><dd>{session.customerName}</dd></div>
                <div><dt>Booking ID</dt><dd>{session.bookingId}</dd></div>
                <div><dt>Table Number</dt><dd>{table.name}</dd></div>
                <div><dt>Table Type</dt><dd>{table.type}</dd></div>
                <div><dt>Booking Date</dt><dd>{date(session.startedAt)}</dd></div>
                <div><dt>Booking Duration</dt><dd>{duration(session.bookingDuration)}</dd></div>
                <div><dt>Start and End Time</dt>
                  <dd>{time(session.startedAt)} – {time(session.expectedEndAt)}</dd></div>
                <div><dt>Hourly Rate</dt><dd>{money(session.rate)} / hr</dd></div>
                <div><dt>Estimated Amount</dt><dd>{money(session.estimatedAmount)}</dd></div>
                {session.endedAt && <div><dt>Completed</dt>
                  <dd>{date(session.endedAt)} · {time(session.endedAt)}</dd></div>}
              </dl>
            </article>
          );
        })}
      </div>
      <button className="secondary booking-receipt-print" onClick={() => window.print()}>
        <Printer size={17} />Print receipts
      </button>
      <p className="hint">Completed receipts are removed one hour after play ends. Demo payment only; no real payment was collected.</p>
    </section>
  );
}

export function Receipt({ session, table, close }) {
  return (
    <>
      <div className="symbol"><BadgeCheck size={26} /></div>
      <h2 id="dialog-title">Session complete</h2>
      <p>{table.name} is available again.</p>
      <dl>
        <div><dt>Play time</dt><dd>{time(session.startedAt)} – {time(session.endedAt)}</dd></div>
        <div><dt>Billed duration</dt><dd>{duration(session.minutes)}</dd></div>
        <div><dt>Total due</dt><dd>{money(session.amount)}</dd></div>
      </dl>
      <button className="primary wide" onClick={close}>Done</button>
    </>
  );
}
