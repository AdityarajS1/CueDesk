import { useState } from 'react';
import { History as Clock } from 'lucide-react';
import { findTable } from '../../shared/club.js';
import { TypeFilter } from './Board';
import { date, duration, money, time } from './format';

export default function History({ sessions }) {
  const [type, setType] = useState('All tables');
  const filtered = sessions?.filter(row =>
    type === 'All tables' || findTable(row.tableId)?.type === type
  );
  return (
    <section className="history">
      <h1>Session history</h1>
      <p>Last 100 completed sessions · Pune time (IST)</p>
      <div className="toolbar">
        <TypeFilter type={type} setType={setType} />
      </div>
      {!filtered ? <p role="status">Loading history…</p> : filtered.length ? (
        <div className="history-table">
          <table>
            <thead>
              <tr>{['Table', 'Date', 'Started', 'Ended', 'Duration', 'Amount'].map(label =>
                <th key={label} scope="col">{label}</th>
              )}</tr>
            </thead>
            <tbody>
              {filtered.map(row => (
                <tr key={row.id}>
                  <th scope="row">{findTable(row.tableId)?.name || row.tableId}</th>
                  <td>{date(row.startedAt)}</td>
                  <td data-label="Started">{time(row.startedAt)}</td>
                  <td data-label="Ended">
                    {time(row.endedAt)}
                    {date(row.startedAt) !== date(row.endedAt) && <small> {date(row.endedAt)}</small>}
                  </td>
                  <td data-label="Duration">{duration(row.minutes)}</td>
                  <td data-label="Amount"><strong>{money(row.amount)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="empty"><Clock /><h2>No completed sessions yet</h2></div>}
    </section>
  );
}
