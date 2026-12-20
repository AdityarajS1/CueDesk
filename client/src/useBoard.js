import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { subscribe } from './live';

export function useBoard(historyOpen) {
  const [board, setBoard] = useState(null);
  const [history, setHistory] = useState(null);
  const [customerBookings, setCustomerBookings] = useState(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  const offset = useRef(0);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const data = await api('/board');
      if (request !== latest.current) return;
      offset.current = data.serverTime - Date.now();
      setNow(data.serverTime);
      setBoard(data);
      setError('');
      if (historyOpen && data.staff) {
        const result = await api('/history');
        if (request === latest.current) {
          setHistory(result.sessions);
          setCustomerBookings(null);
        }
      } else if (data.account?.type === 'customer') {
        const result = await api('/bookings/mine');
        if (request === latest.current) {
          setHistory(null);
          setCustomerBookings(result.bookings);
        }
      } else {
        setHistory(null);
        setCustomerBookings(null);
      }
    } catch (err) {
      if (request !== latest.current) return;
      if (err.status === 401) {
        setBoard(previous => previous && { ...previous, staff: false });
        setHistory(null);
      }
      setError(err.message);
    }
  }, [historyOpen]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now() + offset.current), 1000);
    const unsubscribe = subscribe(refresh, setConnected);
    const offline = () => setConnected(false);
    window.addEventListener('offline', offline);
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    refresh();
    return () => {
      latest.current++;
      clearInterval(tick);
      unsubscribe();
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  return { board, history, customerBookings, now, connected: connected && !error, error, refresh };
}
