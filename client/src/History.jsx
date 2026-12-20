import { useMemo, useState } from 'react';
import { History as Clock, RotateCcw, Search } from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis
} from 'recharts';
import { findTable, TABLES, TYPES } from '../../shared/club.js';
import { localDateKey } from '../../shared/hours.js';
import { date, duration, money, time } from './format';

const IST_OFFSET = 330 * 60_000;

function dayStart(key) {
  const [year, month, day] = key.split('-').map(Number);
  return Date.UTC(year, month - 1, day) - IST_OFFSET;
}

function addDays(key, count) {
  const [year, month, day] = key.split('-').map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + count));
  return [value.getUTCFullYear(), String(value.getUTCMonth() + 1).padStart(2, '0'),
    String(value.getUTCDate()).padStart(2, '0')].join('-');
}

function mondayOf(key) {
  const [year, month, day] = key.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return addDays(key, -(weekday === 0 ? 6 : weekday - 1));
}

function weekRange(value) {
  const match = /^(\d{4})-W(\d{2})$/.exec(value ?? '');
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = `${year}-01-04`;
  const firstMonday = mondayOf(jan4);
  const start = addDays(firstMonday, (week - 1) * 7);
  return { start: dayStart(start), end: dayStart(addDays(start, 7)) };
}

function dateRange(filters, today) {
  const currentWeek = mondayOf(today);
  switch (filters.period) {
    case 'today':
      return { start: dayStart(today), end: dayStart(addDays(today, 1)) };
    case 'this-week':
      return { start: dayStart(currentWeek), end: dayStart(addDays(currentWeek, 7)) };
    case 'last-week': {
      const start = addDays(currentWeek, -7);
      return { start: dayStart(start), end: dayStart(addDays(start, 7)) };
    }
    case 'week':
      return weekRange(filters.week);
    case 'date':
      return filters.date
        ? { start: dayStart(filters.date), end: dayStart(addDays(filters.date, 1)) }
        : null;
    case 'month':
      if (!filters.month) return null;
      return {
        start: dayStart(`${filters.month}-01`),
        end: dayStart(`${filters.month}-01`.replace(/(\d{4})-(\d{2})-\d{2}/,
          (_, year, month) => month === '12' ? `${Number(year) + 1}-01-01` :
            `${year}-${String(Number(month) + 1).padStart(2, '0')}-01`))
      };
    case 'year':
      if (!filters.year) return null;
      return { start: dayStart(`${filters.year}-01-01`), end: dayStart(`${Number(filters.year) + 1}-01-01`) };
    case 'custom':
      if (!filters.from || !filters.to) return null;
      return { start: dayStart(filters.from), end: dayStart(addDays(filters.to, 1)) };
    default:
      return null;
  }
}

function groupBy(rows, keyFor) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyFor(row);
    const current = groups.get(key) ?? { key, amount: 0, bookings: 0 };
    current.amount += row.amount ?? 0;
    current.bookings++;
    groups.set(key, current);
  }
  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
}

function weekKey(value) {
  const key = localDateKey(value);
  const monday = mondayOf(key);
  const [year, month, day] = monday.split('-').map(Number);
  const jan4 = `${year}-01-04`;
  const firstMonday = mondayOf(jan4);
  const week = Math.floor((dayStart(monday) - dayStart(firstMonday)) / (7 * 86_400_000)) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

function monthLabel(key) {
  const [year, month] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', month: 'short', year: 'numeric' })
    .format(new Date(Date.UTC(year, month - 1, 1)));
}

function dayLabel(key) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC', day: 'numeric', month: 'short'
  }).format(new Date(`${key}T00:00:00Z`));
}

function ChartCard({ title, children }) {
  return <section className="analytics-chart"><h3>{title}</h3>{children}</section>;
}

export default function History({ sessions, now = Date.now() }) {
  const today = localDateKey(now);
  const [filters, setFilters] = useState({
    query: '', customer: '', bookingId: '', tableId: '', type: 'All tables', period: 'all',
    week: '', date: today, month: today.slice(0, 7), year: today.slice(0, 4),
    from: '', to: ''
  });
  const years = useMemo(() => [...new Set((sessions ?? []).map(row =>
    localDateKey(row.endedAt ?? row.startedAt).slice(0, 4)
  ))].sort().reverse(), [sessions]);
  const filtered = useMemo(() => {
    if (!sessions) return null;
    const range = dateRange(filters, today);
    const query = filters.query.trim().toLowerCase();
    const customer = filters.customer.trim().toLowerCase();
    const bookingId = filters.bookingId.trim().toLowerCase();
    let rows = sessions.filter(row => {
      const table = findTable(row.tableId);
      const completedAt = row.endedAt ?? row.startedAt;
      const searchValues = `${row.customerName ?? ''} ${row.bookingId ?? ''} ${table?.name ?? row.tableId}`.toLowerCase();
      return (!range || (completedAt >= range.start && completedAt < range.end)) &&
        (!query || searchValues.includes(query)) &&
        (!customer || (row.customerName ?? '').toLowerCase().includes(customer)) &&
        (!bookingId || (row.bookingId ?? '').toLowerCase().includes(bookingId)) &&
        (!filters.tableId || row.tableId === filters.tableId) &&
        (filters.type === 'All tables' || table?.type === filters.type);
    });
    if (filters.period === 'highest-days') {
      const totals = groupBy(rows, row => localDateKey(row.endedAt ?? row.startedAt));
      const topDays = new Set(totals.sort((a, b) => b.amount - a.amount).slice(0, 5).map(row => row.key));
      rows = rows.filter(row => topDays.has(localDateKey(row.endedAt ?? row.startedAt)));
    }
    return rows;
  }, [sessions, filters, today]);

  const analytics = useMemo(() => {
    if (!filtered) return null;
    const yearsData = groupBy(filtered, row => localDateKey(row.endedAt ?? row.startedAt).slice(0, 4))
      .map(row => ({ ...row, label: row.key }));
    const monthsData = groupBy(filtered, row => localDateKey(row.endedAt ?? row.startedAt).slice(0, 7))
      .slice(-24).map(row => ({ ...row, label: monthLabel(row.key) }));
    const weeksData = groupBy(filtered, row => weekKey(row.endedAt ?? row.startedAt))
      .slice(-16).map(row => ({ ...row, label: row.key.replace('-', ' ') }));
    const daysData = groupBy(filtered, row => localDateKey(row.endedAt ?? row.startedAt))
      .slice(-31).map(row => ({ ...row, label: dayLabel(row.key) }));
    const byDay = groupBy(filtered, row => localDateKey(row.endedAt ?? row.startedAt));
    const byMonth = groupBy(filtered, row => localDateKey(row.endedAt ?? row.startedAt).slice(0, 7));
    const typeData = TYPES.map(type => ({
      label: type,
      amount: filtered.filter(row => findTable(row.tableId)?.type === type)
        .reduce((sum, row) => sum + (row.amount ?? 0), 0)
    }));
    const total = filtered.reduce((sum, row) => sum + (row.amount ?? 0), 0);
    return {
      yearsData, monthsData, weeksData, daysData, typeData, total,
      highestDay: [...byDay].sort((a, b) => b.amount - a.amount)[0],
      highestMonth: [...byMonth].sort((a, b) => b.amount - a.amount)[0]
    };
  }, [filtered]);

  function update(key, value) {
    setFilters(current => ({ ...current, [key]: value }));
  }

  function clearFilters() {
    setFilters({
      query: '', customer: '', bookingId: '', tableId: '', type: 'All tables', period: 'all',
      week: '', date: today, month: today.slice(0, 7), year: today.slice(0, 4),
      from: '', to: ''
    });
  }

  return (
    <section className="history">
      <h1>Session history</h1>
      <p>Completed sessions, active staff sessions and successful demo bookings · unfinished entries use estimates · Pune time (IST)</p>
      <div className="analytics-filters">
        <label className="analytics-search"><Search size={18} />
          <input type="search" placeholder="Search customer, booking ID or table"
            value={filters.query} onChange={event => update('query', event.target.value)} />
        </label>
        <label>Customer name
          <input value={filters.customer} placeholder="Filter by customer"
            onChange={event => update('customer', event.target.value)} />
        </label>
        <label>Booking ID
          <input value={filters.bookingId} placeholder="Filter by booking ID"
            onChange={event => update('bookingId', event.target.value)} />
        </label>
        <label>Table number
          <select value={filters.tableId} onChange={event => update('tableId', event.target.value)}>
            <option value="">All tables</option>
            {TABLES.map(table => <option value={table.id} key={table.id}>{table.name}</option>)}
          </select>
        </label>
        <label>Table type
          <select value={filters.type} onChange={event => update('type', event.target.value)}>
            <option>All tables</option>
            {TYPES.map(type => <option key={type}>{type}</option>)}
          </select>
        </label>
        <label>Date range
          <select value={filters.period} onChange={event => update('period', event.target.value)}>
            <option value="all">All time</option>
            <option value="today">Today</option>
            <option value="this-week">This week</option>
            <option value="last-week">Last week</option>
            <option value="week">Select specific week</option>
            <option value="date">Select specific date</option>
            <option value="month">Select month</option>
            <option value="year">Select year</option>
            <option value="custom">Custom date range</option>
            <option value="highest-days">Highest earning days</option>
          </select>
        </label>
        {filters.period === 'week' && <label>Week
          <input type="week" value={filters.week} onChange={event => update('week', event.target.value)} />
        </label>}
        {filters.period === 'date' && <label>Date
          <input type="date" value={filters.date} onChange={event => update('date', event.target.value)} />
        </label>}
        {filters.period === 'month' && <label>Month
          <input type="month" value={filters.month} onChange={event => update('month', event.target.value)} />
        </label>}
        {filters.period === 'year' && <label>Year
          <select value={filters.year} onChange={event => update('year', event.target.value)}>
            {[...new Set([...years, today.slice(0, 4)])].sort().reverse()
              .map(year => <option key={year} value={year}>{year}</option>)}
          </select>
        </label>}
        {filters.period === 'custom' && <>
          <label>From<input type="date" value={filters.from}
            onChange={event => update('from', event.target.value)} /></label>
          <label>To<input type="date" value={filters.to}
            onChange={event => update('to', event.target.value)} /></label>
        </>}
        <button className="secondary clear-filters" onClick={clearFilters}>
          <RotateCcw size={16} />Clear filters
        </button>
      </div>

      {!analytics ? <p role="status">Loading session history and earnings…</p> : (
        <>
          <div className="earnings-cards">
            <article><span>Total value</span><strong>{money(analytics.total)}</strong>
              <small>Final bills + estimates until checkout</small></article>
            <article><span>Bookings in view</span><strong>{filtered.length.toLocaleString('en-IN')}</strong></article>
            <article><span>Highest earning day</span>
              <strong>{analytics.highestDay ? money(analytics.highestDay.amount) : money(0)}</strong>
              <small>{analytics.highestDay ? date(dayStart(analytics.highestDay.key)) : 'No completed sessions'}</small>
            </article>
            <article><span>Highest earning month</span>
              <strong>{analytics.highestMonth ? money(analytics.highestMonth.amount) : money(0)}</strong>
              <small>{analytics.highestMonth ? monthLabel(analytics.highestMonth.key) : 'No completed sessions'}</small>
            </article>
          </div>
          <div className="analytics-grid">
            <ChartCard title="Year-wise earnings">
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={analytics.yearsData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" /><YAxis tickFormatter={value => `₹${value}`} />
                  <Tooltip formatter={value => money(value)} />
                  <Bar dataKey="amount" name="Earnings" fill="#08734d" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Monthly earnings">
              <ResponsiveContainer width="100%" height={250}>
                <LineChart data={analytics.monthsData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" /><YAxis tickFormatter={value => `₹${value}`} />
                  <Tooltip formatter={value => money(value)} />
                  <Line type="monotone" dataKey="amount" name="Earnings" stroke="#08734d"
                    strokeWidth={3} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Weekly earnings">
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={analytics.weeksData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" /><YAxis tickFormatter={value => `₹${value}`} />
                  <Tooltip formatter={value => money(value)} />
                  <Bar dataKey="amount" name="Earnings" fill="#198d68" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Daily earnings">
              <ResponsiveContainer width="100%" height={250}>
                <LineChart data={analytics.daysData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" /><YAxis tickFormatter={value => `₹${value}`} />
                  <Tooltip formatter={value => money(value)} />
                  <Line type="monotone" dataKey="amount" name="Earnings" stroke="#bf6b2b"
                    strokeWidth={3} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Pool vs Snooker earnings">
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={analytics.typeData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" /><YAxis tickFormatter={value => `₹${value}`} />
                  <Tooltip formatter={value => money(value)} />
                  <Legend />
                  <Bar dataKey="amount" name="Earnings" fill="#075541" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>
          <div className="history-table">
            <table>
              <thead>
                <tr>                {['Table', 'Customer', 'Booking ID', 'Status', 'Date', 'Started', 'Ended', 'Duration', 'Amount'].map(label =>
                  <th key={label} scope="col">{label}</th>
                )}</tr>
              </thead>
              <tbody>
                {filtered.map(row => (
                  <tr key={row.id}>
                    <th scope="row">{findTable(row.tableId)?.name || row.tableId}</th>
                    <td data-label="Customer">{row.customerName || 'Walk-in'}</td>
                    <td data-label="Booking ID">{row.bookingId || '—'}</td>
                    <td data-label="Status">{row.bookingStatus === 'scheduled'
                      ? 'Scheduled'
                      : row.endedAt ? 'Completed' : 'In play'}</td>
                    <td>{date(row.startedAt)}</td>
                    <td data-label="Started">{time(row.startedAt)}</td>
                    <td data-label="Ended">
                      {row.endedAt ? time(row.endedAt) : '—'}
                      {row.endedAt && date(row.startedAt) !== date(row.endedAt) &&
                        <small> {date(row.endedAt)}</small>}
                    </td>
                    <td data-label="Duration">{duration(row.minutes)}</td>
                    <td data-label="Amount"><strong>{money(row.amount)}</strong>
                      {!row.endedAt && <small>Estimate</small>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!filtered.length && <div className="empty"><Clock /><h2>No completed sessions match these filters</h2></div>}
          </div>
        </>
      )}
    </section>
  );
}
