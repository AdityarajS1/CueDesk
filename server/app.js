import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { Server } from 'socket.io';
import { findTable, MINUTE, TABLES, validMinutes } from '../shared/club.js';
import {
  clubStatus, localDateKey, localDateTimeToEpoch, openingInterval, validClockTime,
  validDateKey, validHours
} from '../shared/hours.js';
import { createAuth } from './auth.js';

const dist = fileURLToPath(new URL('../dist', import.meta.url));

export function createApp({ store, demo = false, secureCookies = false, clock = Date.now }) {
  const app = express();
  const server = createServer(app);
  const io = new Server(server, { serveClient: false });
  const auth = createAuth({ store, secureCookies, clock });
  const api = express.Router();

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        // Allow a local HTTP installation. Use TLS at the proxy in production.
        upgradeInsecureRequests: null,
        connectSrc: ["'self'", 'ws:', 'wss:']
      }
    }
  }));
  app.use('/api', api);
  api.use(cookieParser());
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'POST' && !req.is('application/json')) {
      return res.status(415).json({ error: 'Send a JSON request body.' });
    }
    next();
  });
  api.use(express.json({ limit: '4kb' }));

  api.get('/board', async (req, res) => {
    const account = await auth.actor(req);
    const serverTime = clock();
    await store.activateReservations(serverTime);
    const [active, hours, reservations] = await Promise.all([
      store.active({ includePrivate: account?.type === 'staff' }),
      store.hours(),
      store.reservations(serverTime)
    ]);
    const tables = TABLES.map(table => ({
      ...table,
      session: active.find(session => session.tableId === table.id) ?? null,
      reservations: reservations.filter(reservation => reservation.tableId === table.id)
        .sort((a, b) => a.startedAt - b.startedAt)
        .map(reservation => account?.type === 'staff' ? reservation : ({
          startedAt: reservation.startedAt,
          expectedEndAt: reservation.expectedEndAt
        }))
    }));
    res.json({
      tables, staff: account?.type === 'staff', account, demo, serverTime, hours,
      clubStatus: clubStatus(hours, serverTime)
    });
  });

  api.post('/login', auth.limit, auth.staffLogin);
  api.post('/auth/register/request', auth.limit, auth.requestRegistration);
  api.post('/auth/register/verify', auth.limit, auth.verifyRegistration);
  api.post('/auth/customer/request', auth.limit, auth.requestCustomerLogin);
  api.post('/auth/customer/verify', auth.limit, auth.verifyCustomerLogin);
  api.post('/logout', auth.logout);
  api.get('/history', auth.requireStaff, async (req, res) => {
    res.json({ sessions: await store.history() });
  });
  api.get('/hours', async (req, res) => res.json({ hours: await store.hours() }));

  function publish(res, session, status = 200) {
    // A notification contains no staff data. Every client reloads its own snapshot.
    io.emit('board:changed');
    res.status(status).json({ session });
  }

  api.post('/hours/weekly', auth.requireStaff, async (req, res) => {
    const weekly = req.body?.weekly;
    if (!Array.isArray(weekly) || weekly.length !== 7 ||
        weekly.some((day, index) => day?.day !== index || !validHours(day))) {
      return res.status(400).json({ error: 'Provide valid working hours for all seven weekdays.' });
    }
    await store.setWeeklyHours(weekly);
    io.emit('board:changed');
    res.json({ hours: await store.hours() });
  });
  api.post('/hours/date', auth.requireStaff, async (req, res) => {
    const { date, working, open, close } = req.body ?? {};
    const schedule = { working, open, close };
    if (!validDateKey(date) || !validHours(schedule)) {
      return res.status(400).json({ error: 'Provide a valid date and schedule.' });
    }
    await store.setDateHours(date, schedule);
    io.emit('board:changed');
    res.json({ hours: await store.hours() });
  });
  api.post('/hours/date/:date/clear', auth.requireStaff, async (req, res) => {
    if (!validDateKey(req.params.date)) return res.status(400).json({ error: 'Invalid date.' });
    await store.clearDateHours(req.params.date);
    io.emit('board:changed');
    res.json({ hours: await store.hours() });
  });

  api.post('/bookings', auth.requireCustomer, async (req, res) => {
    const { tableId, minutes, idempotencyKey, date, startTime } = req.body ?? {};
    const table = findTable(tableId);
    if (!table || !validMinutes(minutes) ||
        typeof idempotencyKey !== 'string' || !/^[\w-]{8,128}$/.test(idempotencyKey) ||
        !validDateKey(date) || !validClockTime(startTime)) {
      return res.status(400).json({ error: 'Select a table, today’s date, a valid start time and duration, and submit a valid payment request key.' });
    }
    const now = clock();
    if (date !== localDateKey(now)) {
      return res.status(400).json({ error: 'Online reservations are currently available for today only.' });
    }
    const startsAt = localDateTimeToEpoch(date, startTime);
    if (startsAt < now) {
      return res.status(409).json({ error: 'Choose a start time that has not passed.' });
    }
    const existing = await store.bookingByKey(idempotencyKey, req.account.mobile);
    if (existing) {
      if (existing.tableId !== table.id || existing.bookingDuration !== minutes ||
          existing.startedAt !== startsAt) {
        return res.status(409).json({ error: 'This payment request key has already been used.' });
      }
      return res.status(200).json({ session: existing });
    }

    const hours = await store.hours();
    const status = clubStatus(hours, now);
    const interval = openingInterval(hours, now);
    if (!status.open || !interval) {
      return res.status(409).json({
        error: status.nextOpenAt
          ? `The club is closed. ${status.label}.`
          : `The club is closed. ${status.label}.`
      });
    }
    const expectedEndAt = startsAt + minutes * MINUTE;
    if (startsAt < interval.openAt || startsAt >= interval.closeAt || expectedEndAt > interval.closeAt) {
      return res.status(409).json({ error: 'This booking must finish before the club closes.' });
    }

    const session = await store.reserve(table, startsAt, minutes, now, {
      customerName: req.account.name,
      customerId: req.account.mobile,
      source: 'Online',
      paymentStatus: 'Demo payment successful',
      idempotencyKey
    });
    if (!session) {
      return res.status(409).json({
        error: 'Sorry! This table has just been booked by another customer. Please select another available table.'
      });
    }
    publish(res, session, 201);
  });
  api.get('/bookings/mine', auth.requireCustomer, async (req, res) => {
    res.json({ bookings: await store.customerBookings(req.account.mobile, clock()) });
  });

  api.post('/sessions', auth.requireStaff, async (req, res) => {
    const { tableId, minutes } = req.body ?? {};
    const table = findTable(tableId);
    if (!table || !validMinutes(minutes)) {
      return res.status(400).json({ error: 'Select a table and enter 5–480 whole minutes.' });
    }
    const now = clock();
    const hours = await store.hours();
    const status = clubStatus(hours, now);
    const interval = openingInterval(hours, now);
    if (!status.open || !interval) {
      return res.status(409).json({ error: `The club is closed. ${status.label}.` });
    }
    if (now + minutes * MINUTE > interval.closeAt) {
      return res.status(409).json({ error: 'This session must finish before the club closes.' });
    }
    const session = await store.start(table, minutes, now, {
      customerName: 'Walk-in',
      source: 'Walk-in',
      paymentStatus: 'Pay at club'
    });
    if (!session) {
      return res.status(409).json({ error: 'This table is already occupied or reserved during that time.' });
    }
    publish(res, session, 201);
  });

  api.param('id', (req, res, next, id) => {
    if (!/^[0-9a-f]{24}$/i.test(id)) return res.status(400).json({ error: 'Invalid session ID.' });
    next();
  });
  api.post('/sessions/:id/extend', auth.requireStaff, async (req, res) => {
    const expected = req.body?.expectedEndAt;
    if (!Number.isSafeInteger(expected) || expected <= 0 || expected > 8.64e15) {
      return res.status(400).json({ error: 'A valid expected finish time is required.' });
    }
    const session = await store.extend(req.params.id, expected, clock());
    if (!session) {
      return res.status(409).json({ error: 'This session has changed. Check the current time and try again.' });
    }
    publish(res, session);
  });
  api.post('/sessions/:id/end', auth.requireStaff, async (req, res) => {
    const session = await store.end(req.params.id, clock());
    if (!session) return res.status(409).json({ error: 'This session is no longer active.' });
    publish(res, session);
  });

  const reservationTimer = setInterval(async () => {
    try {
      if (await store.activateReservations(clock())) io.emit('board:changed');
    } catch (error) {
      console.error('Unable to activate scheduled bookings:', error.name, error.code);
    }
  }, 5000);

  api.use((req, res) => res.status(404).json({ error: 'Unknown API route.' }));
  app.use(express.static(dist, { index: 'index.html' }));

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.status === 400) return res.status(400).json({ error: 'Invalid JSON.' });
    if (error.status === 413) return res.status(413).json({ error: 'Request too large.' });
    console.error('Request failed:', req.method, req.path, error.name, error.code);
    res.status(503).json({ error: 'Club data is temporarily unavailable. Please retry.' });
  });

  return {
    server,
    close: () => {
      clearInterval(reservationTimer);
      return new Promise(resolve => io.close(resolve));
    }
  };
}
