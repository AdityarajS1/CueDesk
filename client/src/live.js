import { io } from 'socket.io-client';

// Snapshots are authoritative. On reconnect the event stream may have a gap.
export function subscribe(refresh, connection) {
  const socket = io();
  let activeRefresh = null;
  let refreshPending = false;

  const runRefresh = async () => {
    if (activeRefresh) {
      refreshPending = true;
      return activeRefresh;
    }
    activeRefresh = (async () => {
      let result = false;
      do {
        refreshPending = false;
        result = await refresh();
      } while (refreshPending);
      return result !== false;
    })();
    try {
      return await activeRefresh;
    } finally {
      activeRefresh = null;
    }
  };

  socket.on('connect', async () => {
    // Surface Live only after the authoritative snapshot succeeds.
    connection('syncing');
    const succeeded = await runRefresh();
    if (socket.connected) connection(succeeded);
  });
  socket.on('board:changed', async () => {
    connection('syncing');
    const succeeded = await runRefresh();
    if (socket.connected) connection(succeeded);
  });
  socket.on('disconnect', () => connection(false));
  socket.on('connect_error', () => connection(false));

  const online = () => {
    if (socket.connected) {
      connection('syncing');
      runRefresh().then(succeeded => {
        if (socket.connected) connection(succeeded);
      });
    } else {
      socket.connect();
    }
  };
  window.addEventListener('online', online);

  const fallback = setInterval(async () => {
    connection('syncing');
    const succeeded = await runRefresh();
    if (socket.connected) connection(succeeded);
  }, 30000);

  return () => {
    window.removeEventListener('online', online);
    clearInterval(fallback);
    socket.removeAllListeners();
    socket.close();
  };
}