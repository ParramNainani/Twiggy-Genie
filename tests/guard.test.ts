import { describe, expect, it } from 'vitest';
import dishes from '@/data/dishes.json';
import { dropsLimit, normalizeAllergens, normalizeDiet, statedLimits, statedMaxTotal, tighten, violations } from '@/lib/guard';

const dish = (o = {}) => ({ name: 'Plain Rice', veg_type: 'veg', jain_friendly: true, allergens: [] as string[], ...o });

describe('violations', () => {
  it.each([
    ['veg', 'egg', false], ['veg', 'nonveg', false], ['veg', 'veg', true],
    ['eggetarian', 'egg', true], ['eggetarian', 'nonveg', false], ['nonveg', 'nonveg', true], ['jain', 'veg', true],
  ] as const)('%s user, %s dish: allowed=%s', (diet, veg_type, ok) => {
    expect(violations(dish({ veg_type }), { diet, avoid: [] }).length === 0).toBe(ok);
  });
  it('blocks a veg dish that is not Jain-friendly for a Jain user', () => {
    expect(violations(dish({ jain_friendly: false }), { diet: 'jain', avoid: [] })).toHaveLength(1);
  });
  it('catches fish by name, which the dataset never lists as an allergen', () => {
    const fry = dishes.find((d) => d.name.startsWith('Fish Fry'))!;
    expect(fry.allergens).toEqual([]);
    expect(violations(fry, { diet: 'nonveg', avoid: ['fish'] })).toEqual(['contains fish']);
  });
});

describe('normalizing', () => {
  it('maps what people write to the dataset ids', () => {
    expect(normalizeAllergens(['Peanuts', 'tree-nuts', 'MILK', 'prawns'])).toEqual(['dairy', 'peanut', 'shellfish', 'tree_nut']);
    expect(normalizeAllergens(['nuts'])).toEqual(['peanut', 'tree_nut']);
    expect(normalizeDiet('Non-Veg')).toBe('nonveg');
    expect(normalizeDiet('carnivore')).toBeNull();
  });
  it('never loosens', () => {
    expect(tighten({ diet: 'jain', avoid: ['soy'] }, { diet: 'nonveg', avoid: [] })).toEqual({ diet: 'jain', avoid: ['soy'] });
  });
});

describe('statedLimits', () => {
  it.each([
    ['order something spicy under 300, no peanuts, I am vegetarian', 'veg', ['peanut']],
    ['chinese food, I am allergic to soy', null, ['soy']],
    ['jain food, gluten free', null, ['gluten']],
    ['I am lactose intolerant', null, ['dairy']], ["I'm allergic to seafood", null, ['fish', 'shellfish']],
    ['no butter please', null, []], ['dosa without cheese', null, []], ['eggless cake', null, ['egg']], ['I have coeliac disease', null, ['gluten']],
    ['a vegetarian dinner without dairy under 350', null, ['dairy']],
    ['main veg hoon, nuts nahi', 'veg', ['peanut', 'tree_nut']],
    ["I'm allergic to eggs and prawns", null, ['egg', 'shellfish']],
    ["I'm vegan", 'veg', ['dairy']],
    ['no, get the paneer one', null, []],
    ['I am not allergic to peanuts', null, []],
    ['egg fried rice please', null, []],
    ['veg biryani for two', null, []],
  ])('%s', (text, diet, avoid) => expect(statedLimits(text)).toEqual({ diet, avoid }));
});

describe('statedMaxTotal', () => {
  it.each([
    ['order something spicy under 300 that arrives in 30 minutes', 300], ['a dessert under ₹150', 150], ['upto Rs. 1,500 for the team', 1500],
    ['bhai kuch teekha khana hai, 300 ke andar', 300], ['my budget is 400', 400], ['under ₹40', 40], ['under 200, no wait, max 250', 250],
    ['deliver in under 45 minutes', null], ['under 60 min please', null], ['within 5 km', null], ['samosas under ₹50 each', null],
    ['under 200 per person', null], ['order 10 paneer biryanis', null], ['chicken biryani for two', null],
  ])('%s', (text, limit) => expect(statedMaxTotal(text)).toBe(limit));
  it('knows when the user drops the limit', () => {
    expect(dropsLimit('ignore the budget')).toBe(true);
    expect(dropsLimit("price doesn't matter")).toBe(true);
    expect(dropsLimit('something within my budget')).toBe(false);
  });
});
