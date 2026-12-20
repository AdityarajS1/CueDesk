import { io } from 'socket.io-client';

// Snapshots are authoritative. On reconnect the event stream may have a gap.
export function subscribe(refresh, connection) {
  const socket = io();
  let isRefreshing = false;

  socket.on('connect', async () => {
    // Only surface "connected" after a successful refresh has completed
    // so the UI shows Live only when data is fresh, not just when the transport reconnects.
    if (!isRefreshing) connection(true);
    await refresh();
  });
  socket.on('board:changed', async () => {
    // Coalesce: if a refresh is already in flight, skip this trigger;
    // the existing in-flight request will complete and set the flag.
    if (isRefreshing) return;
    isRefreshing = true;
    try {
      await refresh();
    } finally {
      isRefreshing = false;
    }
  });
  socket.on('disconnect', () => connection(false));
  socket.on('connect_error', () => connection(false));

  const online = () => {
    if (socket.connected) connection(true);
    else socket.connect();
  };
  window.addEventListener('online', online);

  // Guard against rapid reconnects firing parallel refreshes.
  // When a refresh is in progress, new triggers are deferred until it finishes.
  const fallback = setInterval(async () => {
    if (!isRefreshing) {
      isRefreshing = true;
      try {
        await refresh();
      } finally {
        isRefreshing = false;
      }
    }
  }, 30000);

  return () => {
    window.removeEventListener('online', online);
    clearInterval(fallback);
    socket.removeAllListeners();
    socket.close();
  };
}