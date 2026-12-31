// Wealthily moved from techswitch.in/wealthily to wealthily.techswitch.in on 31 December 2026. A browser
// keeps saved data per address, so the first visit here asks a small page at the old address
// (techswitch.in/wealthily-move) for it, through a hidden frame. The data passes between the two pages
// inside the browser and is never sent over the network. The old page answers this address only.
const OLD = 'https://techswitch.in';
const HERE = 'wealthily.techswitch.in';
const FLAG = 'wealthily:moved';
const NAMES = ['v1', 'apikey', 'connectors', 'theme'];

const hasContent = (text) => {
  try { const s = JSON.parse(text); return !!(s.profile || s.wealth || Object.keys(s.tools || {}).length); } catch { return false; }
};

/** What to save here, given both sides: { write: {key: value}, conflict: true when both hold real data }. */
export function plan(old, here) {
  const from = (name) => old[`wealthily:${name}`] ?? old[`finadvizor:${name}`] ?? null;
  const write = {};
  for (const name of NAMES) {
    const key = `wealthily:${name}`;
    const value = from(name);
    if (value === null || name === 'v1') continue;
    if (here[key] == null) write[key] = value;
  }
  if (old.mode && here.mode == null) write.mode = old.mode;
  const data = from('v1');
  const conflict = hasContent(data) && (hasContent(here['wealthily:v1']) || here['wealthily:vault'] != null);
  if (data !== null && !conflict && (hasContent(data) || here['wealthily:v1'] == null)) write['wealthily:v1'] = data;
  // With the lock already on here, keys must not be written in plain form beside the vault.
  if (here['wealthily:vault'] != null) for (const k of ['wealthily:apikey', 'wealthily:connectors', 'wealthily:v1']) delete write[k];
  return { write, conflict, data };
}

/** Returns true when something was brought over. */
export async function bringOver() {
  try {
    if (location.hostname !== HERE || window.top !== window || localStorage.getItem(FLAG)) return false;
  } catch { return false; }
  const frame = document.createElement('iframe');
  frame.src = `${OLD}/wealthily-move`;
  frame.hidden = true;
  frame.title = 'Bringing over saved data';
  const ask = (type) => new Promise((resolve) => {
    const timer = setTimeout(() => done(null), 5000);
    const done = (v) => { clearTimeout(timer); removeEventListener('message', hear); resolve(v); };
    const hear = (e) => { if (e.origin === OLD && e.source === frame.contentWindow && e.data?.type === `${type}:reply`) done(e.data); };
    addEventListener('message', hear);
    frame.contentWindow.postMessage({ type }, OLD);
  });
  try {
    const loaded = new Promise((resolve) => { frame.onload = () => resolve(true); setTimeout(() => resolve(false), 5000); });
    document.body.append(frame);
    if (!(await loaded)) return false;
    const answer = await ask('wealthily-move:get');
    if (!answer) return false; // offline or blocked: try again next time
    const here = Object.fromEntries(['wealthily:v1', 'wealthily:vault', 'wealthily:apikey', 'wealthily:connectors', 'wealthily:theme', 'mode'].map((k) => [k, localStorage.getItem(k)]));
    const { write, conflict, data } = plan(answer.items || {}, here);
    let keepOld = here['wealthily:vault'] != null; // its keys were not brought over
    if (conflict) {
      const replace = here['wealthily:vault'] == null
        && confirm('Wealthily has moved to a new address, and this browser still holds data you saved at the old one (techswitch.in/wealthily).\n\nYou also have data here. Replace what is here with the older data?\n\nCancel keeps what is here.');
      if (replace) write['wealthily:v1'] = data;
      else keepOld = true;
    }
    for (const [k, v] of Object.entries(write)) localStorage.setItem(k, v);
    if (Object.entries(write).some(([k, v]) => localStorage.getItem(k) !== v)) return false;
    localStorage.setItem(FLAG, new Date().toISOString());
    // Saved here and read back: remove the old copy, which may hold API keys.
    if (!keepOld) await ask('wealthily-move:done');
    return Object.keys(write).length > 0;
  } catch {
    return false;
  } finally {
    frame.remove();
  }
}
