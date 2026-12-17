import { io } from 'socket.io-client';

// Snapshots are authoritative. On reconnect the event stream may have a gap.
export function subscribe(refresh, connection) {
  const socket = io();
  socket.on('connect', () => {
    connection(true);
    refresh();
  });
  socket.on('board:changed', refresh);
  socket.on('disconnect', () => connection(false));
  socket.on('connect_error', () => connection(false));
  const online = () => {
    if (socket.connected) connection(true);
    else socket.connect();
  };
  window.addEventListener('online', online);
  const fallback = setInterval(refresh, 30000);
  return () => {
    window.removeEventListener('online', online);
    clearInterval(fallback);
    socket.removeAllListeners();
    socket.close();
  };
}
