'use client';

import { useEffect, useRef, useState } from 'react';
import { api, type User } from './api';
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
  const url = `${location.origin}/mcp`;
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
          <h3>Cursor</h3><Copyable text={cursor} label="Copy for Cursor" />
          <h3>Claude Desktop</h3><Copyable text={desktop} label="Copy for Claude Desktop" />
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </Dialog>
  );
}
