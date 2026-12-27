'use client';

import { useState } from 'react';
import { api, rupees, type Cart } from './api';
import { Plate } from './art';
import { Copyable } from './dialogs';

/** The square mark every Indian menu uses: green dot for veg, brown for egg, red for meat. */
export const VegMark = ({ type }: { type: string }) => (
  <span className={`vegmark ${type}`} role="img" aria-label={type === 'veg' ? 'Vegetarian' : type === 'egg' ? 'Contains egg' : 'Non-vegetarian'} />
);

export function CartPanel({ cart, onCart, onCheckout, busy }: { cart: Cart | null; onCart: (c: Cart) => void; onCheckout: () => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  const run = (work: Promise<unknown>) => work.then(() => setError(''), (e) => setError(e.message));
  const set = (dish_id: string, quantity: number) => run(api('/api/cart', 'PATCH', { dish_id, quantity }).then(onCart));

  return (
    <aside className={`bill ${open ? 'open' : ''}`} aria-label="Your cart">
      <button className="bill-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>{count ? `${count} in cart` : 'Cart is empty'}</span><strong>{rupees(cart?.total ?? 0)}</strong>
      </button>
      <div className="bill-body">
        <h2>{cart?.restaurant?.name ?? 'Your cart'}</h2>
        {!count && <div className="bill-none"><Plate name="" /><p className="hint">Dishes appear here as Genie adds them.</p></div>}
        <ul>
          {cart?.items.map((i) => (
            <li key={i.dish_id}>
              <Plate name={i.name} />
              <div className="dish"><VegMark type={i.veg_type} /><span>{i.name}</span>{i.added_by && <small>added by {i.added_by}</small>}</div>
              <div className="stepper">
                <button aria-label={`One less ${i.name}`} disabled={busy} onClick={() => set(i.dish_id, i.quantity - 1)}>−</button>
                <span>{i.quantity}</span>
                <button aria-label={`One more ${i.name}`} disabled={busy || i.quantity >= 50} onClick={() => set(i.dish_id, i.quantity + 1)}>+</button>
              </div>
              <span className="amount">{rupees(i.line_total)}</span>
            </li>
          ))}
        </ul>
        {!!count && cart && (
          <>
            <dl>
              <div className="total"><dt>Total</dt><dd>{rupees(cart.total)}</dd></div>
              {cart.eta_minutes !== null && <div><dt>Arrives in about</dt><dd>{cart.eta_minutes} min</dd></div>}
              <div><dt>To</dt><dd>{cart.delivery_address}</dd></div>
            </dl>
            {cart.over_budget && <p className="warn">Above your usual budget.</p>}
            {cart.problems.map((p) => <p key={p} className="error">{p}</p>)}
            <button className="primary" disabled={busy || cart.problems.length > 0} onClick={() => { setOpen(false); onCheckout(); }}>Review order</button>
            {link
              ? <Copyable text={link} label="Copy group link" />
              : <button className="link" onClick={() => run(api('/api/group', 'POST').then((r) => setLink(`${location.origin}/g/${r.code}`)))}>Order with friends</button>}
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </aside>
  );
}
