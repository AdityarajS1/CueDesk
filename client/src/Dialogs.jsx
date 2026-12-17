import { useEffect, useRef, useState } from 'react';
import { KeyRound, X, Clock3, BadgeCheck } from 'lucide-react';
import { bill, MINUTE, validMinutes, remainingMinutes } from '../../shared/club.js';
import { DEMO_PIN } from '../../shared/examples.js';
import { duration, money, time } from './format';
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

export function Login({ demo, busy, action, error, history }) {
  const [pin, setPin] = useState('');
  return (
    <form onSubmit={event => {
      event.preventDefault();
      action('/login', { pin }, 'Staff access enabled');
    }}>
      <div className="symbol"><KeyRound size={24} /></div>
      <h2 id="dialog-title">Staff login</h2>
      <p>{history ? 'Sign in to view completed sessions.' : 'Enter your staff PIN to manage table sessions.'}</p>
      <label className="field">Staff PIN
        <input type="password" autoComplete="current-password" inputMode="numeric"
          pattern="[0-9]{6,12}" placeholder="6–12 digits" required minLength={6} maxLength={12}
          value={pin} onChange={event => setPin(event.target.value)} />
      </label>
      {demo && <p className="hint">Demo PIN <strong>{DEMO_PIN}</strong></p>}
      {error && <p role="alert">{error}</p>}
      <button className="primary wide" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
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
        <div><dt>Started</dt><dd>{time(session.startedAt)}</dd></div>
        <div><dt>Expected finish</dt><dd>{time(session.expectedEndAt)}</dd></div>
        <div><dt>Time left</dt><dd>{left > 0 ? 'About ' + duration(left) : 'Past expected finish'}</dd></div>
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

export function TableDetails({ table, now, staff, action, busy, error, close }) {
  const rate = table.session?.rate ?? table.rate;
  return (
    <>
      <div className="detail-heading">
        <h2 id="dialog-title">{table.name}</h2>
        <Status table={table} now={now} />
      </div>
      <p className="per-hour"><Clock3 size={16} />{money(rate)} per hour · {money(rate / 60)} per minute</p>
      <TableArt table={table} />
      {error && <p role="alert">{error}</p>}
      {table.session ? (
        <CurrentSession {...{ session: table.session, now, staff, action, busy }} />
      ) : staff ? (
        <StartForm {...{ table, now, action, busy }} />
      ) : (
        <>
          <p>This table is available for walk-ins. Check in at the front desk to start playing.</p>
          <button className="primary wide" onClick={close}>Back to board</button>
        </>
      )}
    </>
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
