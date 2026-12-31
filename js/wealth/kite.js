// Zerodha Kite Connect: shares, ETFs and SGBs held with Zerodha, and mutual funds bought on Coin, priced live.
// Kite Connect's "Personal" app is free. You create one at developers.kite.trade with the redirect URL
// https://wealthily.techswitch.in/?kite-return (the older techswitch.in/wealthily one forwards there), paste its API key and secret here once, and log in to
// Zerodha. Kite sends you back with a one-time request token; this device works out the checksum
// SHA-256(api_key + request_token + api_secret) itself, so the secret never leaves it. techswitch.in's
// relay only forwards the token exchange and the read-only holdings calls (shares and mutual funds), because Kite allows neither
// from a web page directly. The access token lasts until 6 am the next day and is kept on this device.
import { el, toast } from '../ui.js';
import * as store from '../store.js';
import { isNative } from '../native.js';
import { api } from './connectors.js';
import { merge } from '../engines/wealth.js';
import { typeOf } from '../engines/holdings-import.js';

export const KITE_REDIRECT = 'https://wealthily.techswitch.in/?kite-return';
const enc = new TextEncoder();
const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

const keys = () => store.connectorKeys().kite || {};
const setKeys = (patch, remember) => {
  store.setConnectorKey('kite', { ...keys(), ...patch }, remember);
};

/** A Kite access token expires at 6 am IST the day after it was issued. */
export function tokenValid(k, now = new Date()) {
  if (!k.accessToken || !k.tokenAt) return false;
  const issued = new Date(k.tokenAt);
  const expiry = new Date(issued.getTime() + 5.5 * 3600e3); // to IST wall clock
  expiry.setUTCHours(6, 0, 0, 0);
  if (expiry.getTime() - 5.5 * 3600e3 <= issued.getTime()) expiry.setUTCDate(expiry.getUTCDate() + 1);
  return now.getTime() < expiry.getTime() - 5.5 * 3600e3;
}

/** Kite's holdings → Wealth Ally holdings. */
export function kiteHoldings(rows, today = new Date().toISOString().slice(0, 10)) {
  return (rows || []).map((r) => {
    const units = (+r.quantity || 0) + (+r.t1_quantity || 0);
    const price = +r.last_price || +r.close_price || 0;
    const name = String(r.tradingsymbol || r.isin || '').replace(/-(EQ|BE|BZ|SM|ST|GB)$/i, '');
    const isin = String(r.isin || '');
    const type = isin.startsWith('INF') ? 'stock' : typeOf(isin, name);
    return {
      type, name, isin: isin || undefined, units, price,
      value: Math.round(units * price * 100) / 100,
      invested: Math.round(units * (+r.average_price || 0) * 100) / 100,
      institution: 'Zerodha', account: r.exchange || '', asOf: today,
      key: `kite|${isin || name}`,
    };
  }).filter((h) => h.units > 0 && h.value > 0);
}

async function relay(id, body) {
  const res = await api(`relay/${id}`, { method: 'POST', body });
  const data = res.data;
  if (res.status >= 400 || !data || data.status === 'error') {
    const err = new Error(`Zerodha refused the request (${res.status}): ${res.message || data?.message || 'log in again'}`);
    err.status = res.status;
    throw err;
  }
  return data.data;
}

/** Kite's mutual fund holdings (bought on Coin) → Wealth Ally holdings. */
export function kiteMfHoldings(rows, today = new Date().toISOString().slice(0, 10)) {
  return (rows || []).map((r) => {
    const units = (+r.quantity || 0);
    const price = +r.last_price || 0;
    const isin = String(r.tradingsymbol || r.isin || '');
    const date = /^\d{4}-\d{2}-\d{2}/.test(String(r.last_price_date || '')) ? String(r.last_price_date).slice(0, 10) : today;
    return {
      type: 'mf', name: String(r.fund || isin).trim(), isin: /^INF[A-Z0-9]{9}$/.test(isin) ? isin : undefined, units, price,
      value: Math.round(units * price * 100) / 100,
      invested: Math.round(units * (+r.average_price || 0) * 100) / 100,
      institution: 'Zerodha Coin', account: r.folio || '', asOf: date,
      key: `kite|mf|${isin}|${r.folio || ''}`,
    };
  }).filter((h) => h.units > 0 && h.value > 0);
}

const isMf = (h) => String(h.key || '').startsWith('kite|mf|');

async function sync(k) {
  const auth = { headers: { 'X-Kite-Version': '3', Authorization: `token ${k.apiKey}:${k.accessToken}` } };
  const [eq, mf] = await Promise.allSettled([relay('kite-holdings', auth), relay('kite-mf-holdings', auth)]);
  // An expired login fails both: send it up so the card logs in again.
  const auth403 = [eq, mf].find((x) => x.status === 'rejected' && x.reason?.status === 403);
  if (auth403 || (eq.status === 'rejected' && mf.status === 'rejected')) throw (auth403 || eq).reason;
  const w = structuredClone(store.getWealth());
  w.holdings = w.holdings || [];
  const mine = w.holdings.filter((h) => h.source === 'kite');
  // If one of the two calls failed, keep what that part had so it isn't marked as sold.
  const shares = eq.status === 'fulfilled' ? kiteHoldings(eq.value) : mine.filter((h) => !isMf(h) && !h.gone);
  const funds = mf.status === 'fulfilled' ? kiteMfHoldings(mf.value) : mine.filter((h) => isMf(h) && !h.gone);
  const holdings = [...shares, ...funds];
  const r = merge(w.holdings, holdings, 'kite');
  w.holdings = r.holdings;
  w.connections = { ...w.connections, kite: { at: new Date().toISOString(), count: holdings.length } };
  store.saveWealth(w);
  const parts = [`${shares.length} share${shares.length === 1 ? '' : 's'} & ETF${shares.length === 1 ? '' : 's'}`, `${funds.length} mutual fund${funds.length === 1 ? '' : 's'}`];
  const failed = eq.status === 'rejected' ? 'shares' : mf.status === 'rejected' ? 'mutual funds' : '';
  toast(`Zerodha: ${parts.join(', ')} (${r.added} new, ${r.updated} updated)${failed ? `. Couldn’t fetch ${failed} this time: ${(eq.status === 'rejected' ? eq : mf).reason.message}` : ''}`);
}

const rerender = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

/** Back from Kite's login with ?kite-return&request_token=…&status=success. */
export async function handleReturn() {
  const q = new URLSearchParams(location.search);
  if (!q.has('kite-return')) return;
  history.replaceState(null, '', `${location.pathname}#/wealth`);
  const token = q.get('request_token');
  const k = keys();
  if (q.get('status') !== 'success' || !token) { toast('Zerodha login was cancelled.'); return; }
  if (!k.apiKey || !k.apiSecret) { toast('The Kite API key isn’t saved on this device. Add it under Connect accounts and try again.'); return; }
  try {
    const checksum = await sha256(k.apiKey + token + k.apiSecret);
    const s = await relay('kite-session', { headers: { 'X-Kite-Version': '3' }, body: `api_key=${k.apiKey}&request_token=${token}&checksum=${checksum}` });
    setKeys({ accessToken: s.access_token, tokenAt: new Date().toISOString(), user: s.user_id }, k.remember !== false);
    await sync(keys());
  } catch (e) {
    toast(e.message);
  }
  rerender();
}

async function login(apiKey) {
  await store.flush(); // the keys must be saved before the page goes
  location.assign(`https://kite.zerodha.com/connect/login?v=3&api_key=${encodeURIComponent(apiKey)}`);
}

export function kiteCard(ctx) {
  const k = keys();
  const status = el('p', { class: 'small', 'aria-live': 'polite' });
  const keyIn = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'API key', value: k.apiKey || '' });
  const secretIn = el('input', { type: 'password', autocomplete: 'off', placeholder: k.apiSecret ? 'Saved on this device' : 'API secret' });
  const remember = el('input', { type: 'checkbox', checked: k.remember !== false });
  const conn = ctx.wealth().connections?.kite;

  async function refresh() {
    const cur = keys();
    if (!tokenValid(cur)) { status.textContent = 'Logging in to Zerodha…'; login(cur.apiKey); return; }
    status.textContent = 'Fetching holdings from Zerodha…';
    try {
      await sync(cur);
      status.textContent = '';
      ctx.rebuild();
    } catch (e) {
      if (e.status === 403) { setKeys({ accessToken: null }); login(cur.apiKey); return; }
      status.textContent = e.message;
    }
  }

  function connect(e) {
    e.preventDefault();
    const apiKey = keyIn.value.trim();
    const apiSecret = secretIn.value.trim() || k.apiSecret;
    if (!/^[a-z0-9]{6,64}$/.test(apiKey) || !apiSecret) { status.textContent = 'Paste the API key and the API secret of your Kite Connect app.'; return; }
    setKeys({ apiKey, apiSecret, remember: remember.checked, accessToken: apiKey === k.apiKey ? k.accessToken : null }, remember.checked);
    if (tokenValid(keys())) refresh();
    else { status.textContent = 'Opening Zerodha to log in…'; login(apiKey); }
  }

  const native = isNative();
  return el('section', { class: 'connector' }, [
    el('h3', {}, 'Stocks, ETFs & mutual funds with Zerodha (Kite Connect)'),
    el('p', { class: 'muted small' }, 'Shares, ETFs and SGBs in your Zerodha demat, and mutual funds bought on Coin, with average cost and latest price. Kite Connect’s Personal plan is free. The API secret stays on this device; techswitch.in only forwards the login exchange and the read-only holdings calls. For other brokers, import the NSDL/CDSL e-CAS above.'),
    native
      ? el('p', { class: 'callout small' }, 'Zerodha sends you back to a web page after login, so connect it at wealthily.techswitch.in in a browser. A backup from there brings the holdings into this app.')
      : null,
    k.apiKey && !native ? el('div', { class: 'status-line small' }, [
      el('span', { class: 'chip' }, k.user ? `Zerodha ${k.user}` : 'Zerodha'),
      conn?.at ? el('span', { class: 'muted' }, `updated ${new Date(conn.at).toLocaleString('en-IN')}`) : null,
      el('button', { type: 'button', class: 'btn small', onclick: refresh }, tokenValid(k) ? 'Refresh' : 'Log in & refresh'),
      el('button', { type: 'button', class: 'btn small ghost', onclick: () => { store.setConnectorKey('kite', null); toast('Kite keys removed from this device'); ctx.rebuild(); } }, 'Forget keys'),
    ]) : null,
    native ? null : el('details', { open: !k.apiKey }, [
      el('summary', { class: 'small' }, k.apiKey ? 'Change the Kite app' : 'Set up (once)'),
      el('ol', { class: 'small' }, [
        el('li', {}, ['Sign in at ', el('a', { href: 'https://developers.kite.trade/apps', target: '_blank', rel: 'noopener noreferrer' }, 'developers.kite.trade ↗'), ' and create a Personal app.']),
        el('li', {}, ['Set its Redirect URL to ', el('code', {}, KITE_REDIRECT), '. An app you set up earlier with the techswitch.in/wealthily address keeps working.']),
        el('li', {}, 'Paste the app’s API key and secret here and log in.'),
      ]),
      el('form', { onsubmit: connect }, [
        el('label', { class: 'ctl' }, [el('span', {}, 'API key'), keyIn]),
        el('label', { class: 'ctl' }, [el('span', {}, 'API secret'), secretIn]),
        el('label', { class: 'check small' }, [remember, ' Remember on this device']),
        el('div', { class: 'row-gap' }, [el('button', { type: 'submit', class: 'btn small' }, 'Log in to Zerodha')]),
      ]),
    ]),
    status,
  ].filter(Boolean));
}
