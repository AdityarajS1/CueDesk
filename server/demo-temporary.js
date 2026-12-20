import { launch } from './launch.js';
import { temporaryMongo } from './temporary.js';

console.log('Starting temporary MongoDB. This demo database resets on restart.');
const mongo = await temporaryMongo({ sampleData: true });
try {
  await launch({ uri: mongo.uri, demo: true, onClose: mongo.stop });
  console.log('Staff login: admin / admin. Do not use this mode for persistent data.');
} catch (error) {
  await mongo.stop();
  throw error;
}
