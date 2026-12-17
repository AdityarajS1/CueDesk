import { useState } from 'react';
import {
  Clock3, LayoutGrid, List, MapPin, SearchX, Timer, CircleCheck, Hourglass
} from 'lucide-react';
import { CLUB, TYPES, nextFinish, remainingMinutes } from '../../shared/club.js';
import { duration, money, time } from './format';
import TableArt from './TableArt';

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

export function Status({ table, now }) {
  const late = table.session && remainingMinutes(table.session, now) <= 0;
  const state = !table.session ? 'available' : late ? 'late' : 'playing';
  return (
    <span className={'status ' + state}>
      <i className="dot" />
      {!table.session ? 'Available' : late ? 'Over time' : 'In play'}
    </span>
  );
}

function Hero({ tables, now, connected }) {
  const count = tables.filter(row => !row.session).length;
  const next = nextFinish(tables, now);
  return (
    <section className="hero">
      <div className="location"><MapPin size={16} />{CLUB}</div>
      <div className="heading">
        <h1>Table availability</h1>
        <span className={connected ? 'live' : 'live paused'}>
          <i className="dot" />{connected ? 'Live' : 'Syncing'}
        </span>
      </div>
      <div className="stats">
        <span><i className="dot free" />{count} available</span>
        <span><i className="dot busy" />{tables.length - count} in play</span>
        {next && <span><Clock3 size={16} />Next free in ~{duration(remainingMinutes(next, now))}</span>}
      </div>
    </section>
  );
}

function TableCard({ table, now, staff, open }) {
  const session = table.session;
  const left = session && remainingMinutes(session, now);
  return (
    <button className="table-card" onClick={() => open(table)} aria-haspopup="dialog"
            data-table={table.id}>
      <span className="card-heading">
        <strong>{table.name}</strong>
        <Status table={table} now={now} />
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
      {staff && <span className={'action' + (session ? ' secondary' : '')}>
        {session ? 'Manage session' : 'Start session'}
      </span>}
    </button>
  );
}

export default function Board({ board, connected, now, open }) {
  const [type, setType] = useState('All tables');
  const [free, setFree] = useState(false);
  const [list, setList] = useState(false);
  const visible = board.tables.filter(row =>
    (type === 'All tables' || type === row.type) && (!free || !row.session)
  );
  return (
    <>
      <Hero tables={board.tables} now={now} connected={connected} />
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
        {visible.map(table => <TableCard key={table.id} {...{ table, now, open }} staff={board.staff} />)}
        {!visible.length && <div className="empty">
          <SearchX size={30} />
          <h2>All matching tables are in play</h2>
          <button className="secondary" onClick={() => setFree(false)}>Show occupied tables</button>
        </div>}
      </section>
    </>
  );
}
