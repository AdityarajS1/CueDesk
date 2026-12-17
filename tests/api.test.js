import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, test } from 'node:test';
import { MongoClient } from 'mongodb';
import { io } from 'socket.io-client';
import { bill, MINUTE, nextFinish, remainingMinutes } from '../shared/club.js';
import { createApp } from '../server/app.js';
import { openStore } from '../server/store.js';
import { temporaryMongo } from '../server/temporary.js';

const pin = '895714';
let mongo, store, app, client, sessions, baseUrl, now, cookie;

async function request(path, body, auth = cookie) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) headers.Cookie = auth;
  const response = await fetch(baseUrl + '/api' + path, {
    method: body === undefined ? 'GET' : 'POST',
    body: JSON.stringify(body), headers
  });
  return {
    status: response.status,
    cookie: response.headers.get('set-cookie'),
    data: response.status === 204 ? null : await response.json()
  };
}

before(async () => {
  mongo = await temporaryMongo();
  store = await openStore(mongo.uri);
  client = new MongoClient(mongo.uri);
  sessions = client.db().collection('sessions');
  app = createApp({ store, pin, clock: () => now });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  baseUrl = 'http://127.0.0.1:' + app.server.address().port;
});

beforeEach(async () => {
  now = Date.now();
  await sessions.deleteMany({});
  const login = await request('/login', { pin }, null);
  assert.equal(login.status, 200);
  assert.match(login.cookie, /HttpOnly/);
  cookie = login.cookie.split(';')[0];
});

after(async () => {
  await app?.close();
  await client?.close();
  await store?.close();
  await mongo?.stop();
});

const start = (tableId = 'pool-1', minutes = 30) => request('/sessions', { tableId, minutes });

test('customers see the board but only staff can manage games or see history', async () => {
  const { data } = await request('/board', undefined, null);
  assert.equal(data.tables.length, 6);
  assert.equal(data.staff, false);
  assert.equal(data.demo, false);
  assert.equal((await request('/login', { pin: '000000' }, null)).status, 401);
  assert.equal((await request('/history', undefined, null)).status, 401);
  assert.equal((await request('/sessions', { tableId: 'pool-1', minutes: 30 }, null)).status, 401);
  assert.equal((await request('/logout', {})).status, 204);
  assert.equal((await start()).status, 401);
});

test('login expires at eight hours, before asynchronous TTL cleanup', async () => {
  now += 8 * 60 * MINUTE;
  assert.equal((await start()).status, 401);
  assert.equal((await request('/board')).data.staff, false);
});

test('validation rejects invalid types, dates, table IDs and malformed JSON', async () => {
  for (const minutes of [0, 4, 481, 2.5, null, '30', { value: 30 }]) {
    assert.equal((await start('pool-1', minutes)).status, 400);
  }
  assert.equal((await start('unknown')).status, 400);
  assert.equal((await request('/sessions/bad-id/end', {})).status, 400);
  const malformed = await fetch(baseUrl + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{'
  });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error, 'Invalid JSON.');
  assert.equal(await sessions.countDocuments(), 0);
});

test('racing starts produce one 201, one 409 and exactly one active MongoDB document', async () => {
  const results = await Promise.all([start(), start()]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
  assert.equal(await sessions.countDocuments({ tableId: 'pool-1', endedAt: null }), 1);
  assert.equal((await start('pool-2')).status, 201);
});

test('a missed estimate never releases a table and late extensions start from now', async () => {
  const { session } = (await start('snooker-1', 5)).data;
  now += 8 * MINUTE;
  const { tables } = (await request('/board')).data;
  const active = tables.find(row => row.id === 'snooker-1').session;
  assert.equal(active.id, session.id);
  assert.equal(remainingMinutes(active, now), -3);
  assert.equal(nextFinish(tables, now), undefined);
  assert.equal((await start('snooker-1')).status, 409);
  const path = '/sessions/' + session.id + '/extend';
  const expected = { expectedEndAt: session.expectedEndAt };
  assert.equal((await request(path, {})).status, 400);
  const results = await Promise.all([request(path, expected), request(path, expected)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal(results.find(r => r.status === 200).data.session.expectedEndAt, now + 15 * MINUTE);
});

test('a completed game is charged once and an old tab cannot end its replacement', async () => {
  const { session } = (await request('/sessions', { tableId: 'pool-1', minutes: 30, rate: 1 })).data;
  assert.equal(session.rate, 180);
  now += 21 * MINUTE + 1;
  const end = () => request('/sessions/' + session.id + '/end', {});
  const results = await Promise.all([end(), end()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const history = (await request('/history')).data.sessions;
  assert.equal(history.length, 1);
  assert.equal(history[0].minutes, 22);
  assert.equal(history[0].amount, 66);
  const replacement = (await start()).data.session;
  assert.equal((await end()).status, 409);
  assert.equal((await request('/board')).data.tables[0].session.id, replacement.id);
});

test('a public socket receives updates and the next board read sees the committed data', async t => {
  const socket = io(baseUrl, { autoConnect: false, reconnection: false });
  t.after(() => socket.close());
  const connected = once(socket, 'connect', { signal: AbortSignal.timeout(6000) });
  socket.connect();
  await connected;
  const pushed = once(socket, 'board:changed', { signal: AbortSignal.timeout(6000) });
  const { session } = (await start()).data;
  await pushed;
  const board = await request('/board', undefined, null);
  assert.equal(board.data.tables[0].session.id, session.id);
});

test('billing rounds up a started minute and respects exact boundaries', () => {
  assert.deepEqual(bill(0, 0, 180), { minutes: 1, amount: 3 });
  assert.deepEqual(bill(0, 30 * MINUTE, 300), { minutes: 30, amount: 150 });
  assert.equal(bill(0, 30 * MINUTE + 1, 300).amount, 155);
});
