import { useState } from 'react';
import {
  Clock3, LayoutGrid, List, MapPin, SearchX, Timer, CircleCheck, Hourglass
} from 'lucide-react';
import { CLUB, TYPES, nextFinish, remainingMinutes } from '../../shared/club.js';
import { duration, money, time } from './format';
import TableArt from './TableArt';
import HoursManager from './HoursManager';

export function TypeFilter({ type, setType, tables }) {
  return (
    <div className="types" role="group" aria-label="Table type">
      {['All tables', ...TYPES].map(label => (
        <button key={label} aria-pressed={type === label} onClick={() => setType(label)}>
          {label}
          {tables && <span>{tables.filter(t => label === 'All tables' || t.type === label).length}</span>}
        </button>
      ))}
    </div>
  );
}

export function Status({ table, now, closed = false }) {
  const late = table.session && remainingMinutes(table.session, now) <= 0;
  const state = !table.session ? closed ? 'closed' : 'available' : late ? 'late' : 'playing';
  return (
    <span className={'status ' + state}>
      <i className="dot" />
      {!table.session ? closed ? 'Closed' : 'Available' : late ? 'Over time' : 'In play'}
    </span>
  );
}

function Hero({ tables, now, connected, syncing, clubStatus }) {
  const count = tables.filter(row => !row.session).length;
  const next = nextFinish(tables, now);
  const status = connected ? 'Live' : syncing ? 'Syncing' : 'Offline';
  const statusClass = connected ? 'live' : syncing ? 'live paused' : 'live offline';
  return (
    <section className="hero">
      <div className="location"><MapPin size={16} />{CLUB}</div>
      <div className="heading">
        <h1>Table availability</h1>
        <span className={statusClass}>
          <i className="dot" />{status}
        </span>
      </div>
      <p className={'club-status ' + (clubStatus.open ? 'club-open' : 'club-closed')}>
        <i className="dot" />{clubStatus.label}
        {!clubStatus.open && clubStatus.nextOpenAt &&
          <span> · Next opening {time(clubStatus.nextOpenAt)}</span>}
      </p>
      <div className="stats">
        <span><i className="dot free" />{count} available</span>
        <span><i className="dot busy" />{tables.length - count} in play</span>
        {next && <span><Clock3 size={16} />Next free in ~{duration(remainingMinutes(next, now))}</span>}
      </div>
    </section>
  );
}

function TableCard({ table, now, staff, open, clubOpen }) {
  const session = table.session;
  const reservation = table.reservations?.find(row => row.expectedEndAt > now);
  const left = session && remainingMinutes(session, now);
  return (
    <article className="table-card" data-table={table.id}>
      <button className="table-card-main" onClick={() => open(table)} aria-haspopup="dialog">
        <span className="card-heading">
          <strong>{table.name}</strong>
          <Status table={table} now={now} closed={!clubOpen} />
        </span>
        <TableArt table={table} />
        <span className="card-footer">
          <span className="rate"><b>{money(session?.rate ?? table.rate)}</b> / hr</span>
          {session ? (
            <span className={'estimate' + (left <= 0 ? ' overtime' : '')}>
              {left > 0 ? <Timer size={16} /> : <Hourglass size={16} />}
              {left > 0 ? 'Est. ' + time(session.expectedEndAt) : 'Past expected finish'}
            </span>
          ) : (
            <span className="ready"><CircleCheck size={16} />Ready to play</span>
          )}
        </span>
        {reservation && <span className="reservation-note">
          Reserved today {time(reservation.startedAt)}
          {staff && reservation.customerName ? ` · ${reservation.customerName}` : ''}
        </span>}
      </button>
      {!staff && (
        <button className="primary wide card-book" disabled={!clubOpen}
          onClick={() => open(table)}>
          {clubOpen ? session ? 'Reserve later' : 'Book Now' : 'Club closed'}
        </button>
      )}
      {staff && <button className={'action' + (session ? ' secondary' : '')}
        onClick={() => open(table)}>
        {session ? 'Manage session' : 'Start session'}
      </button>}
    </article>
  );
}

export default function Board({ board, connected, syncing, now, open, refresh }) {
  const [type, setType] = useState('All tables');
  const [free, setFree] = useState(false);
  const [list, setList] = useState(false);
  const visible = board.tables.filter(row =>
    (type === 'All tables' || type === row.type) && (!free || !row.session)
  );
  return (
    <>
      <Hero tables={board.tables} now={now} connected={connected} syncing={syncing}
        clubStatus={board.clubStatus} />
      <div className="toolbar">
        <TypeFilter type={type} setType={setType} tables={board.tables} />
        <div className="view-controls">
          <button className="switch" role="switch" aria-checked={free} onClick={() => setFree(!free)}>
            <span className="switch-track" />Available only
          </button>
          <div className="layout-toggle" role="group" aria-label="Board layout">
            <button onClick={() => setList(false)} aria-label="Grid view" aria-pressed={!list}><LayoutGrid size={18}/></button>
            <button onClick={() => setList(true)} aria-label="List view" aria-pressed={list}><List size={19}/></button>
          </div>
        </div>
      </div>
      <section aria-label="Club tables" className={list ? 'tables list' : 'tables'}>
        {visible.map(table => <TableCard key={table.id} {...{ table, now, open }}
          staff={board.staff} clubOpen={board.clubStatus.open} />)}
        {!visible.length && <div className="empty">
          <SearchX size={30} />
          <h2>All matching tables are in play</h2>
          <button className="secondary" onClick={() => setFree(false)}>Show occupied tables</button>
        </div>}
      </section>
      {board.staff && <HoursManager hours={board.hours} refresh={refresh} />}
    </>
  );
}
