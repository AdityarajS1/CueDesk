import dotenv from 'dotenv';
import { launch } from './launch.js';

export async function startServer({ demo = false } = {}) {
  dotenv.config({ quiet: true });
  try {
    await launch({
      uri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/cuedesk',
      demo
    });
    if (demo) console.log('Staff login: admin / admin. MongoDB data persists across restarts.');
  } catch (error) {
    console.error('Unable to start CueDesk. Check MongoDB, MONGODB_URI and PORT.', error.code || error.name);
    process.exitCode = 1;
  }
}
