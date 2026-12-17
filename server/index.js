import dotenv from 'dotenv';
import { launch } from './launch.js';

dotenv.config({ quiet: true });
try {
  await launch({
    uri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/cuedesk',
    pin: process.env.STAFF_PIN
  });
} catch (error) {
  if (error.message.startsWith('STAFF_PIN')) console.error(error.message);
  else console.error('Unable to start CueDesk. Check MongoDB, MONGODB_URI and PORT.', error.code || error.name);
  process.exitCode = 1;
}
