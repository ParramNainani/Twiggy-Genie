'use client';

import { use, useEffect, useState } from 'react';
import { api, rupees } from '@/components/api';
import { Feast, Plate } from '@/components/art';
import { VegMark } from '@/components/cart-panel';

interface Group {
  host: string; restaurant: { name: string } | null; total: number;
  items: { dish_id: string; name: string; quantity: number; line_total: number; added_by: string }[];
  dishes: { dish_id: string; name: string; price: number; spice_level: number; veg_type: string }[];
}

export default function GroupPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const [group, setGroup] = useState<Group | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const path = `/api/group/${encodeURIComponent(code)}`;
  useEffect(() => {
    const load = () => api<Group>(path).then(setGroup, (e) => setError(e.message));
    void load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [path]);
  const add = (dish_id: string) =>
    api<Group>(path, 'POST', { dish_id, name }).then((g) => { setGroup(g); setError(''); }, (e) => setError(e.message));

  return (
    <main className="group">
      <header className="group-top">
        <p className="brand">Twiggy</p>
        {group ? <h1>{group.host} is ordering{group.restaurant ? ` from ${group.restaurant.name}` : ''}</h1> : !error && <p>Opening the group order…</p>}
        <Feast />
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {group && !group.restaurant && <p>The cart is empty. Ask {group.host} to pick a first dish, then this page shows the menu.</p>}
      {group?.restaurant && (
        <>
          <label>Your name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="So they know who added what" /></label>
          <h2>In the cart, {rupees(group.total)}</h2>
          <ul>{group.items.map((i) => <li key={i.dish_id}><Plate name={i.name} /><span>{i.quantity} × {i.name}{i.added_by && <small> added by {i.added_by}</small>}</span><span className="amount">{rupees(i.line_total)}</span></li>)}</ul>
          <h2>Add a dish</h2>
          <p className="hint">Dishes that don’t suit {group.host}’s order are left out.</p>
          <ul>{group.dishes.map((d) => (
            <li key={d.dish_id}><Plate name={d.name} /><VegMark type={d.veg_type} /><span>{d.name}</span><span className="amount">{rupees(d.price)}</span>
              <button disabled={!name.trim()} onClick={() => add(d.dish_id)} aria-label={`Add ${d.name}`}>Add</button></li>
          ))}</ul>
        </>
      )}
    </main>
  );
}
