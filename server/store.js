import { MongoClient, ObjectId } from 'mongodb';
import { bill, MINUTE } from '../shared/club.js';

function serialize(doc) {
  const { _id, tableId, startedAt, expectedEndAt, endedAt, rate } = doc;
  const session = {
    id: _id.toString(), tableId, rate,
    startedAt: startedAt.getTime(),
    expectedEndAt: expectedEndAt.getTime(),
    endedAt: endedAt?.getTime() ?? null
  };
  if (endedAt) Object.assign(session, bill(startedAt, endedAt, rate));
  return session;
}

export async function openStore(uri) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  const sessions = client.db().collection('sessions');
  const logins = client.db().collection('staffLogins');

  try {
    await client.connect();
    // MongoDB decides which concurrent insert wins, even across separate clients.
    await sessions.createIndex({ tableId: 1 }, {
      unique: true, partialFilterExpression: { endedAt: null }, name: 'one_active_per_table'
    });
    await sessions.createIndex({ endedAt: -1, _id: -1 });
    await logins.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  } catch (error) {
    await client.close();
    throw error;
  }

  return {
    close: () => client.close(),
    async active() {
      return (await sessions.find({ endedAt: null }).toArray()).map(serialize);
    },
    async history() {
      const completed = await sessions.find({ endedAt: { $type: 'date' } })
        .sort({ endedAt: -1, _id: -1 }).limit(100).toArray();
      return completed.map(serialize);
    },
    async start(table, minutes, now) {
      const doc = {
        tableId: table.id, rate: table.rate, startedAt: new Date(now),
        expectedEndAt: new Date(now + minutes * MINUTE), endedAt: null
      };
      try {
        const { insertedId } = await sessions.insertOne(doc);
        return serialize({ ...doc, _id: insertedId });
      } catch (error) {
        if (error.code === 11000) return null;
        throw error;
      }
    },
    async extend(id, expectedEndAt, now) {
      // Compare with the time the staff member actually saw. Two clicks cannot
      // silently add half an hour or update a different session.
      const updated = await sessions.findOneAndUpdate(
        { _id: new ObjectId(id), endedAt: null, expectedEndAt: new Date(expectedEndAt) },
        { $set: { expectedEndAt: new Date(Math.max(now, expectedEndAt) + 15 * MINUTE) } },
        { returnDocument: 'after' }
      );
      return updated && serialize(updated);
    },
    async end(id, now) {
      const ended = await sessions.findOneAndUpdate(
        { _id: new ObjectId(id), endedAt: null },
        { $set: { endedAt: new Date(now) } },
        { returnDocument: 'after' }
      );
      return ended && serialize(ended);
    },
    saveLogin: (digest, expiresAt) => logins.insertOne({ _id: digest, expiresAt }),
    async hasLogin(digest, now) {
      // TTL cleanup is asynchronous, so also check expiration on each request.
      return Boolean(await logins.findOne({ _id: digest, expiresAt: { $gt: new Date(now) } }));
    },
    removeLogin: digest => logins.deleteOne({ _id: digest })
  };
}
