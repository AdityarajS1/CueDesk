import { useEffect, useState } from 'react';
import {
  CircleCheck, History as HistoryIcon, LayoutGrid, LogOut, RefreshCw, UserRound, WifiOff
} from 'lucide-react';
import Board from './Board';
import History from './History';
import { Login, Modal, Receipt, TableDetails } from './Dialogs';
import { api } from './api';
import { useBoard } from './useBoard';

function Header({ staff, history, navigate, account, busy }) {
  return (
    <header className="topbar">
      <div className="wrap topbar-content">
        <button className="brand" onClick={() => navigate(false)} aria-label="CueDesk board">
          <span className="brand-ball" aria-hidden="true"><span>8</span></span>
          CueDesk
        </button>
        <nav aria-label="Main navigation">
          <button aria-current={!history ? 'page' : undefined} onClick={() => navigate(false)}>
            <LayoutGrid size={18} />Table board
          </button>
          <button aria-current={history ? 'page' : undefined} onClick={() => navigate(true)}>
            <HistoryIcon size={19} />Session history
          </button>
        </nav>
        <button className={staff ? 'account secondary' : 'account primary'} disabled={busy} onClick={account}>
          {staff ? <LogOut size={17} /> : <UserRound size={17} />}
          {staff ? 'Sign out' : 'Staff login'}
        </button>
      </div>
    </header>
  );
}

export default function App() {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [message, setMessage] = useState('');
  const { board, history, now, connected, error, refresh } = useBoard(historyOpen);
  const staff = Boolean(board?.staff);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 3200);
    return () => clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    if (board && !board.staff && historyOpen) {
      setHistoryOpen(false);
      setMessage('Please sign in again to see history.');
    }
  }, [board, historyOpen]);

  function show(next) {
    setActionError('');
    setModal(next);
  }

  function navigate(historyPage) {
    if (historyPage && !staff) return show({ kind: 'login', history: true });
    setHistoryOpen(historyPage);
  }

  async function action(path, body, success) {
    if (busy) return;
    setBusy(true);
    setActionError('');
    try {
      const response = await api(path, body);
      if (path === '/logout') setHistoryOpen(false);
      await refresh();
      if (path.endsWith('/end')) {
        show({ kind: 'receipt', session: response.session, table: modal.table });
      } else {
        if (path === '/login' && modal.history) setHistoryOpen(true);
        show(null);
        setMessage(success);
      }
    } catch (err) {
      if (err.status === 401 && path !== '/login') show({ kind: 'login' });
      setActionError(err.message);
      if (path !== '/login') await refresh();
    } finally {
      setBusy(false);
    }
  }

  const close = () => show(null);
  const current = board?.tables.find(row => row.id === modal?.table?.id);
  const changed = modal?.kind === 'table' &&
    (current?.session?.id !== modal.table.session?.id ||
     current?.session?.expectedEndAt !== modal.table.session?.expectedEndAt);

  return (
    <>
      <Header {...{ staff, navigate, busy }} history={historyOpen && staff}
        account={() => staff ? action('/logout', {}, 'Signed out') : show({ kind: 'login' })} />
      <main className="wrap">
        {(error || (board && !connected) || (!modal && actionError)) && (
          <div className="warning" role="alert">
            <WifiOff size={18} />
            <span>{error || actionError || 'Live updates paused. Showing the last known status.'}</span>
            <button onClick={refresh}><RefreshCw size={16} />Retry</button>
          </div>
        )}
        {!board && !error && <div className="loading" role="status">Loading tables…</div>}
        {board && (historyOpen && staff
          ? <History sessions={history} />
          : <Board {...{ board, now, connected }} open={table => show({ kind: 'table', table })} />
        )}
      </main>
      {modal && <Modal {...{ close, busy }}>
        {modal.kind === 'login' && <Login {...{ action, busy }} demo={board?.demo}
          history={modal.history} error={actionError} />}
        {modal.kind === 'receipt' && <Receipt {...modal} close={close} />}
        {modal.kind === 'table' && (
          changed && !busy ? (
            <>
              <h2 id="dialog-title">Table updated</h2>
              <p role="alert">{actionError || 'Another staff member updated this table.'}</p>
              <button className="primary wide" onClick={() => show({ kind: 'table', table: current })}>
                View current status
              </button>
            </>
          ) : (
            <TableDetails table={modal.table} {...{ now, staff, action, busy, close }} error={actionError} />
          )
        )}
      </Modal>}
      {message && <div role="status" className="toast"><CircleCheck size={18} />{message}</div>}
    </>
  );
}
