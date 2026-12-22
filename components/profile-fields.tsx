'use client';

import { useState } from 'react';
import type { User } from './api';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const DIETS = [['veg', 'Vegetarian'], ['jain', 'Jain'], ['eggetarian', 'Eggetarian'], ['nonveg', 'Non-vegetarian']];
const ALLERGENS = [
  ['peanut', 'Peanut'], ['tree_nut', 'Tree nuts'], ['dairy', 'Dairy'], ['gluten', 'Gluten'],
  ['soy', 'Soy'], ['egg', 'Egg'], ['shellfish', 'Shellfish'], ['fish', 'Fish'],
];

/** Turns the form below into the body the profile and signup routes expect. */
export function readProfile(form: HTMLFormElement) {
  const f = new FormData(form);
  const pin = f.get('lat') ? { lat: Number(f.get('lat')), lng: Number(f.get('lng')) } : {};
  const other = String(f.get('other') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return {
    name: String(f.get('name')), city: String(f.get('city')), address: String(f.get('address')), diet: String(f.get('diet')),
    allergens: [...f.getAll('allergens').map(String), ...other], budget: Number(f.get('budget')), ...pin,
  };
}

export function ProfileFields({ user }: { user?: User }) {
  const [pin, setPin] = useState(user ? { lat: user.lat, lng: user.lng } : null);
  const [note, setNote] = useState('');
  const known = ALLERGENS.map(([id]) => id);
  const locate = () => {
    setNote('Finding you…');
    navigator.geolocation?.getCurrentPosition(
      (p) => { setPin({ lat: p.coords.latitude, lng: p.coords.longitude }); setNote('Location set. Delivery times will use it.'); },
      () => setNote('Could not get your location. Delivery times will use the city centre.'),
    );
  };
  return (
    <>
      <label>Name<input name="name" required maxLength={60} defaultValue={user?.name} autoComplete="name" /></label>
      <div className="row">
        <label>City
          <select name="city" defaultValue={user?.city ?? 'Bengaluru'} onChange={() => { setPin(null); setNote(''); }}>
            {CITIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>Usual budget (₹)<input name="budget" type="number" min={1} max={100000} required defaultValue={user?.budget ?? 500} /></label>
      </div>
      <label>Delivery address
        <input name="address" required maxLength={200} defaultValue={user?.address} placeholder="Flat, street, area" autoComplete="street-address" />
      </label>
      <p className="hint">
        <button type="button" className="link" onClick={locate}>Use my location</button> for better delivery times. <span role="status">{note}</span>
      </p>
      {pin && <><input type="hidden" name="lat" value={pin.lat} /><input type="hidden" name="lng" value={pin.lng} /></>}
      <fieldset>
        <legend>I eat</legend>
        <div className="pills">
          {DIETS.map(([id, label]) => (
            <label key={id} className="pill"><input type="radio" name="diet" value={id} required defaultChecked={(user?.diet ?? 'veg') === id} />{label}</label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>I’m allergic to</legend>
        <div className="pills">
          {ALLERGENS.map(([id, label]) => (
            <label key={id} className="pill danger"><input type="checkbox" name="allergens" value={id} defaultChecked={user?.allergens.includes(id)} />{label}</label>
          ))}
        </div>
        <label>Anything else
          <input name="other" placeholder="Sesame, mustard" defaultValue={user?.allergens.filter((a) => !known.includes(a)).join(', ')} />
        </label>
        <p className="hint">Restaurants label only the first seven. Fish and anything you type here are matched by dish name, so check with the restaurant too.</p>
      </fieldset>
    </>
  );
}
