/**
 * The diet and allergen rules. Every path that shows, adds, previews or orders a dish calls
 * `violations`, so there is one place to read and one place to be wrong.
 */
export const DIETS = ['nonveg', 'eggetarian', 'veg', 'jain'] as const; // loosest to strictest
export type Diet = (typeof DIETS)[number];

export interface Limits {
  diet: Diet;
  avoid: string[];
}
export interface GuardedDish {
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
}

const ALLERGENS: Record<string, string[]> = {
  peanut: ['peanut', 'groundnut', 'moongfali', 'mungfali'],
  tree_nut: ['tree nut', 'treenut', 'cashew', 'kaju', 'almond', 'badam', 'walnut', 'pistachio', 'pista'],
  dairy: ['dairy', 'milk', 'lactose', 'doodh'],
  gluten: ['gluten', 'wheat', 'maida'],
  soy: ['soy', 'soya', 'soybean'],
  egg: ['egg', 'anda'],
  shellfish: ['shellfish', 'prawn', 'shrimp', 'crab', 'lobster', 'jhinga'],
  fish: ['fish', 'machli'],
};
export const KNOWN_ALLERGENS = Object.keys(ALLERGENS);

const WORDS: [string, string][] = Object.entries(ALLERGENS).flatMap(([id, words]) =>
  words.map((w): [string, string] => [w, id]),
);

// Foods and conditions that point to an allergen. Used only for allergies, since "no butter" can be plain taste.
const POINTS_TO: Record<string, string[]> = {
  nut: ['peanut', 'tree_nut'], seafood: ['shellfish', 'fish'],
  curd: ['dairy'], dahi: ['dairy'], ghee: ['dairy'], cheese: ['dairy'], paneer: ['dairy'], butter: ['dairy'], cream: ['dairy'], yogurt: ['dairy'],
  celiac: ['gluten'], coeliac: ['gluten'], atta: ['gluten'], tofu: ['soy'], mayonnaise: ['egg'],
};
const clean = (raw: string) => raw.toLowerCase().trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
const lookup = (word: string): string[] => {
  const singular = word.replace(/s$/, '');
  const hit = WORDS.find(([w]) => w === word || w === singular);
  return hit ? [hit[1]] : [];
};

/**
 * "Peanuts" -> [peanut], "nuts" -> [peanut, tree_nut], "lactose intolerance" -> [dairy].
 * Anything unknown, such as "sesame", is kept and matched against dish names.
 */
export function normalizeAllergen(raw: string): string[] {
  const phrase = clean(raw);
  if (!phrase) return [];
  if (lookup(phrase).length) return lookup(phrase);
  const parts = phrase.split(/[^\p{L}\p{N}]+/u);
  const pairs = parts.slice(1).map((w, i) => `${parts[i]} ${w}`);
  const whole = pairs.flatMap(lookup); // "tree nut allergy" must not also mean peanut
  const found = whole.length ? whole : parts.flatMap((w) => [...lookup(w), ...(POINTS_TO[w] ?? POINTS_TO[w.replace(/s$/, '')] ?? [])]);
  return found.length ? [...new Set(found)] : [phrase.replace(/s$/, '').slice(0, 40)];
}
export const normalizeAllergens = (list: string[]) => [...new Set(list.flatMap(normalizeAllergen))].sort();

export function normalizeDiet(raw: string): Diet | null {
  const d = raw.toLowerCase().replace(/[^a-z]/g, '');
  if (d === 'vegetarian') return 'veg';
  if (d === 'nonvegetarian' || d === 'any') return 'nonveg';
  if (d === 'egg' || d === 'eggitarian') return 'eggetarian';
  return (DIETS as readonly string[]).includes(d) ? (d as Diet) : null;
}

export const stricterDiet = (a: Diet, b?: Diet | null): Diet =>
  b && DIETS.indexOf(b) > DIETS.indexOf(a) ? b : a;

/** Combines limits. The result is never looser than either side. */
export const tighten = (a: Limits, b: { diet?: Diet | null; avoid?: string[] }): Limits => ({
  diet: stricterDiet(a.diet, b.diet),
  avoid: normalizeAllergens([...a.avoid, ...(b.avoid ?? [])]),
});

// The dataset does not list "fish" at all, and a label can be wrong, so the name counts too.
const FROM_NAME: [RegExp, string][] = [
  [/peanut|chikki/i, 'peanut'],
  [/paneer|butter|custard|rasmalai/i, 'dairy'],
  [/prawn|shrimp|crab|lobster/i, 'shellfish'],
  [/\bfish\b/i, 'fish'],
  [/\begg\b/i, 'egg'],
];
export const dishAllergens = (dish: GuardedDish): string[] => [
  ...new Set([...dish.allergens, ...FROM_NAME.filter(([re]) => re.test(dish.name)).map(([, a]) => a)]),
];

/** Why this dish may not be ordered under these limits. Empty means it is allowed. */
export function violations(dish: GuardedDish, limits: Limits): string[] {
  const why: string[] = [];
  const { diet } = limits;
  if (diet === 'jain' && !(dish.veg_type === 'veg' && dish.jain_friendly)) why.push('not Jain-friendly');
  if (diet === 'veg' && dish.veg_type !== 'veg') why.push(`not vegetarian (${dish.veg_type})`);
  if (diet === 'eggetarian' && dish.veg_type === 'nonveg') why.push('contains meat or seafood');
  const has = dishAllergens(dish);
  const name = dish.name.toLowerCase();
  for (const a of limits.avoid) if (has.includes(a) || name.includes(a.replace('_', ' '))) why.push(`contains ${a}`);
  return why;
}

/**
 * Limits a person states in chat ("I'm vegetarian", "no peanuts", "soy se allergy hai").
 * Genie applies these in code on top of whatever the model remembers to pass. Reading too much
 * only makes the order stricter, so this errs on that side.
 */
export function statedLimits(text: string): { diet: Diet | null; avoid: string[] } {
  const t = text.toLowerCase().replace(/[’`]/g, "'");
  let diet: Diet | null = null;
  const self = /(?:\bi am|\bi'm|\bim|\bwe are|\bwe're|\bmain|\bmai|\bhum)\s+(?:a |an |pure |strictly |strict )*(jain|vegetarian|veg|eggetarian)\b/g;
  for (const m of t.matchAll(self)) diet = stricterDiet(diet ?? 'nonveg', normalizeDiet(m[1]));
  if (/\bpure veg\b/.test(t)) diet = stricterDiet(diet ?? 'nonveg', 'veg');

  const avoid: string[] = [];
  if (/(?:\bi am|\bi'm|\bim|\bmain)\s+(?:a )?vegan\b/.test(t)) {
    diet = stricterDiet(diet ?? 'nonveg', 'veg');
    avoid.push('dairy');
  }
  const known = (chunk: string, allergy = false) => {
    for (const w of chunk.split(/,|\/|&|\band\b|\bor\b|\baur\b|\bya\b/)) {
      const first = w.trim().replace(/^(?:any|no|to) /, '');
      for (const n of [2, 1]) {
        const phrase = clean(first.split(/\s+/).slice(0, n).join(' '));
        const ids = allergy ? normalizeAllergen(phrase) : /^nuts?$/.test(phrase) ? POINTS_TO.nut : lookup(phrase);
        if (ids.length && ids.every((id) => id in ALLERGENS)) {
          avoid.push(...ids);
          break;
        }
      }
    }
  };
  for (const m of t.matchAll(/\b(?:no|without|avoid|except|bina|(?:can't|cannot|don't|do not) (?:eat|have))\s+([^.;!?\n]+)/g)) known(m[1]);
  for (const m of t.matchAll(/(?<!not )\ballergic to\s+([^.;!?\n]+)/g)) known(m[1], true);
  const word = [...WORDS.map(([w]) => w), ...Object.keys(POINTS_TO)].join('|');
  for (const m of t.matchAll(new RegExp(`(?<!not )\\b(${word})s?[- ](?:free|allergy|intoleran(?:t|ce)|nahi|mat|se allergy)\\b`, 'g'))) known(m[1], true);
  if (/(?<!not )(?<!not a )\b(?:celiac|coeliac)\b/.test(t)) avoid.push('gluten');
  if (/\beggless\b/.test(t)) avoid.push('egg');
  return { diet, avoid: normalizeAllergens(avoid) };
}

/**
 * A limit on the whole order, as typed: "under ₹300", "300 ke andar", "budget is 1,500".
 * Returns null when there is none, or when it is per dish or per person.
 */
export function statedMaxTotal(text: string): number | null {
  const t = text.toLowerCase().replace(/(\d),(?=\d)/g, '$1');
  const amount = String.raw`(₹|rs\.?|inr|rupees)?\s*(\d+)(?![\d.])\s*(rs\b|rupees|rupaye|₹)?`;
  const before = String.raw`(?:under|below|less than|within|up ?to|at most|max(?:imum)?(?: of)?|not more than|no more than|budget(?: is| of| hai)?)\s+`;
  const after = String.raw`\s*(?:ke andar|se kam|tak|max\b|or less|budget)`;
  let limit: number | null = null;
  for (const m of t.matchAll(new RegExp(`${before}${amount}|${amount}${after}`, 'g'))) {
    const n = Number(m[2] ?? m[5]);
    const isMoney = !!(m[1] || m[3] || m[4] || m[6]);
    const rest = t.slice(m.index + m[0].length);
    if (/^\s*(?:each|apiece|per\b|a (?:plate|head|person)|har ek)/.test(rest)) continue;
    // "under 30 minutes" is a time, "within 5 km" a distance
    if (!isMoney && (n < 50 || /^\s*(?:min|hour|hr|ghant|km|star|cal|kcal|g\b|%)/.test(rest))) continue;
    if (n > 0) limit = Math.min(n, 1_000_000);
  }
  return limit;
}
/** The user drops their own limit: "ignore the budget", "price doesn't matter". */
export const dropsLimit = (text: string) =>
  /\b(?:ignore|forget|drop|no|skip)\s+(?:the |my |any )?(?:budget|price limit|limit)\b|\b(?:price|money|cost|budget) (?:doesn['’]?t|does not|is not|isn['’]?t) (?:matter|an issue|a problem)\b|\bbudget ki (?:chinta|tension) (?:nahi|mat)/i.test(text);
