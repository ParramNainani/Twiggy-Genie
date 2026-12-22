import { TwiggyError } from './errors';

export const CITIES: Record<string, { lat: number; lng: number; aliases: string[] }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, aliases: ['bangalore', 'blr'] },
  Mumbai: { lat: 19.076, lng: 72.8777, aliases: ['bombay'] },
  Delhi: { lat: 28.6139, lng: 77.209, aliases: ['new delhi'] },
  Hyderabad: { lat: 17.385, lng: 78.4867, aliases: [] },
  Chennai: { lat: 13.0827, lng: 80.2707, aliases: ['madras'] },
  Pune: { lat: 18.5204, lng: 73.8567, aliases: [] },
};

export function resolveCity(raw: string): string {
  const c = raw.trim().toLowerCase();
  const hit = Object.entries(CITIES).find(([name, v]) => name.toLowerCase() === c || v.aliases.includes(c));
  if (!hit) throw new TwiggyError('UNKNOWN_CITY', `Twiggy delivers in ${Object.keys(CITIES).join(', ')}.`);
  return hit[0];
}

type Point = { lat: number; lng: number };

export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const ROAD_FACTOR = 1.3; // roads are longer than the straight line
const SPEED_KMH = 25; // a scooter in city traffic

export const travelMinutes = (from: Point, to: Point) =>
  Math.ceil(((distanceKm(from, to) * ROAD_FACTOR) / SPEED_KMH) * 60);
