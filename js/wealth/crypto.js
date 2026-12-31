// Crypto exchanges: read-only API keys from CoinDCX, CoinSwitch and WazirX.
// Each request is signed here, on the device, with the key's secret; only the public API key and the
// signature go out. The exchanges don't allow web pages to call them directly, so the signed request is
// passed through techswitch.in's relay (api/relay/<exchange>), which can reach only each exchange's
// balance endpoint and forwards nothing else. The secret never leaves this device.
import { el, toast } from '../ui.js';
import * as store from '../store.js';
import { api } from './connectors.js';
import { merge } from '../engines/wealth.js';
import { canFetch, nativeFetch } from '../native.js';

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (h) => new Uint8Array(h.match(/../g).map((b) => parseInt(b, 16)));

export async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

/** Ed25519 signature (hex) with a 32-byte private key given as 64 hex characters (CoinSwitch's format). */
export async function ed25519Hex(secretHex, message) {
  const seed = unhex(secretHex.trim().slice(0, 64));
  // WebCrypto imports Ed25519 private keys as PKCS #8: a fixed DER prefix + the 32-byte seed.
  const pkcs8 = new Uint8Array([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20, ...seed]);
  const key = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, false, ['sign']);
  return hex(await crypto.subtle.sign('Ed25519', key, enc.encode(message)));
}

// What each exchange needs, how to sign the balance request, and how to read the answer.
export const EXCHANGES = {
  coindcx: {
    name: 'CoinDCX',
    direct: { url: 'https://api.coindcx.com/exchange/v1/users/balances', method: 'POST' },
    keysUrl: 'https://coindcx.com/api-dashboard',
    help: 'CoinDCX → Profile → API Dashboard → Create API key. Leave trading off; reading balances needs no permission beyond the key itself. Don’t bind it to an IP address.',
    async sign({ key, secret }) {
      const body = JSON.stringify({ timestamp: Date.now() });
      return { headers: { 'X-AUTH-APIKEY': key, 'X-AUTH-SIGNATURE': await hmacHex(secret, body) }, body };
    },
    // [{ currency: "BTC", balance: "0.01", locked_balance: "0" }]
    read: (data) => (Array.isArray(data) ? data : []).map((r) => ({ symbol: String(r.currency || '').toUpperCase(), qty: +r.balance + +(r.locked_balance || 0) })),
  },
  coinswitch: {
    name: 'CoinSwitch',
    keysUrl: 'https://coinswitch.co/pro/api-trading',
    help: 'CoinSwitch PRO → API trading → Generate API key. Copy the API key and the secret key (a long hex string).',
    async sign({ key, secret }) {
      const path = '/trade/api/v2/user/portfolio';
      const epoch = String(Date.now());
      return { headers: { 'X-AUTH-APIKEY': key, 'X-AUTH-SIGNATURE': await ed25519Hex(secret, `GET${path}${epoch}`), 'X-AUTH-EPOCH': epoch } };
    },
    // { data: [{ currency: "BTC", main_balance: "0.01", blocked_balance_order: "0", ... }] }
    read: (data) => (Array.isArray(data?.data) ? data.data : []).map((r) => ({ symbol: String(r.currency || '').toUpperCase(), qty: +(r.main_balance || 0) + +(r.blocked_balance_order || 0) + +(r.blocked_balance_withdraw || 0) + +(r.blocked_balance_stake || 0) + +(r.blocked_balance_vault || 0), value: +r.current_value || 0, invested: +r.invested_value || 0 })),
  },
  wazirx: {
    name: 'WazirX',
    keysUrl: 'https://wazirx.com/settings/keys',
    help: 'WazirX → Settings → API Key Management → Create a key with read-only (view) access.',
    async sign({ key, secret }) {
      const query = `recvWindow=20000&timestamp=${Date.now()}`;
      return { headers: { 'X-Api-Key': key }, query: `${query}&signature=${await hmacHex(secret, query)}` };
    },
    // [{ asset: "btc", free: "0.01", locked: "0" }]
    read: (data) => (Array.isArray(data) ? data : []).map((r) => ({ symbol: String(r.asset || '').toUpperCase(), qty: +r.free + +(r.locked || 0) })),
  },
};

/** Fetches balances from one exchange and turns them into Wealth Ally holdings, valued in INR. */
export async function fetchExchange(id, creds) {
  const ex = EXCHANGES[id];
  const signed = await ex.sign(creds);
  // CoinDCX's firewall turns away requests that come from a cloud server, so the phone apps, which can
  // call it from the phone itself, do that.
  const res = ex.direct && canFetch() ? await nativeFetch({ ...ex.direct, headers: { 'Content-Type': 'application/json', ...signed.headers }, data: signed.body })
    : await api(`relay/${id}`, { method: 'POST', body: signed, timeout: 30000 });
  if (res.blocked) throw new Error(`${ex.name}'s firewall turned away the request from techswitch.in's relay before checking your key, so the key may be fine. ${ex.direct ? 'The Wealthily phone app calls it straight from your phone and isn’t affected. Or' : 'Try again later, or'} add the coins by hand: their prices still refresh.`);
  if (res.status >= 400) throw new Error(`${ex.name} refused the request (${res.status}): ${res.message || 'check the API key and secret'}`);
  const rows = ex.read(res.data).filter((r) => r.symbol && r.qty > 0);
  const { prices } = await api('crypto-prices');
  const today = new Date().toISOString().slice(0, 10);
  return rows.map((r) => {
    const price = r.symbol === 'INR' ? 1 : prices[r.symbol] || (r.value && r.qty ? r.value / r.qty : 0);
    const value = Math.round((r.symbol === 'INR' ? r.qty : r.qty * price) * 100) / 100;
    return r.symbol === 'INR'
      ? { type: 'cash', name: `${ex.name} INR wallet`, institution: ex.name, value, asOf: today, key: `cash|${id}|INR` }
      : { type: 'crypto', name: r.symbol, institution: ex.name, units: r.qty, price, value, invested: r.invested || 0, asOf: today, key: `crypto|${id}|${r.symbol}`, details: { symbol: r.symbol, unpriced: !price } };
  }).filter((h) => h.value > 0.5 || h.details?.unpriced);
}

export function cryptoCard(ctx) {
  const keys = store.connectorKeys();
  const status = el('p', { class: 'small', 'aria-live': 'polite' });
  const exSel = el('select', { 'aria-label': 'Exchange' }, Object.entries(EXCHANGES).map(([id, x]) => el('option', { value: id }, x.name)));
  const keyIn = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'API key' });
  const secretIn = el('input', { type: 'password', autocomplete: 'off', placeholder: 'Secret key' });
  const remember = el('input', { type: 'checkbox', checked: true });
  const help = el('p', { class: 'hint' });
  const showHelp = () => {
    const x = EXCHANGES[exSel.value];
    help.replaceChildren(x.help, ' ', el('a', { href: x.keysUrl, target: '_blank', rel: 'noopener noreferrer' }, `Open ${x.name} ↗`));
  };
  exSel.addEventListener('change', showHelp);
  showHelp();

  async function sync(id, creds) {
    status.textContent = `Fetching balances from ${EXCHANGES[id].name}…`;
    const holdings = await fetchExchange(id, creds);
    const w = structuredClone(ctx.wealth());
    const r = merge(w.holdings, holdings, id);
    w.holdings = r.holdings;
    w.connections = { ...w.connections, [id]: { at: new Date().toISOString(), count: holdings.length } };
    ctx.saveWealth(w);
    toast(`${EXCHANGES[id].name}: ${holdings.length} balance${holdings.length === 1 ? '' : 's'} (${r.added} new, ${r.updated} updated)`);
    status.textContent = '';
    ctx.rebuild();
  }

  async function connect(e) {
    e.preventDefault();
    const id = exSel.value;
    const creds = { key: keyIn.value.trim(), secret: secretIn.value.trim() };
    if (!creds.key || !creds.secret) { status.textContent = 'Paste both the API key and the secret.'; return; }
    try {
      await sync(id, creds);
      store.setConnectorKey(id, creds, remember.checked);
    } catch (err) {
      status.textContent = /Ed25519|Unrecognized|not supported/i.test(err.message) ? 'This browser can’t sign CoinSwitch requests (it needs Ed25519 support). Update the browser or use the phone app.' : err.message;
    }
  }

  const linked = Object.keys(keys).filter((id) => EXCHANGES[id]);
  return el('section', { class: 'connector' }, [
    el('h3', {}, 'Crypto (CoinDCX, CoinSwitch, WazirX)'),
    el('p', { class: 'muted small' }, 'Use a read-only API key, with trading and withdrawals off. The secret stays on this device and signs each request here; only the key and the signature pass through techswitch.in to the exchange. An app lock (Settings) encrypts saved keys. Wallets and other exchanges can be added by hand as Crypto.'),
    linked.length ? el('ul', { class: 'linked' }, linked.map((id) => el('li', { class: 'status-line small' }, [
      el('span', { class: 'chip' }, EXCHANGES[id].name),
      ctx.wealth().connections?.[id]?.at ? el('span', { class: 'muted' }, `updated ${new Date(ctx.wealth().connections[id].at).toLocaleString('en-IN')}`) : null,
      el('button', { type: 'button', class: 'btn small', onclick: () => sync(id, store.connectorKeys()[id]).catch((err) => { status.textContent = err.message; }) }, 'Refresh'),
      el('button', { type: 'button', class: 'btn small ghost', onclick: () => { store.setConnectorKey(id, null); toast(`${EXCHANGES[id].name} key removed from this device`); ctx.rebuild(); } }, 'Forget key'),
    ]))) : null,
    el('form', { onsubmit: connect }, [
      el('label', { class: 'ctl' }, [el('span', {}, 'Exchange'), exSel]),
      el('label', { class: 'ctl' }, [el('span', {}, 'API key'), keyIn]),
      el('label', { class: 'ctl' }, [el('span', {}, 'Secret key'), secretIn]),
      help,
      el('label', { class: 'check small' }, [remember, ' Remember the key on this device']),
      el('div', { class: 'row-gap' }, [el('button', { type: 'submit', class: 'btn small' }, 'Connect')]),
    ]),
    status,
  ]);
}
