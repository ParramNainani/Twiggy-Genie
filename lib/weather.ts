import { CITIES } from './geo';

export interface Weather { temp: number; rain: boolean }
const cache = new Map<string, { at: number; value: Promise<Weather | null> }>();

async function load(city: string): Promise<Weather | null> {
  const { lat, lng } = CITIES[city];
  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation`,
      { signal: AbortSignal.timeout(1500) },
    );
    const { current } = await res.json();
    return { temp: Math.round(current.temperature_2m), rain: current.precipitation > 0 };
  } catch {
    return null; // weather only shapes suggestions, so Genie works the same without it
  }
}

/** Current weather in a city, from Open-Meteo (free, no key). Only the city centre is sent. Kept for 30 minutes. */
export function weatherIn(city: string): Promise<Weather | null> {
  const hit = cache.get(city);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.value;
  const value = load(city);
  cache.set(city, { at: Date.now(), value });
  return value;
}
