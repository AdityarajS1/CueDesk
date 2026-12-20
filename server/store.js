import { MongoClient, ObjectId } from 'mongodb';
import { bill, MINUTE, TABLES } from '../shared/club.js';
import { DEFAULT_WEEKLY_HOURS, localDateKey } from '../shared/hours.js';

function serialize(doc, includePrivate = false) {
  const { _id, tableId, startedAt, expectedEndAt, endedAt, rate } = doc;
  const session = {
    id: _id.toString(), tableId, rate,
    startedAt: startedAt.getTime(),
    expectedEndAt: expectedEndAt.getTime(),
    endedAt: endedAt?.getTime() ?? null
  };
  if (includePrivate) {
    Object.assign(session, {
      bookingId: doc.bookingId ?? null,
      customerName: doc.customerName ?? null,
      bookingDuration: doc.bookingDuration ?? null,
      estimatedAmount: doc.estimatedAmount ?? null,
      paymentStatus: doc.paymentStatus ?? null,
      source: doc.source ?? 'Walk-in',
      bookingStatus: doc.bookingStatus ?? (endedAt ? 'completed' : 'active'),
      createdAt: doc.createdAt?.getTime() ?? startedAt.getTime()
    });
  }
  if (endedAt) Object.assign(session, bill(startedAt, endedAt, rate));
  return session;
}

function serializeSlot(slot, includePrivate = false) {
  const reservation = {
    id: slot.id,
    tableId: slot.tableId,
    rate: slot.rate,
    startedAt: slot.startedAt.getTime(),
    expectedEndAt: slot.expectedEndAt.getTime(),
    endedAt: null
  };
  if (includePrivate) {
    Object.assign(reservation, {
      bookingId: slot.bookingId,
      customerName: slot.customerName,
      bookingDuration: slot.bookingDuration,
      estimatedAmount: slot.estimatedAmount,
      paymentStatus: slot.paymentStatus,
      source: slot.source,
      bookingStatus: slot.status,
      createdAt: slot.createdAt.getTime()
    });
  }
  return reservation;
}

async function addSlot(tableSlots, tableId, slot) {
  await tableSlots.updateOne({ _id: tableId }, {
    $pull: { slots: { status: 'scheduled', expectedEndAt: { $lte: slot.createdAt } } }
  });
  const result = await tableSlots.findOneAndUpdate({
    _id: tableId,
    slots: {
      $not: {
        $elemMatch: {
          startedAt: { $lt: slot.expectedEndAt },
          expectedEndAt: { $gt: slot.startedAt }
        }
      }
    }
  }, { $push: { slots: slot } }, { returnDocument: 'after' });
  return Boolean(result);
}

export async function openStore(uri) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  const sessions = client.db().collection('sessions');
  const logins = client.db().collection('staffLogins');
  const users = client.db().collection('users');
  const otpChallenges = client.db().collection('otpChallenges');
  const hoursCollection = client.db().collection('clubHours');
  const tableSlots = client.db().collection('tableSlots');

  try {
    await client.connect();
    // MongoDB decides which concurrent insert wins, even across separate clients.
    await sessions.createIndex({ tableId: 1 }, {
      unique: true, partialFilterExpression: { endedAt: null }, name: 'one_active_per_table'
    });
    await sessions.createIndex({ endedAt: -1, _id: -1 });
    await sessions.createIndex({ idempotencyKey: 1 }, {
      unique: true,
      partialFilterExpression: { idempotencyKey: { $type: 'string' } },
      name: 'unique_booking_idempotency'
    });
    await tableSlots.createIndex({ 'slots.idempotencyKey': 1 }, {
      unique: true, sparse: true, name: 'unique_slot_idempotency'
    });
    await logins.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await users.createIndex({ mobile: 1 }, { unique: true, name: 'unique_user_mobile' });
    await otpChallenges.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await Promise.all(TABLES.map(table => tableSlots.updateOne(
      { _id: table.id }, { $setOnInsert: { slots: [] } }, { upsert: true }
    )));
    const active = await sessions.find({ endedAt: null }).toArray();
    for (const doc of active) {
      const id = doc._id.toString();
      const exists = await tableSlots.findOne({ _id: doc.tableId, 'slots.id': id });
      if (!exists) {
        const now = new Date();
        const slot = {
          id, tableId: doc.tableId, rate: doc.rate,
          startedAt: doc.startedAt, expectedEndAt: doc.expectedEndAt,
          status: 'active', bookingId: doc.bookingId ?? `CD-${id.toUpperCase()}`,
          customerName: doc.customerName ?? 'Walk-in',
          customerId: doc.customerId ?? null,
          bookingDuration: doc.bookingDuration ?? Math.round(
            (doc.expectedEndAt - doc.startedAt) / MINUTE
          ),
          estimatedAmount: doc.estimatedAmount ?? Math.round(
            doc.rate * (doc.expectedEndAt - doc.startedAt) / (60 * MINUTE)
          ),
          paymentStatus: doc.paymentStatus ?? 'Pay at club',
          source: doc.source ?? 'Walk-in',
          createdAt: now
        };
        if (!await addSlot(tableSlots, doc.tableId, slot)) {
          throw new Error(`Unable to restore the active table reservation for ${doc.tableId}.`);
        }
      }
    }
  } catch (error) {
    await client.close();
    throw error;
  }

  return {
    close: () => client.close(),
    async active({ includePrivate = false } = {}) {
      return (await sessions.find({ endedAt: null }).toArray())
        .map(doc => serialize(doc, includePrivate));
    },
    async history() {
      const records = await sessions.find({
        $or: [
          { endedAt: { $type: 'date' } },
          { paymentStatus: 'Demo payment successful' },
          { endedAt: null }
        ]
      }).sort({ createdAt: -1, endedAt: -1, _id: -1 }).toArray();
      const sessionIds = new Set(records.map(doc => doc._id.toString()));
      const sessionRows = records.map(doc => {
        const row = serialize(doc, true);
        if (!doc.endedAt) {
          row.minutes = doc.bookingDuration ??
            Math.round((doc.expectedEndAt - doc.startedAt) / MINUTE);
          row.amount = doc.estimatedAmount ?? Math.round(doc.rate * row.minutes / 60);
        }
        return row;
      });
      const reservations = await tableSlots.find({ 'slots.status': 'scheduled' }).toArray();
      const scheduledRows = reservations.flatMap(lock => lock.slots
        .filter(slot => slot.status === 'scheduled' &&
          slot.paymentStatus === 'Demo payment successful' &&
          !sessionIds.has(slot.id))
        .map(slot => ({
          ...serializeSlot(slot, true),
          minutes: slot.bookingDuration,
          amount: slot.estimatedAmount
        })));
      return [...sessionRows, ...scheduledRows]
        .sort((a, b) => (b.endedAt ?? b.createdAt ?? b.startedAt) -
          (a.endedAt ?? a.createdAt ?? a.startedAt));
    },
    async customerBookings(customerId, now) {
      const completedOrActive = await sessions.find({
        customerId, paymentStatus: 'Demo payment successful'
      }).sort({ createdAt: -1 }).toArray();
      const sessionIds = new Set(completedOrActive.map(doc => doc._id.toString()));
      const locks = await tableSlots.find({ 'slots.customerId': customerId }).toArray();
      const sessionBookings = completedOrActive
        .filter(doc => !doc.endedAt || doc.endedAt.getTime() > now - 60 * MINUTE)
        .map(doc => serialize(doc, true));
      const scheduledBookings = locks.flatMap(lock => lock.slots
        .filter(slot => slot.customerId === customerId &&
          !sessionIds.has(slot.id) &&
          slot.paymentStatus === 'Demo payment successful' &&
          (slot.status === 'active' || (slot.status === 'scheduled' && slot.expectedEndAt > new Date(now))))
        .map(slot => serializeSlot(slot, true)));
      return [...sessionBookings, ...scheduledBookings]
        .sort((a, b) => b.createdAt - a.createdAt);
    },
    async reservations(now) {
      const key = localDateKey(now);
      const locks = await tableSlots.find({ 'slots.status': 'scheduled' }).toArray();
      return locks.flatMap(lock => lock.slots
        .filter(slot => slot.status === 'scheduled' &&
          localDateKey(slot.startedAt) === key)
        .map(slot => serializeSlot(slot, true)));
    },
    async activateReservations(now) {
      const due = await tableSlots.find({
        slots: { $elemMatch: { status: 'scheduled', startedAt: { $lte: new Date(now) } } }
      }).toArray();
      let activated = 0;
      for (const lock of due) {
        for (const slot of lock.slots.filter(item =>
          item.status === 'scheduled' && item.startedAt <= new Date(now)
        )) {
          const id = new ObjectId(slot.id);
          const doc = {
            _id: id,
            tableId: slot.tableId,
            rate: slot.rate,
            startedAt: slot.startedAt,
            expectedEndAt: slot.expectedEndAt,
            endedAt: null,
            bookingId: slot.bookingId,
            customerName: slot.customerName,
            customerId: slot.customerId,
            bookingDuration: slot.bookingDuration,
            estimatedAmount: slot.estimatedAmount,
            paymentStatus: slot.paymentStatus,
            source: slot.source,
            bookingStatus: 'active',
            idempotencyKey: slot.idempotencyKey,
            createdAt: slot.createdAt
          };
          try {
            await sessions.insertOne(doc);
          } catch (error) {
            if (error.code !== 11000) throw error;
            const existing = await sessions.findOne({ _id: id, endedAt: null });
            if (!existing) continue;
          }
          const result = await tableSlots.updateOne({
            _id: lock._id,
            slots: { $elemMatch: { id: slot.id, status: 'scheduled' } }
          }, { $set: { 'slots.$.status': 'active' } });
          if (result.modifiedCount) activated++;
        }
      }
      return activated;
    },
    async start(table, minutes, now, details = {}) {
      const id = new ObjectId();
      const startedAt = new Date(now);
      const expectedEndAt = new Date(now + minutes * MINUTE);
      const bookingId = `CD-${id.toString().toUpperCase()}`;
      const slot = {
        id: id.toString(), tableId: table.id, rate: table.rate,
        startedAt, expectedEndAt, status: 'active', bookingId,
        customerName: details.customerName ?? 'Walk-in',
        customerId: details.customerId ?? null,
        bookingDuration: minutes,
        estimatedAmount: Math.round(table.rate * minutes / 60),
        paymentStatus: details.paymentStatus ?? 'Pay at club',
        source: details.source ?? 'Walk-in',
        createdAt: startedAt
      };
      if (details.idempotencyKey) slot.idempotencyKey = details.idempotencyKey;
      if (!await addSlot(tableSlots, table.id, slot)) return null;
      const doc = {
        _id: id,
        tableId: table.id, rate: table.rate, startedAt,
        expectedEndAt, endedAt: null,
        ...details,
        bookingId,
        bookingDuration: minutes,
        estimatedAmount: slot.estimatedAmount,
        bookingStatus: 'active',
        createdAt: startedAt
      };
      try {
        await sessions.insertOne(doc);
        return serialize(doc, true);
      } catch (error) {
        await tableSlots.updateOne({ _id: table.id }, {
          $pull: { slots: { id: id.toString() } }
        });
        if (error.code === 11000) {
          if (details.idempotencyKey) {
            const existing = await sessions.findOne({ idempotencyKey: details.idempotencyKey });
            if (existing && existing.customerId === details.customerId &&
                existing.tableId === table.id && existing.bookingDuration === minutes) {
              return serialize(existing, true);
            }
          }
          return null;
        }
        throw error;
      }
    },
    async reserve(table, startedAt, minutes, now, details = {}) {
      const existing = await this.bookingByKey(details.idempotencyKey, details.customerId);
      if (existing) {
        return existing.tableId === table.id && existing.bookingDuration === minutes &&
          existing.startedAt === startedAt ? existing : null;
      }
      const id = new ObjectId();
      const start = new Date(startedAt);
      const end = new Date(startedAt + minutes * MINUTE);
      const slot = {
        id: id.toString(), tableId: table.id, rate: table.rate,
        startedAt: start, expectedEndAt: end, status: 'scheduled',
        bookingId: `CD-${id.toString().toUpperCase()}`,
        customerName: details.customerName,
        customerId: details.customerId,
        bookingDuration: minutes,
        estimatedAmount: Math.round(table.rate * minutes / 60),
        paymentStatus: 'Demo payment successful',
        source: 'Online',
        idempotencyKey: details.idempotencyKey,
        createdAt: new Date(now)
      };
      try {
        if (!await addSlot(tableSlots, table.id, slot)) {
          const retry = await this.bookingByKey(details.idempotencyKey, details.customerId);
          if (retry && retry.tableId === table.id && retry.bookingDuration === minutes &&
              retry.startedAt === startedAt) return retry;
          return null;
        }
      } catch (error) {
        if (error.code !== 11000) throw error;
        const retry = await this.bookingByKey(details.idempotencyKey, details.customerId);
        if (retry && retry.tableId === table.id && retry.bookingDuration === minutes &&
            retry.startedAt === startedAt) return retry;
        return null;
      }
      return serializeSlot(slot, true);
    },
    async bookingByKey(key, customerId) {
      const doc = await sessions.findOne({ idempotencyKey: key, customerId });
      if (doc) return serialize(doc, true);
      const lock = await tableSlots.findOne({
        slots: { $elemMatch: { idempotencyKey: key, customerId } }
      });
      const slot = lock?.slots.find(item =>
        item.idempotencyKey === key && item.customerId === customerId
      );
      return slot && serializeSlot(slot, true);
    },
    async hours() {
      const [weeklyDoc, overrides] = await Promise.all([
        hoursCollection.findOne({ _id: 'weekly' }),
        hoursCollection.find({ _id: { $ne: 'weekly' } }).toArray()
      ]);
      return {
        weekly: weeklyDoc?.weekly ?? DEFAULT_WEEKLY_HOURS,
        overrides: Object.fromEntries(overrides.map(row => [row._id, row]))
      };
    },
    async setWeeklyHours(weekly) {
      await hoursCollection.updateOne({ _id: 'weekly' }, { $set: { weekly } }, { upsert: true });
    },
    async setDateHours(date, schedule) {
      await hoursCollection.updateOne({ _id: date }, { $set: { ...schedule, date } }, { upsert: true });
    },
    async clearDateHours(date) {
      await hoursCollection.deleteOne({ _id: date });
    },
    async extend(id, expectedEndAt, now) {
      // Compare with the time the staff member actually saw. Two clicks cannot
      // silently add half an hour or update a different session.
      const objectId = new ObjectId(id);
      const current = await sessions.findOne({ _id: objectId, endedAt: null });
      if (!current || current.expectedEndAt.getTime() !== expectedEndAt) return null;
      const nextEndAt = new Date(Math.max(now, expectedEndAt) + 15 * MINUTE);
      const slot = await tableSlots.findOneAndUpdate({
        $and: [
          { _id: current.tableId, slots: { $elemMatch: {
            id, expectedEndAt: new Date(expectedEndAt)
          } } },
          { slots: { $not: { $elemMatch: {
            id: { $ne: id },
            startedAt: { $lt: nextEndAt },
            expectedEndAt: { $gt: current.startedAt }
          } } } }
        ]
      }, { $set: { 'slots.$.expectedEndAt': nextEndAt } }, { returnDocument: 'after' });
      if (!slot) return null;
      const updated = await sessions.findOneAndUpdate(
        { _id: objectId, endedAt: null, expectedEndAt: new Date(expectedEndAt) },
        { $set: { expectedEndAt: nextEndAt } },
        { returnDocument: 'after' }
      );
      return updated && serialize(updated, true);
    },
    async end(id, now) {
      const ended = await sessions.findOneAndUpdate(
        { _id: new ObjectId(id), endedAt: null },
        { $set: { endedAt: new Date(now), bookingStatus: 'completed' } },
        { returnDocument: 'after' }
      );
      if (ended) {
        await tableSlots.updateOne({ _id: ended.tableId }, {
          $pull: { slots: { id: ended._id.toString() } }
        });
      }
      return ended && serialize(ended, true);
    },
    saveLogin: (digest, expiresAt, role, accountId = null) =>
      logins.insertOne({ _id: digest, expiresAt, role, accountId }),
    async getLogin(digest, now) {
      // TTL cleanup is asynchronous, so also check expiration on each request.
      return logins.findOne({ _id: digest, expiresAt: { $gt: new Date(now) } });
    },
    removeLogin: digest => logins.deleteOne({ _id: digest }),
    findUser: mobile => users.findOne({ mobile }),
    async createUser(name, mobile, now) {
      const { insertedId } = await users.insertOne({ name, mobile, createdAt: new Date(now) });
      return { id: insertedId.toString(), name, mobile };
    },
    issueOtp(mobile, purpose, name, codeDigest, expiresAt) {
      return otpChallenges.replaceOne(
        { _id: mobile },
        { _id: mobile, purpose, name, codeDigest, expiresAt, attempts: 0 },
        { upsert: true }
      );
    },
    async consumeOtp(mobile, purpose, codeDigest, now) {
      const challenge = await otpChallenges.findOneAndDelete({
        _id: mobile, purpose, codeDigest, attempts: { $lt: 5 }, expiresAt: { $gt: new Date(now) }
      });
      return challenge;
    },
    async failOtp(mobile, purpose, now) {
      await otpChallenges.updateOne(
        { _id: mobile, purpose, attempts: { $lt: 5 }, expiresAt: { $gt: new Date(now) } },
        { $inc: { attempts: 1 } }
      );
    }
  };
}
