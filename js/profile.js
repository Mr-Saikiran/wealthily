// The shared money profile in this browser: read, saved, and the facts worked out from it.
import * as store from './store.js';
import { blankProfile, fromTools, exampleProfile, facts as computeFacts } from './engines/profile.js';

let examples = {};
export function registerExamples(tools) {
  examples = Object.fromEntries(tools.map((t) => [t.id, t.example()]));
}

/** True until the user saves anything (the combined example is shown meanwhile). */
export const isExample = () => !store.getProfile() && !Object.keys(store.legacyTools()).length;

let cached = null;
export function get() {
  if (cached) return cached;
  const saved = store.getProfile();
  const legacy = store.legacyTools();
  cached = saved ? { ...blankProfile(), ...saved } : Object.keys(legacy).length ? fromTools(legacy) : exampleProfile(examples);
  return cached;
}

let cachedFacts = null, factsFor = null, factsWealth = null;
/** Worked-out numbers for every module, from the profile and Wealth Ally's holdings and loans. */
export function facts() {
  const p = get();
  const w = store.getWealth();
  if (factsFor !== p || factsWealth !== w) { cachedFacts = computeFacts(p, w); factsFor = p; factsWealth = w; }
  return cachedFacts;
}

/** Saves a change. The first statement or expense list on top of the example starts from a clean profile. */
export function update(patch) {
  const cur = get();
  const p = typeof patch === 'function' ? patch(cur) : patch;
  const base = isExample() && p && ('statement' in p) && p.statement ? blankProfile() : cur;
  cached = { ...base, ...p };
  store.saveProfile(cached);
  return cached;
}

export function replace(next) {
  cached = { ...blankProfile(), ...next };
  store.saveProfile(cached);
  return cached;
}

export const example = () => exampleProfile(examples);
export const blank = blankProfile;
/** After import or erase in Settings. */
export function reload() { cached = null; factsFor = null; factsWealth = null; }
