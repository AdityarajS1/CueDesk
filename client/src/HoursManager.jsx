import { useEffect, useState } from 'react';
import { api } from './api';
import { localDateKey, scheduleForDate } from '../../shared/hours.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function HoursManager({ hours, refresh }) {
  const [selectedDate, setSelectedDate] = useState(() => localDateKey(new Date()));
  const [weekly, setWeekly] = useState(hours.weekly);
  const [day, setDay] = useState(() => scheduleForDate(hours, selectedDate));
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setWeekly(hours.weekly);
    setDay(scheduleForDate(hours, selectedDate));
  }, [hours, selectedDate]);

  async function save(path, body, success) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api(path, body);
      await refresh();
      setMessage(success);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function updateWeek(index, key, value) {
    setWeekly(current => current.map((entry, dayIndex) =>
      dayIndex === index ? { ...entry, [key]: value } : entry
    ));
  }

  return (
    <section className="hours-manager">
      <div className="hours-heading">
        <div>
          <h2>Manage Club Hours</h2>
          <p>Set regular weekly hours and date-specific holidays or changes. Times use India Standard Time.</p>
        </div>
      </div>
      {error && <p className="hours-error" role="alert">{error}</p>}
      {message && <p className="hours-success" role="status">{message}</p>}

      <section className="weekly-hours" aria-labelledby="weekly-hours-title">
        <h3 id="weekly-hours-title">Regular weekly hours</h3>
        <div className="weekly-hours-grid">
          {weekly.map((entry, index) => (
            <div className="weekly-hour-row" key={entry.day}>
              <strong>{DAYS[entry.day]}</strong>
              <label>
                <input type="checkbox" checked={entry.working}
                  onChange={event => updateWeek(index, 'working', event.target.checked)} />
                Working day
              </label>
              <label>Opens
                <input type="time" value={entry.open} disabled={!entry.working}
                  onChange={event => updateWeek(index, 'open', event.target.value)} />
              </label>
              <label>Closes
                <input type="time" value={entry.close} disabled={!entry.working}
                  onChange={event => updateWeek(index, 'close', event.target.value)} />
              </label>
            </div>
          ))}
        </div>
        <button className="primary" disabled={busy}
          onClick={() => save('/hours/weekly', { weekly }, 'Weekly hours saved')}>
          {busy ? 'Saving…' : 'Save weekly hours'}
        </button>
      </section>

      <section className="date-hours" aria-labelledby="date-hours-title">
        <h3 id="date-hours-title">Date override</h3>
        <div className="date-hours-fields">
          <label className="field">Select date
            <input type="date" value={selectedDate}
              onChange={event => setSelectedDate(event.target.value)} />
          </label>
          <label className="field">Day status
            <select value={day.working ? 'working' : 'holiday'}
              onChange={event => setDay(current => ({ ...current, working: event.target.value === 'working' }))}>
              <option value="working">Working Day</option>
              <option value="holiday">Holiday</option>
            </select>
          </label>
          <label className="field">Opens
            <input type="time" value={day.open ?? '10:00'} disabled={!day.working}
              onChange={event => setDay(current => ({ ...current, open: event.target.value }))} />
          </label>
          <label className="field">Closes
            <input type="time" value={day.close ?? '23:00'} disabled={!day.working}
              onChange={event => setDay(current => ({ ...current, close: event.target.value }))} />
          </label>
        </div>
        <div className="hours-actions">
          <button className="primary" disabled={busy}
            onClick={() => save('/hours/date', { date: selectedDate, ...day }, 'Date schedule saved')}>
            {busy ? 'Saving…' : 'Save date schedule'}
          </button>
          <button className="secondary" disabled={busy}
            onClick={() => save(`/hours/date/${selectedDate}/clear`, {}, 'Date override removed')}>
            Use weekly hours
          </button>
        </div>
      </section>
    </section>
  );
}
