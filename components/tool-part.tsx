'use client';

import { useEffect, useState } from 'react';
import { api, rupees, type Cart, type Order } from './api';
import { Plate, Scooter } from './art';
import { VegMark } from './cart-panel';

export interface ToolPartData { type: string; toolName: string; toolCallId: string; state: string; input?: any; output?: any; errorText?: string }

/** One readable line per tool call. */
function describe({ toolName, input = {}, output, state }: ToolPartData): string {
  const done = state === 'output-available';
  const failed = output?.error;
  switch (toolName) {
    case 'search_restaurants': {
      const bits = [
        input.query && `“${input.query}”`, input.cuisine, input.min_spice >= 3 && 'spicy', input.max_spice <= 2 && 'mild',
        input.max_price && `up to ${rupees(input.max_price)}`, input.max_eta_minutes && `within ${input.max_eta_minutes} min`,
      ].filter(Boolean).join(', ');
      const hidden = (output?.hidden_for_safety ?? []).reduce((n: number, h: any) => n + h.dishes, 0);
      return `Searched ${bits || 'nearby restaurants'}${done && !failed ? `: ${output.total_restaurants} places${hidden ? `, ${hidden} dishes ruled out for you` : ''}` : ''}`;
    }
    case 'get_menu': return `Read the menu${output?.restaurant ? ` at ${output.restaurant.name}` : ''}`;
    case 'add_to_cart': return failed ? 'Tried to add a dish' : `Added ${input.quantity ?? 1} × ${output?.items?.find((i: any) => i.dish_id === input.dish_id)?.name ?? 'dish'}`;
    case 'update_cart_item': return input.quantity === 0 ? 'Removed a dish' : `Set quantity to ${input.quantity}`;
    case 'view_cart': return 'Checked the cart';
    case 'preview_order': return 'Prepared the bill';
    case 'place_order': return failed ? 'Asked to place the order' : 'Placed the order';
    case 'track_order': return 'Checked the order';
    case 'cancel_order': return failed ? 'Tried to cancel the order' : 'Cancelled the order';
    case 'get_usuals': return 'Looked up your usuals';
    default: return toolName;
  }
}

/** Tool errors are written for the assistant. These are the ones a person would find odd. */
const FOR_PEOPLE: Record<string, (e: any) => string> = {
  OTHER_RESTAURANT: () => 'One order is one restaurant',
  OVER_LIMIT: (e) => `${rupees(e.total)} is over your ${rupees(e.max_total)} limit`,
  USER_HAS_NOT_CONFIRMED: () => 'Waiting for your yes',
  SECOND_CONFIRMATION_REQUIRED: () => 'Large order, so it needs a second yes',
};

export function Trace({ part }: { part: ToolPartData }) {
  const pending = part.state !== 'output-available' && part.state !== 'output-error';
  const error = part.output?.error;
  return (
    <details className={`trace ${pending ? 'pending' : error ? 'blocked' : ''}`}>
      <summary>{describe(part)}{error ? `. ${FOR_PEOPLE[error.code]?.(error) ?? error.message.replace(/ Call preview_order.*/, '')}` : ''}</summary>
      <pre>{JSON.stringify({ tool: part.toolName, input: part.input, output: part.output ?? part.errorText }, null, 2)}</pre>
    </details>
  );
}

interface PreviewProps { cart: Cart; warnings: string[]; active: boolean; changed: boolean; onYes: () => void; onReview: () => void }
export function PreviewCard({ cart, warnings, active, changed, onYes, onReview }: PreviewProps) {
  const contains = [...new Set(cart.items.flatMap((i) => i.allergens))].join(', ').replaceAll('_', ' ');
  return (
    <section className="ticket" aria-label="Order preview">
      <header className="ticket-head"><Plate name={cart.items[0]?.name ?? ''} /><h3>{cart.restaurant?.name}</h3></header>
      <ul>{cart.items.map((i) => (
        <li key={i.dish_id}><VegMark type={i.veg_type} /><span>{i.quantity} × {i.name}</span><span className="amount">{rupees(i.line_total)}</span></li>
      ))}</ul>
      <p className="ticket-total"><span>Total</span><strong>{rupees(cart.total)}</strong></p>
      <p className="hint">About {cart.eta_minutes} min to {cart.delivery_address}</p>
      {contains && <p className="hint">Contains {contains}</p>}
      {warnings.map((w) => <p key={w} className="warn">{w}</p>)}
      {active && !changed && <button className="primary" onClick={onYes}>Yes, place the order</button>}
      {active && changed && <button className="primary" onClick={onReview}>The cart changed. Show the new bill</button>}
    </section>
  );
}

const STAGES = [['PLACED', 'Placed'], ['ACCEPTED', 'Accepted'], ['PREPARING', 'Preparing'], ['OUT_FOR_DELIVERY', 'On the way'], ['DELIVERED', 'Delivered']];

/** Follows the order live over SSE until it is delivered or cancelled. */
export function OrderCard({ initial }: { initial: Order }) {
  const [order, setOrder] = useState(initial);
  const [error, setError] = useState('');
  useEffect(() => {
    const events = new EventSource(`/api/orders/${initial.order_id}/events`);
    events.onmessage = (e) => {
      const next: Order = JSON.parse(e.data);
      setOrder(next);
      if (next.status === 'DELIVERED' || next.status === 'CANCELLED') events.close();
    };
    return () => events.close();
  }, [initial.order_id]);
  const at = STAGES.findIndex(([id]) => id === order.status);
  return (
    <section className="ticket" aria-label="Order status">
      <header className="ticket-head"><Plate name={order.items[0].name} /><h3>{order.restaurant.name}</h3></header>
      <p>{order.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')} for {rupees(order.total)}</p>
      <p role="status" className="status">{order.status === 'CANCELLED' ? 'Order cancelled' : STAGES[at][1]}</p>
      {order.status !== 'CANCELLED' && (
        <div className="track" style={{ '--at': at } as React.CSSProperties}><Scooter /></div>
      )}
      {order.status !== 'CANCELLED' && (
        <ol className="stages" aria-hidden="true">{STAGES.map(([id, label], i) => <li key={id} className={i <= at ? 'done' : ''}>{label}</li>)}</ol>
      )}
      {order.can_cancel && <button className="link" onClick={() => api(`/api/orders/${order.order_id}`, 'DELETE').then(setOrder, (e) => setError(e.message))}>Cancel order</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
