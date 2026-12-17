import { DEMO_PIN } from '../shared/examples.js';
import { launch } from './launch.js';
import { temporaryMongo } from './temporary.js';

console.log('Starting temporary MongoDB. The first launch downloads the MongoDB binary.');
const mongo = await temporaryMongo({ sampleData: true });
try {
  await launch({ uri: mongo.uri, pin: DEMO_PIN, demo: true, onClose: mongo.stop });
  console.log('Demo staff PIN: ' + DEMO_PIN + '. Sample data resets on restart.');
} catch (error) {
  await mongo.stop();
  throw error;
}
