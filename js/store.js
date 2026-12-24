// Everything is saved in this browser only (localStorage). Nothing is sent anywhere
// except the prompt you choose to send to Claude with your own key.

const KEY = 'wealthily:v1';
const KEY_API = 'wealthily:apikey';

// The app was called FinAdvizor; its saves move to the new names once.
try {
  for (const name of ['v1', 'apikey', 'theme']) {
    for (const area of [localStorage, sessionStorage]) {
      const old = area.getItem(`finadvizor:${name}`);
      if (old !== null && area.getItem(`wealthily:${name}`) === null) area.setItem(`wealthily:${name}`, old);
      area.removeItem(`finadvizor:${name}`);
    }
  }
} catch { /* storage blocked */ }

const read = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
};
let state = read();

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

// Wealth Ally: holdings, debts and connections. Exchange API secrets are kept apart (see connectorKeys)
// so they never go into a backup file.
const NO_WEALTH = Object.freeze({ holdings: [], debts: [], connections: {} });
export const getWealth = () => state.wealth || NO_WEALTH;
export function saveWealth(data) {
  state.wealth = data;
  persist();
}
const KEY_CONNECT = 'wealthily:connectors';
export function connectorKeys() {
  try { return JSON.parse(localStorage.getItem(KEY_CONNECT) || sessionStorage.getItem(KEY_CONNECT) || '{}'); } catch { return {}; }
}
export function setConnectorKeys(keys, remember = true) {
  try {
    localStorage.removeItem(KEY_CONNECT);
    sessionStorage.removeItem(KEY_CONNECT);
    if (Object.keys(keys).length) (remember ? localStorage : sessionStorage).setItem(KEY_CONNECT, JSON.stringify(keys));
  } catch { /* blocked */ }
}

export const getAnswer = (id) => state.answers?.[id];
export function saveAnswer(id, answer) {
  (state.answers ??= {})[id] = answer;
  persist();
}

// The API key lives in its own entry; sessionStorage when the user doesn't want it remembered.
export function apiKey() {
  try { return localStorage.getItem(KEY_API) || sessionStorage.getItem(KEY_API) || ''; } catch { return ''; }
}
export function setApiKey(key, remember) {
  try {
    localStorage.removeItem(KEY_API);
    sessionStorage.removeItem(KEY_API);
    if (key) (remember ? localStorage : sessionStorage).setItem(KEY_API, key);
  } catch { /* storage blocked: key lasts for this page only */ }
}

export function exportAll() {
  return JSON.stringify({ app: 'wealthily', version: 3, exportedAt: new Date().toISOString(), profile: state.profile || null, wealth: state.wealth || null, tools: state.tools || {}, settings: { ...settings() }, answers: state.answers || {} }, null, 2);
}
export function importAll(json) {
  const data = JSON.parse(json);
  if (data?.app !== 'wealthily' && data?.app !== 'finadvizor') throw new Error('This file is not a Wealthily backup.');
  state = { profile: data.profile || undefined, wealth: data.wealth || undefined, tools: data.tools || {}, settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) }, answers: data.answers || {} };
  persist();
}
export function eraseAll() {
  state = {};
  try { localStorage.removeItem(KEY); } catch {}
  setApiKey('', false);
  setConnectorKeys({});
}

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* full or blocked: keep in memory */ }
}
