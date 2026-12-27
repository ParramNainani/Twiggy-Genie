'use client';

import { useEffect, useRef, useState } from 'react';
import { api, rupees, type Order, type User } from './api';
import { Plate } from './art';
import { ProfileFields, readProfile } from './profile-fields';

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}>
      <header><h2>{title}</h2><button className="link" onClick={() => ref.current?.close()}>Close</button></header>
      {children}
    </dialog>
  );
}

export function ProfileDialog({ user, onUser, onClose }: { user: User; onUser: (u: User) => void; onClose: () => void }) {
  const [error, setError] = useState('');
  return (
    <Dialog title="Your profile" onClose={onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        try {
          onUser((await api('/api/profile', 'PUT', readProfile(e.currentTarget))).user);
          onClose();
        } catch (err) { setError((err as Error).message); }
      }}>
        <ProfileFields user={user} />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary">Save profile</button>
      </form>
    </Dialog>
  );
}

export function Copyable({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="copyable">
      <pre>{text}</pre>
      <button onClick={() => navigator.clipboard.writeText(text).then(() => setDone(true))}>{done ? 'Copied' : label}</button>
    </div>
  );
}

export function ConnectDialog({ onClose }: { onClose: () => void }) {
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const url = `${location.origin}/mcp`;
  const code = `claude mcp add --transport http twiggy ${url} --header "Authorization: Bearer ${token}"`;
  const cursor = JSON.stringify({ mcpServers: { twiggy: { url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
  const desktop = JSON.stringify(
    { mcpServers: { twiggy: { command: 'npx', args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${TWIGGY_AUTH}'], env: { TWIGGY_AUTH: `Bearer ${token}` } } } }, null, 2,
  );
  return (
    <Dialog title="Order from another assistant" onClose={onClose}>
      <p>Twiggy works in any assistant that supports MCP. Your diet, allergies and the yes-before-ordering rule apply there too.</p>
      {!token ? (
        <button className="primary" onClick={() => api('/api/mcp-token', 'POST').then((r) => setToken(r.token), (e) => setError(e.message))}>Create access token</button>
      ) : (
        <>
          <p className="hint">Shown once and valid for 90 days. Anyone who has it can order as you.</p>
          <h3>Claude Code</h3><p className="hint">Run this in a terminal.</p><Copyable text={code} label="Copy command" />
          <h3>Cursor</h3><p className="hint">Put this in .cursor/mcp.json in your home folder.</p><Copyable text={cursor} label="Copy for Cursor" />
          <h3>Claude Desktop</h3><p className="hint">Settings, Developer, Edit Config. Needs Node.js. Restart the app afterwards.</p><Copyable text={desktop} label="Copy for Claude Desktop" />
          <p>Then ask: “Order me a paneer dish under ₹300 from Twiggy.”</p>
        </>
      )}
      <button className="link" onClick={() => api('/api/mcp-token', 'DELETE').then(() => { setToken(''); setNote('Every assistant is disconnected. Old tokens no longer work.'); }, (e) => setError(e.message))}>Disconnect all assistants</button>
      {note && <p className="hint" role="status">{note}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </Dialog>
  );
}

const STATUS: Record<string, string> = {
  PLACED: 'Placed', ACCEPTED: 'Accepted', PREPARING: 'Preparing', OUT_FOR_DELIVERY: 'On the way', DELIVERED: 'Delivered', CANCELLED: 'Cancelled',
};
export function OrdersDialog({ onAgain, onClose }: { onAgain: (text: string) => void; onClose: () => void }) {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/api/orders').then((r) => setOrders(r.orders), (e) => setError(e.message)); }, []);
  return (
    <Dialog title="Your orders" onClose={onClose}>
      {!orders && !error && <p className="hint">Loading…</p>}
      {orders?.length === 0 && <p className="hint">No orders yet. Orders placed from Claude or Cursor show up here too.</p>}
      <ul className="orders">
        {orders?.map((o) => {
          const items = o.items.map((i) => `${i.quantity} × ${i.name}`).join(', ');
          return (
            <li key={o.order_id}>
              <Plate name={o.items[0].name} />
              <div><strong>{o.restaurant.name}</strong><span>{items}</span>
                <small>{new Date(o.placed_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}, {STATUS[o.status]}</small></div>
              <div><span className="amount">{rupees(o.total)}</span>
                <button onClick={() => { onAgain(`Order ${items} from ${o.restaurant.name} again`); onClose(); }}>Order again</button></div>
            </li>
          );
        })}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
    </Dialog>
  );
}
