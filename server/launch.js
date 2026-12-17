import { once } from 'node:events';
import { createApp } from './app.js';
import { openStore } from './store.js';

export async function launch({ uri, pin, demo = false, onClose }) {
  const port = Number(process.env.PORT ?? 3000);
  const store = await openStore(uri);
  let app;
  try {
    app = createApp({ store, pin, demo, secureCookies: process.env.SECURE_COOKIES === 'true' });
    app.server.listen(port, demo ? '127.0.0.1' : '0.0.0.0');
    await once(app.server, 'listening');
  } catch (error) {
    await store.close();
    throw error;
  }
  console.log('CueDesk listening at http://127.0.0.1:' + port);
  let stopping = false;
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    await app.close();
    await store.close();
    await onClose?.();
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
