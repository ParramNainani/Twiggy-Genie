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
  peanut: ['peanut', 'groundnut', 'moongfali', 'mungfali', 'मूंगफली', 'मूँगफली'],
  tree_nut: ['tree nut', 'treenut', 'cashew', 'kaju', 'काजू', 'almond', 'badam', 'बादाम', 'walnut', 'akhrot', 'pistachio', 'pista'],
  dairy: ['dairy', 'milk', 'lactose', 'doodh', 'दूध'],
  gluten: ['gluten', 'wheat', 'maida', 'gehu', 'गेहूं'],
  soy: ['soy', 'soya', 'soybean', 'सोया'],
  egg: ['egg', 'anda', 'अंडा', 'अंडे'],
  shellfish: ['shellfish', 'prawn', 'shrimp', 'crab', 'lobster', 'jhinga', 'झींगा'],
  fish: ['fish', 'machli', 'machhli', 'मछली'],
};
export const KNOWN_ALLERGENS = Object.keys(ALLERGENS);

// Foods and conditions that point to an allergen. Used only for allergies, since "no butter" can be plain taste.
const POINTS_TO: Record<string, string[]> = {
  curd: ['dairy'], dahi: ['dairy'], ghee: ['dairy'], cheese: ['dairy'], paneer: ['dairy'], butter: ['dairy'], cream: ['dairy'], yogurt: ['dairy'],
  celiac: ['gluten'], coeliac: ['gluten'], atta: ['gluten'], tofu: ['soy'], mayonnaise: ['egg'],
};
const LIST = /[,/&+;]|(?<![\p{L}\p{M}])(?:and|or|aur|ya|और|या)(?![\p{L}\p{M}])/u;
const NAMES: Record<string, string[]> = {
  nut: ['peanut', 'tree_nut'], seafood: ['shellfish', 'fish'],
  ...Object.fromEntries(Object.entries(ALLERGENS).flatMap(([id, names]) => names.map((n) => [n, [id]]))),
};
const clean = (raw: string) => raw.toLowerCase().trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');

/** Matches any of the names as a whole word. Longest first, so "tree nut" is not read as "nut", which would add peanut. */
const anyOf = (names: string[]) => `(?<![\\p{L}\\p{M}])(?:${names.sort((a, b) => b.length - a.length).join('|')})s?(?![\\p{L}\\p{M}])`;
const STATED = anyOf(Object.keys(NAMES));
const ALLERGIC = anyOf(Object.keys({ ...NAMES, ...POINTS_TO }));
const idsIn = (text: string, names: string) =>
  [...text.matchAll(new RegExp(names, 'gu'))].flatMap(([w]) => NAMES[w] ?? NAMES[w.slice(0, -1)] ?? POINTS_TO[w] ?? POINTS_TO[w.slice(0, -1)]);

/**
 * "Peanuts" -> [peanut], "nuts" -> [peanut, tree_nut], "lactose intolerance" -> [dairy].
 * Anything unknown, such as "sesame", is kept and matched against dish names.
 */
export function normalizeAllergen(raw: string): string[] {
  return clean(raw).split(LIST).map((x) => x.trim()).filter(Boolean).flatMap((phrase) => {
    const found = idsIn(phrase, ALLERGIC);
    return found.length ? found : [phrase.replace(/s$/, '').slice(0, 40)];
  });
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
  const t = clean(text.replace(/[’`]/g, "'"));
  let diet: Diet | null = null;
  const atLeast = (d: Diet | null) => (diet = stricterDiet(diet ?? 'nonveg', d));
  for (const m of t.matchAll(/\b(?:i am|i'm|im|we are|we're|main|mai|hum)\s+(?:a |an |all |both |pure |strictly |strict |eating )*(jain|vegetarian|veg|eggetarian|shakahari)s?\b/g))
    atLeast(m[1] === 'shakahari' ? 'veg' : normalizeDiet(m[1]));
  if (/\bpure veg\b|शाकाहारी/.test(t)) atLeast('veg');

  const avoid: string[] = [];
  if (/\b(?:i am|i'm|im|main)\s+(?:a )?vegan\b/.test(t)) {
    atLeast('veg');
    avoid.push('dairy');
  }
  /** Reads the items of "peanuts, soy and egg please" that start with an allergen. */
  const list = (chunk: string, names: string) => {
    for (const item of chunk.split(LIST)) {
      const named = item.match(new RegExp(`^\\s*(?:(?:anything with|any|all|no|to|the|also)\\s+)*(${names})`, 'u'));
      if (named) avoid.push(...idsIn(named[1], names));
    }
  };
  for (const m of t.matchAll(/\b(?:no|without|avoid|except|bina|(?:can'?t|cannot|don'?t|do not) (?:eat|have))\s+([^.;!?\n]+)/g)) list(m[1], STATED);
  for (const m of t.matchAll(/(?<!not )\b(?:allergic|allergy|allergies|intolerant)(?: to|:| is| are)\s+([^.;!?\n]+)/g)) list(m[1], ALLERGIC);
  const several = `${ALLERGIC}(?:\\s*(?:${LIST.source})\\s*${ALLERGIC})*`; // "peanut and dairy allergies"
  for (const m of t.matchAll(new RegExp(`(?<!not )(${several})\\s(?:free|allerg|intoleran|(?:nahin?|mat)(?!\\p{L})|(?:se|से) (?:allerg|एलर्जी)|नहीं|मत)`, 'gu'))) avoid.push(...idsIn(m[1], ALLERGIC));
  if (/(?<!not )(?<!not a )\b(?:celiac|coeliac)\b/.test(t)) avoid.push('gluten');
  if (/\beggless\b/.test(t)) avoid.push('egg');
  return { diet, avoid: normalizeAllergens(avoid) };
}

/**
 * A limit on the whole order, as typed: "under ₹300", "300 ke andar", "budget is 1,500".
 * Returns null when there is none, or when it is per dish or per person.
 */
export function statedMaxTotal(text: string): number | null {
  const t = text.toLowerCase().replace(/(\d),(?=\d)/g, '$1')
    .replace(/(?:(?:₹|rs\.?)\s*)?\d+\s*(?:to|-)\s*(?=(?:₹|rs\.?)?\s*\d)/g, ''); // "300 to 400" means 400
  const amount = String.raw`(₹|rs\.?|inr|rupees)?\s*(\d+(?:\.\d+)?(?:k\b)?)(?!\d|\.\d)\s*(rs\b|rupees|rupaye|₹|रुपये)?`;
  const before = String.raw`(?:(?:under|below|less than|within|up ?to|at most|max(?:imum)?(?: of)?|not more than|no more than|budget(?: is| of| hai)?)\s+|<=?\s*)`;
  const after = String.raw`\s*(?:ke andar|se kam|tak|max\b|or less|budget|के अंदर|से कम|तक)`;
  let limit: number | null = null;
  for (const m of t.matchAll(new RegExp(`${before}${amount}|${amount}${after}`, 'gu'))) {
    const typed = m[2] ?? m[5];
    const n = Math.floor(parseFloat(typed) * (typed.endsWith('k') ? 1000 : 1));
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
