// Everything is saved on this device only (localStorage). Nothing is sent anywhere except the prompt you
// choose to send to Claude with your own key, and the signed requests of the connectors you set up.
// With the app lock on, all of it, keys included, is one encrypted entry (see vault.js) that is opened
// into memory by the passcode; the plain entries are removed.
import { deriveKey, seal, unseal } from './vault.js';

const KEY = 'wealthily:v1';
const KEY_API = 'wealthily:apikey';
const KEY_CONNECT = 'wealthily:connectors';
const KEY_VAULT = 'wealthily:vault';

const get = (area, k) => { try { return globalThis[area].getItem(k); } catch { return null; } };
const set = (area, k, v) => { try { if (v === null || v === '') globalThis[area].removeItem(k); else globalThis[area].setItem(k, v); return true; } catch { return false; } };
const json = (text, fallback) => { try { return JSON.parse(text) || fallback; } catch { return fallback; } };

let state = {};
let api = '';        // remembered API key
let connectors = {}; // remembered exchange and broker keys
let vault = null;    // the open vault's key, when the app lock is on
let locked = false;

/** Reads what is saved. Runs at start, and again after data is brought over from the old address. */
export function load() {
  // The app was called FinAdvizor; its saves move to the new names once.
  for (const name of ['v1', 'apikey', 'theme']) {
    for (const area of ['localStorage', 'sessionStorage']) {
      const old = get(area, `finadvizor:${name}`);
      if (old === null) continue;
      if (get(area, `wealthily:${name}`) === null) set(area, `wealthily:${name}`, old);
      set(area, `finadvizor:${name}`, null);
    }
  }
  vault = null;
  locked = get('localStorage', KEY_VAULT) !== null;
  state = locked ? {} : json(get('localStorage', KEY), {});
  api = locked ? '' : get('localStorage', KEY_API) || '';
  connectors = locked ? {} : json(get('localStorage', KEY_CONNECT), {});
}
load();

// ---------- app lock ----------
export const isLocked = () => locked;
export const hasLock = () => !!vault || locked;
const everything = () => ({ state, api, connectors });

/** Opens the saved data with the passcode; throws when it is wrong. */
export async function unlock(passcode) {
  const opened = await unseal(json(get('localStorage', KEY_VAULT), {}), passcode);
  ({ state, api, connectors } = opened.value);
  vault = opened.vault;
  locked = false;
}

/** Turns the lock on, or changes the passcode. The plain copy goes only once the encrypted one reads back. */
export async function setPasscode(passcode) {
  await flush();
  const next = await deriveKey(passcode);
  const before = get('localStorage', KEY_VAULT);
  const box = JSON.stringify(await seal(next, everything()));
  if (!set('localStorage', KEY_VAULT, box)) throw new Error('This browser would not save the encrypted data. Nothing was changed.');
  try {
    await unseal(json(get('localStorage', KEY_VAULT), {}), passcode);
  } catch {
    set('localStorage', KEY_VAULT, before);
    throw new Error('The encrypted copy could not be read back. Nothing was changed.');
  }
  vault = next;
  for (const k of [KEY, KEY_API, KEY_CONNECT]) set('localStorage', k, null);
  await persist(); // anything edited while the key was being worked out
}

/** Turns the lock off: needs the passcode, and writes the data back in plain form. */
export async function removePasscode(passcode) {
  await flush();
  await unseal(json(get('localStorage', KEY_VAULT), {}), passcode);
  vault = null;
  if (!writePlain()) { await unlock(passcode); throw new Error('This browser would not save the data. The lock is still on.'); }
  writePlainKeys();
  set('localStorage', KEY_VAULT, null);
}

/** Forgets the open data and shows the passcode screen. */
export async function lockNow() {
  await flush();
  for (const k of [KEY_API, KEY_CONNECT]) set('sessionStorage', k, null);
  location.reload();
}

// Another tab turned the lock on or off, or changed the passcode: start again with what it saved.
globalThis.addEventListener?.('storage', (e) => {
  if (e.key !== KEY_VAULT) return;
  const salt = (t) => json(t, {}).salt;
  if (salt(e.oldValue) !== salt(e.newValue)) location.reload();
});

// ---------- saving ----------
const writePlain = () => set('localStorage', KEY, JSON.stringify(state));
const writePlainKeys = () => {
  set('localStorage', KEY_API, api);
  set('localStorage', KEY_CONNECT, Object.keys(connectors).length ? JSON.stringify(connectors) : null);
};
let writing = Promise.resolve();
let dirty = false;
/** Saves. Plain saves are immediate; encrypted ones take a few milliseconds and run one at a time. */
function persist(keysToo = false) {
  if (locked) return writing;
  // Keys are written only when they change, so a second open tab can't bring back one you removed.
  if (!vault) { writePlain(); if (keysToo) writePlainKeys(); return writing; }
  dirty = true;
  writing = writing.then(async () => {
    if (!dirty || !vault) return;
    dirty = false;
    const mine = vault;
    const box = JSON.stringify(await seal(mine, everything()));
    if (vault === mine) set('localStorage', KEY_VAULT, box);
  }).catch(() => { /* full or blocked: keep in memory */ });
  return writing;
}
/** Resolves once everything is written. Wait for it before leaving the page. */
export const flush = () => writing;

// ---------- settings and data ----------
export const DEFAULT_SETTINGS = { currency: 'INR', model: 'claude-opus-5-5', effort: 'medium', rememberKey: true };

export function settings() {
  return { ...DEFAULT_SETTINGS, ...(state.settings || {}) };
}
export function saveSettings(patch) {
  state.settings = { ...settings(), ...patch };
  persist();
}

export const getTool = (id) => state.tools?.[id];
export function saveTool(id, data) {
  (state.tools ??= {})[id] = data;
  persist();
}

// One shared money profile that every module reads (see profile.js). Older versions saved each tool
// separately under state.tools; profile.js folds those in the first time.
export const getProfile = () => state.profile;
export const legacyTools = () => state.tools || {};
export function saveProfile(data) {
  state.profile = data;
  persist();
}
/** True once the user has saved anything of their own. */
export const hasData = () => !!(state.profile || state.wealth?.holdings?.length || state.wealth?.debts?.length || Object.keys(state.tools || {}).length);

// Wealth Ally: holdings, debts and connections. Exchange API secrets are kept apart (see connectorKeys)
// so they never go into a backup file.
const NO_WEALTH = Object.freeze({ holdings: [], debts: [], connections: {} });
export const getWealth = () => state.wealth || NO_WEALTH;
export function saveWealth(data) {
  state.wealth = data;
  persist();
}

// Exchange and broker keys, by connector. The ones not to be remembered live in sessionStorage.
const sessionConnectors = () => json(get('sessionStorage', KEY_CONNECT), {});
export const connectorKeys = () => ({ ...connectors, ...sessionConnectors() });
/** Saves one connector's keys, or removes them with null. Without `remember`, they stay where they were. */
export function setConnectorKey(id, value, remember) {
  const inSession = sessionConnectors();
  const keep = remember ?? !(id in inSession);
  delete inSession[id];
  connectors = { ...connectors };
  delete connectors[id];
  if (value && keep) connectors[id] = value;
  else if (value) inSession[id] = value;
  set('sessionStorage', KEY_CONNECT, Object.keys(inSession).length ? JSON.stringify(inSession) : null);
  persist(true);
}

export const getAnswer = (id) => state.answers?.[id];
export function saveAnswer(id, answer) {
  (state.answers ??= {})[id] = answer;
  persist();
}

// The API key: sessionStorage when the user doesn't want it remembered.
export const apiKey = () => api || get('sessionStorage', KEY_API) || '';
export function setApiKey(key, remember) {
  api = remember ? key : '';
  set('sessionStorage', KEY_API, remember ? null : key);
  persist(true);
}

export function exportAll() {
  return JSON.stringify({ app: 'wealthily', version: 3, exportedAt: new Date().toISOString(), profile: state.profile || null, wealth: state.wealth || null, tools: state.tools || {}, settings: { ...settings() }, answers: state.answers || {} }, null, 2);
}
export function importAll(text) {
  const data = JSON.parse(text);
  if (data?.app !== 'wealthily' && data?.app !== 'finadvizor') throw new Error('This file is not a Wealthily backup.');
  state = { profile: data.profile || undefined, wealth: data.wealth || undefined, tools: data.tools || {}, settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) }, answers: data.answers || {} };
  persist();
}
export function eraseAll() {
  state = {};
  api = '';
  connectors = {};
  vault = null;
  locked = false;
  for (const k of [KEY, KEY_API, KEY_CONNECT, KEY_VAULT]) { set('localStorage', k, null); set('sessionStorage', k, null); }
}

/** Asks the browser not to clear this data when space runs low. It may say no; a backup is the sure way. */
export function askToKeep() {
  if (hasData() || locked || vault) globalThis.navigator?.storage?.persist?.().catch(() => {});
}
