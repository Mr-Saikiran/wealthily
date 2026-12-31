// The app lock's screens: the passcode page at start, the card in Settings, and locking when left alone.
import { el, card, field, toast } from './ui.js';
import * as store from './store.js';
import { available } from './vault.js';

const MIN = 8;
const IDLE = 15 * 60000;   // open but untouched
const HIDDEN = 5 * 60000;  // in the background

const passField = (label, autocomplete) => {
  const input = el('input', { type: 'password', autocomplete, required: true, minlength: autocomplete === 'new-password' ? MIN : null });
  return { input, node: field(label, input) };
};

/** Fills the page with the passcode form and resolves once the data is open. */
export function askPasscode() {
  return new Promise((resolve) => {
    const main = document.getElementById('main');
    const pass = passField('Passcode', 'current-password');
    const status = el('p', { class: 'small', role: 'alert' });
    const btn = el('button', { type: 'submit', class: 'btn' }, 'Unlock');
    let misses = 0;
    document.documentElement.classList.add('is-locked');
    const open = () => { document.documentElement.classList.remove('is-locked'); main.replaceChildren(); resolve(); };
    main.replaceChildren(el('form', { class: 'card lock-screen', onsubmit: async (e) => {
      e.preventDefault();
      btn.disabled = true;
      status.textContent = 'Checking…';
      try {
        await store.unlock(pass.input.value);
        open();
      } catch (err) {
        misses++;
        if (misses > 3) await new Promise((r) => setTimeout(r, Math.min(30000, 1000 * 2 ** (misses - 3))));
        status.textContent = err.message;
        btn.disabled = false;
        pass.input.select();
      }
    } }, [
      el('h1', {}, 'Wealthily is locked'),
      el('p', { class: 'muted' }, 'Enter your passcode to open the data saved on this device.'),
      pass.node, status,
      el('div', { class: 'btn-row' }, [btn]),
      el('details', { class: 'small' }, [
        el('summary', {}, 'Forgot the passcode?'),
        el('p', { class: 'muted' }, 'Nobody can recover it, and the data can’t be opened without it. You can erase everything here and restore a backup file.'),
        el('button', { type: 'button', class: 'btn danger small', onclick: () => { if (confirm('Erase all Wealthily data and keys on this device? This can’t be undone.')) { store.eraseAll(); open(); } } }, 'Erase and start again'),
      ]),
    ]));
    pass.input.focus();
  });
}

/** Locks when the app is left in the background or untouched. */
export function autoLock() {
  let timer;
  let hiddenAt = 0;
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => { if (store.hasLock()) store.lockNow(); }, document.hidden ? HIDDEN : IDLE); };
  for (const ev of ['pointerdown', 'keydown', 'scroll']) addEventListener(ev, arm, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > HIDDEN && store.hasLock()) { store.lockNow(); return; }
    arm();
  });
  arm();
}

/** Settings → App lock. */
export function lockCard(redraw) {
  if (!available()) return null;
  const on = store.hasLock();
  const status = el('p', { class: 'small', role: 'alert' });
  const now = passField('Current passcode', 'current-password');
  const next = passField(on ? 'New passcode' : 'Passcode', 'new-password');
  const again = passField('Type it again', 'new-password');
  const busy = async (form, work, done) => {
    const btns = [...form.querySelectorAll('button')];
    btns.forEach((b) => { b.disabled = true; });
    status.textContent = 'Working…';
    try { await work(); toast(done); redraw(); } catch (e) { status.textContent = e.message; btns.forEach((b) => { b.disabled = false; }); }
  };
  const turnOn = (e) => {
    e.preventDefault();
    if (next.input.value.length < MIN) { status.textContent = `Use at least ${MIN} characters.`; return; }
    if (next.input.value !== again.input.value) { status.textContent = 'The two passcodes are different.'; return; }
    busy(e.target, () => store.setPasscode(next.input.value), on ? 'Passcode changed' : 'App lock is on');
  };
  return card('App lock', on ? [
    el('p', { class: 'muted small' }, 'On. Everything saved on this device, API keys included, is encrypted with your passcode. Wealthily locks after 5 minutes in the background or 15 minutes untouched.'),
    el('div', { class: 'btn-row' }, [el('button', { type: 'button', class: 'btn', onclick: () => store.lockNow() }, 'Lock now')]),
    el('details', {}, [el('summary', { class: 'small' }, 'Change the passcode'), el('form', { onsubmit: turnOn }, [next.node, again.node, el('button', { type: 'submit', class: 'btn small' }, 'Change passcode')])]),
    el('details', {}, [el('summary', { class: 'small' }, 'Turn the lock off'), el('form', { onsubmit: (e) => { e.preventDefault(); busy(e.target, () => store.removePasscode(now.input.value), 'App lock is off'); } }, [now.node, el('button', { type: 'submit', class: 'btn danger small' }, 'Turn off')])]),
    status,
  ] : [
    el('p', { class: 'muted small' }, 'Encrypts your data, your Anthropic key and your exchange keys on this device with a passcode you choose, and asks for it each time you open Wealthily.'),
    el('form', { onsubmit: turnOn }, [next.node, again.node,
      el('p', { class: 'hint' }, `At least ${MIN} characters. A few words are far stronger than digits. If you forget it, the data can’t be recovered, so export a backup first.`),
      el('button', { type: 'submit', class: 'btn small' }, 'Turn on the lock')]),
    status,
  ]);
}
