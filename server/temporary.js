import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { MongoClient } from 'mongodb';
import { exampleSessions } from '../shared/examples.js';

export async function temporaryMongo({ sampleData = false } = {}) {
  const mongo = await MongoMemoryServer.create({
    binary: { version: process.env.MONGOMS_VERSION || '7.0.24' },
    instance: {
      storageEngine: 'wiredTiger',
      args: process.platform === 'win32' ? [] : ['--nounixsocket']
    }
  });
  const uri = mongo.getUri('cuedesk');
  if (sampleData) {
    const client = new MongoClient(uri);
    try {
      const documents = exampleSessions(Date.now()).map(row => ({
        ...row,
        startedAt: new Date(row.startedAt),
        expectedEndAt: new Date(row.expectedEndAt),
        endedAt: row.endedAt ? new Date(row.endedAt) : null
      }));
      await client.db().collection('sessions').insertMany(documents);
    } catch (error) {
      await mongo.stop();
      throw error;
    } finally {
      await client.close();
    }
  }
  return { uri, stop: () => mongo.stop() };
}
