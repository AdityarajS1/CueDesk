import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { Server } from 'socket.io';
import { findTable, TABLES, validMinutes } from '../shared/club.js';
import { createAuth } from './auth.js';

const dist = fileURLToPath(new URL('../dist', import.meta.url));

export function createApp({ store, pin, demo = false, secureCookies = false, clock = Date.now }) {
  const app = express();
  const server = createServer(app);
  const io = new Server(server, { serveClient: false });
  const auth = createAuth({ store, pin, secureCookies, clock });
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
    const [active, staff] = await Promise.all([store.active(), auth.signedIn(req)]);
    const tables = TABLES.map(table => ({
      ...table, session: active.find(session => session.tableId === table.id) ?? null
    }));
    res.json({ tables, staff, demo, serverTime: clock() });
  });

  api.post('/login', auth.limit, auth.login);
  api.post('/logout', auth.logout);
  api.get('/history', auth.requireStaff, async (req, res) => {
    res.json({ sessions: await store.history() });
  });

  function publish(res, session, status = 200) {
    // A notification contains no staff data. Every client reloads its own snapshot.
    io.emit('board:changed');
    res.status(status).json({ session });
  }

  api.post('/sessions', auth.requireStaff, async (req, res) => {
    const { tableId, minutes } = req.body ?? {};
    const table = findTable(tableId);
    if (!table || !validMinutes(minutes)) {
      return res.status(400).json({ error: 'Select a table and enter 5–480 whole minutes.' });
    }
    const session = await store.start(table, minutes, clock());
    if (!session) {
      return res.status(409).json({ error: 'This table already has an active session.' });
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
    close: () => new Promise(resolve => io.close(resolve))
  };
}
