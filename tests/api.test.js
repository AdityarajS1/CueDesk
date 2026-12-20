import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, test } from 'node:test';
import { MongoClient } from 'mongodb';
import { io } from 'socket.io-client';
import { bill, MINUTE, nextFinish, remainingMinutes } from '../shared/club.js';
import { localDateKey } from '../shared/hours.js';
import { createApp } from '../server/app.js';
import { openStore } from '../server/store.js';
import { temporaryMongo } from '../server/temporary.js';

let mongo, store, app, client, sessions, users, otpChallenges, hoursCollection, tableSlots, baseUrl, now, cookie;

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
  users = client.db().collection('users');
  otpChallenges = client.db().collection('otpChallenges');
  hoursCollection = client.db().collection('clubHours');
  tableSlots = client.db().collection('tableSlots');
  app = createApp({ store, clock: () => now });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  baseUrl = 'http://127.0.0.1:' + app.server.address().port;
});

beforeEach(async () => {
  now = Date.parse(localDateKey(Date.now()) + 'T06:00:00Z');
  await sessions.deleteMany({});
  await users.deleteMany({});
  await otpChallenges.deleteMany({});
  await hoursCollection.deleteMany({});
  await tableSlots.updateMany({}, { $set: { slots: [] } });
  const login = await request('/login', { username: 'admin', password: 'admin' }, null);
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
const book = (tableId, minutes, idempotencyKey, auth, startTime = '12:00') =>
  request('/bookings', {
    tableId, minutes, idempotencyKey, date: localDateKey(now), startTime
  }, auth);

async function customerLogin(name, mobile) {
  const signup = await request('/auth/register/request', { name, mobile }, null);
  assert.equal(signup.status, 200);
  const verified = await request('/auth/register/verify', {
    name, mobile, otp: signup.data.demoOtp
  }, null);
  assert.equal(verified.status, 201);
  const login = await request('/auth/customer/request', { mobile }, null);
  assert.equal(login.status, 200);
  const authenticated = await request('/auth/customer/verify', {
    mobile, otp: login.data.demoOtp
  }, null);
  assert.equal(authenticated.status, 200);
  return authenticated.cookie.split(';')[0];
}

async function openToday(open = '10:00', close = '23:00') {
  return request('/hours/date', {
    date: localDateKey(now), working: true, open, close
  });
}

test('customers see the board but only staff can manage games or see history', async () => {
  const { data } = await request('/board', undefined, null);
  assert.equal(data.tables.length, 6);
  assert.equal(data.staff, false);
  assert.equal(data.account, null);
  assert.equal(data.demo, false);
  assert.equal((await request('/login', { username: 'admin', password: 'wrong' }, null)).status, 401);
  assert.equal((await request('/history', undefined, null)).status, 401);
  assert.equal((await request('/sessions', { tableId: 'pool-1', minutes: 30 }, null)).status, 401);
  assert.equal((await request('/logout', {})).status, 204);
  assert.equal((await start()).status, 401);
});

test('customers register with a verified mobile and sign in using a one-time code', async () => {
  const mobile = '+919876543210';
  const signup = await request('/auth/register/request', { name: 'Test Player', mobile }, null);
  assert.equal(signup.status, 200);
  assert.match(signup.data.demoOtp, /^\d{6}$/);
  const verified = await request('/auth/register/verify', { mobile, otp: signup.data.demoOtp }, null);
  assert.equal(verified.status, 201);
  assert.deepEqual(verified.data.user, { id: verified.data.user.id, name: 'Test Player', mobile });
  assert.equal((await request('/auth/register/verify', { mobile, otp: signup.data.demoOtp }, null)).status, 401);
  assert.equal((await request('/auth/register/request', { name: 'Duplicate', mobile }, null)).status, 409);

  const loginCode = await request('/auth/customer/request', { mobile }, null);
  assert.equal(loginCode.status, 200);
  const login = await request('/auth/customer/verify', { mobile, otp: loginCode.data.demoOtp }, null);
  assert.equal(login.status, 200);
  assert.match(login.cookie, /HttpOnly/);
  const customerCookie = login.cookie.split(';')[0];
  const board = await request('/board', undefined, customerCookie);
  assert.equal(board.data.staff, false);
  assert.deepEqual(board.data.account, { type: 'customer', name: 'Test Player', mobile });
  assert.equal((await request('/sessions', { tableId: 'pool-1', minutes: 30 }, customerCookie)).status, 401);
});

test('registration and OTP verification reject invalid input', async () => {
  assert.equal((await request('/auth/register/request', { name: '', mobile: '123' }, null)).status, 400);
  const signup = await request('/auth/register/request', { name: 'Test Player', mobile: '9876543210' }, null);
  assert.equal(signup.status, 200);
  assert.equal((await request('/auth/register/verify', {
    mobile: '9876543210', otp: '000000'
  }, null)).status, 401);
  assert.equal((await request('/auth/customer/request', { mobile: '9876543210' }, null)).status, 404);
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

test('staff-managed sessions appear in history and update to their final bill', async () => {
  const created = await start('pool-1', 30);
  assert.equal(created.status, 201);
  let history = await request('/history');
  assert.equal(history.data.sessions.length, 1);
  assert.equal(history.data.sessions[0].customerName, 'Walk-in');
  assert.equal(history.data.sessions[0].bookingStatus, 'active');
  assert.equal(history.data.sessions[0].amount, 90);

  now += 21 * MINUTE + 1;
  const ended = await request('/sessions/' + created.data.session.id + '/end', {});
  assert.equal(ended.status, 200);
  history = await request('/history');
  assert.equal(history.data.sessions.length, 1);
  assert.equal(history.data.sessions[0].bookingStatus, 'completed');
  assert.equal(history.data.sessions[0].minutes, 22);
  assert.equal(history.data.sessions[0].amount, 66);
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

test('a reconnecting client can recover a missed change from a board snapshot', async t => {
  const socket = io(baseUrl, { reconnection: false });
  t.after(() => socket.close());
  await once(socket, 'connect', { signal: AbortSignal.timeout(6000) });

  socket.disconnect();
  const { session } = (await start()).data;
  const missedSnapshot = await request('/board', undefined, null);
  assert.equal(missedSnapshot.data.tables[0].session.id, session.id);

  socket.connect();
  await once(socket, 'connect', { signal: AbortSignal.timeout(6000) });
  const recovered = await request('/board', undefined, null);
  assert.equal(recovered.data.tables[0].session.id, session.id);
});

test('customer bookings race atomically with another customer and staff walk-ins', async () => {
  await openToday();
  const first = await customerLogin('Customer One', '9876543210');
  const second = await customerLogin('Customer Two', '9876543211');
  const results = await Promise.all([
    book('pool-1', 30, 'customer-one-key-01', first),
    book('pool-1', 30, 'customer-two-key-02', second)
  ]);
  assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
  assert.match(results.find(result => result.status === 409).data.error, /just been booked/);
  assert.equal((await tableSlots.findOne({ _id: 'pool-1' })).slots.length, 1);
  const publicBoard = await request('/board', undefined, null);
  assert.equal(publicBoard.data.tables[0].reservations[0].customerName, undefined);
  assert.equal(publicBoard.data.tables[0].reservations[0].bookingId, undefined);
  const staffBoard = await request('/board');
  const winner = results.find(result => result.status === 201).data.session.customerName;
  assert.equal(staffBoard.data.tables[0].reservations[0].customerName, winner);

  await sessions.deleteMany({});
  await tableSlots.updateMany({}, { $set: { slots: [] } });
  const race = await Promise.all([
    start('pool-1', 30),
    book('pool-1', 30, 'customer-race-key-03', second, '11:45')
  ]);
  assert.deepEqual(race.map(result => result.status).sort(), [201, 409]);
  assert.equal(await sessions.countDocuments({ tableId: 'pool-1', endedAt: null }), 1);
});

test('customers see all their receipts and completed receipts expire after one hour', async () => {
  await openToday();
  const customer = await customerLogin('Receipt Player', '9876543214');
  const otherCustomer = await customerLogin('Other Player', '9876543215');
  const first = await book('pool-2', 30, 'receipt-booking-key-0001', customer);
  const second = await book('pool-3', 60, 'receipt-booking-key-0002', customer, '14:00');
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);

  const ownReceipts = await request('/bookings/mine', undefined, customer);
  assert.equal(ownReceipts.status, 200);
  assert.equal(ownReceipts.data.bookings.length, 2);
  assert.deepEqual(new Set(ownReceipts.data.bookings.map(row => row.bookingId)), new Set([
    first.data.session.bookingId, second.data.session.bookingId
  ]));
  assert.ok(ownReceipts.data.bookings.every(row =>
    row.customerName === 'Receipt Player' && row.paymentStatus === 'Demo payment successful'
  ));
  assert.equal((await request('/bookings/mine', undefined, otherCustomer)).data.bookings.length, 0);
  assert.equal((await request('/bookings/mine', undefined, null)).status, 401);

  await store.activateReservations(first.data.session.startedAt);
  now = first.data.session.startedAt + 30 * MINUTE;
  const ended = await request('/sessions/' + first.data.session.id + '/end', {});
  assert.equal(ended.status, 200);
  const endedAt = ended.data.session.endedAt;
  now = endedAt + 59 * MINUTE;
  assert.equal((await request('/bookings/mine', undefined, customer)).data.bookings.length, 2);
  now = endedAt + 60 * MINUTE;
  assert.deepEqual(
    (await request('/bookings/mine', undefined, customer)).data.bookings.map(row => row.bookingId),
    [second.data.session.bookingId]
  );
  const staffHistory = await request('/history');
  assert.equal(staffHistory.status, 200);
  assert.equal(staffHistory.data.sessions[0].bookingId, first.data.session.bookingId);
});

test('staff walk-ins cannot overlap a customer reservation but may end at its start', async () => {
  await openToday();
  const customer = await customerLogin('Reserved Player', '9876543216');
  const booking = await book('pool-1', 60, 'staff-conflict-key-0001', customer);
  assert.equal(booking.status, 201);

  const overlappingWalkIn = await start('pool-1', 60);
  assert.equal(overlappingWalkIn.status, 409);
  assert.match(overlappingWalkIn.data.error, /occupied or reserved/);
  const nonOverlappingWalkIn = await start('pool-1', 30);
  assert.equal(nonOverlappingWalkIn.status, 201);
});

test('duplicate demo payment requests are idempotent and do not duplicate bookings', async () => {
  await openToday();
  const customer = await customerLogin('Retry Player', '9876543212');
  const results = await Promise.all([
    book('snooker-1', 60, 'retry-payment-key-0001', customer),
    book('snooker-1', 60, 'retry-payment-key-0001', customer)
  ]);
  assert.equal(results[0].data.session.id, results[1].data.session.id);
  assert.equal((await tableSlots.findOne({ _id: 'snooker-1' })).slots.length, 1);
  const retry = await book('snooker-1', 60, 'retry-payment-key-0001', customer);
  assert.equal(retry.status, 200);
  assert.equal(retry.data.session.id, results[0].data.session.id);
  assert.equal(retry.data.session.paymentStatus, 'Demo payment successful');
  const nextSlot = await book('snooker-1', 30, 'retry-payment-key-0002', customer, '13:00');
  assert.equal(nextSlot.status, 201);
  assert.equal((await tableSlots.findOne({ _id: 'snooker-1' })).slots.length, 2);
});

test('customer bookings are rejected during holidays, outside hours and beyond closing', async () => {
  const customer = await customerLogin('Hours Player', '9876543213');
  const tomorrow = new Date(Date.parse(localDateKey(now) + 'T00:00:00Z') + 86_400_000)
    .toISOString().slice(0, 10);
  const futureDate = await request('/bookings', {
    tableId: 'pool-1', minutes: 30, idempotencyKey: 'future-date-key-00001',
    date: tomorrow, startTime: '12:00'
  }, customer);
  assert.equal(futureDate.status, 400);
  let result = await request('/hours/date', {
    date: localDateKey(now), working: false
  });
  assert.equal(result.status, 200);
  let booking = await book('pool-1', 30, 'holiday-booking-key-001', customer);
  assert.equal(booking.status, 409);
  assert.equal((await start('pool-1', 30)).status, 409);

  await request('/hours/date', {
    date: localDateKey(now), working: true, open: '13:00', close: '15:00'
  });
  booking = await book('pool-1', 30, 'before-opening-key-0002', customer);
  assert.equal(booking.status, 409);

  await request('/hours/date', {
    date: localDateKey(now), working: true, open: '10:00', close: '12:15'
  });
  booking = await book('pool-1', 60, 'after-closing-key-00003', customer);
  assert.equal(booking.status, 409);
  assert.equal(await sessions.countDocuments({ endedAt: null }), 0);
});

test('demo payments appear in staff history and update to the final bill without duplication', async () => {
  await openToday();
  const customer = await customerLogin('Billing Player', '9876543214');
  const booking = await book('pool-1', 60, 'billing-booking-key-0001', customer);
  assert.equal(booking.status, 201);
  assert.equal(booking.data.session.estimatedAmount, 180);
  assert.equal(await sessions.countDocuments({ tableId: 'pool-1', endedAt: null }), 0);
  const publicBoard = await request('/board', undefined, null);
  assert.equal(publicBoard.data.tables[0].session, null);
  assert.equal(publicBoard.data.tables[0].reservations[0].customerName, undefined);
  const staffBoard = await request('/board');
  assert.equal(staffBoard.data.tables[0].reservations[0].customerName, 'Billing Player');
  let history = await request('/history');
  assert.equal(history.data.sessions.length, 1);
  assert.equal(history.data.sessions[0].customerName, 'Billing Player');
  assert.equal(history.data.sessions[0].bookingStatus, 'scheduled');
  assert.equal(history.data.sessions[0].amount, 180);
  now = booking.data.session.startedAt;
  const startedBoard = await request('/board');
  assert.equal(startedBoard.data.tables[0].session.bookingId, booking.data.session.bookingId);
  history = await request('/history');
  assert.equal(history.data.sessions.length, 1);
  assert.equal(history.data.sessions[0].bookingStatus, 'active');
  assert.equal(history.data.sessions[0].amount, 180);
  now += 20 * MINUTE + 1;
  const ended = await request(`/sessions/${booking.data.session.id}/end`, {});
  assert.equal(ended.status, 200);
  assert.equal(ended.data.session.amount, 63);
  assert.equal(ended.data.session.estimatedAmount, 180);
  history = await request('/history');
  assert.equal(history.data.sessions.length, 1);
  assert.equal(history.data.sessions[0].amount, 63);
  assert.equal(history.data.sessions[0].bookingStatus, 'completed');
});

test('staff history includes every completed session and financial data stays protected', async () => {
  const records = Array.from({ length: 105 }, (_, index) => ({
    tableId: 'pool-1', rate: 180,
    startedAt: new Date(now - (index + 10) * MINUTE),
    expectedEndAt: new Date(now - (index + 9) * MINUTE),
    endedAt: new Date(now - (index + 9) * MINUTE)
  }));
  await sessions.insertMany(records);
  const staffHistory = await request('/history');
  const customerHistory = await request('/history', undefined, null);
  assert.equal(staffHistory.data.sessions.length, 105);
  assert.equal(customerHistory.status, 401);
});

test('weekly hours and schedules persist in MongoDB across store instances', async () => {
  await openToday('09:00', '22:00');
  const weekly = Array.from({ length: 7 }, (_, day) => ({
    day, working: day !== 0, open: '09:00', close: '22:00'
  }));
  assert.equal((await request('/hours/weekly', { weekly })).status, 200);
  const schedule = await request('/hours');
  assert.equal(schedule.data.hours.overrides[localDateKey(now)].open, '09:00');
  const created = await store.start({ id: 'pool-1', rate: 180 }, 30, now);
  const restartedStore = await openStore(mongo.uri);
  try {
    const persisted = await restartedStore.hours();
    assert.equal(persisted.overrides[localDateKey(now)].close, '22:00');
    assert.equal(persisted.weekly[0].working, false);
    assert.equal((await restartedStore.active())[0].id, created.id);
  } finally {
    await restartedStore.close();
  }
});

test('billing rounds up a started minute and respects exact boundaries', () => {
  assert.deepEqual(bill(0, 0, 180), { minutes: 1, amount: 3 });
  assert.deepEqual(bill(0, 30 * MINUTE, 300), { minutes: 30, amount: 150 });
  assert.equal(bill(0, 30 * MINUTE + 1, 300).amount, 155);
});
