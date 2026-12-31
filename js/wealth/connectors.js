// Wealth Ally connectors: where holdings come from.
//  - Account Aggregator (RBI's consent-based data sharing; Finvu, OneMoney and others), through
//    techswitch.in's FIU gateway when it is set up (see aa.js)
//  - CAMS / KFintech CAS and NSDL / CDSL e-CAS PDFs, read on this device
//  - crypto exchanges (CoinDCX, CoinSwitch, WazirX) with read-only API keys (see crypto.js)
//  - live prices: mutual fund NAVs from AMFI, crypto prices from CoinDCX or WazirX
import { el, toast } from '../ui.js';
import { money } from '../format.js';
import { pdfLines } from '../importer.js';
import { parseHoldings, KIND_LABEL } from '../engines/holdings-import.js';
import { merge, TYPES, TYPE_ORDER } from '../engines/wealth.js';
import { isNative } from '../native.js';
import { aaCard } from './aa.js';
import { cryptoCard } from './crypto.js';
import { kiteCard } from './kite.js';

export const SOURCES = {
  manual: { label: 'Added by you' },
  cas: { label: 'CAMS/KFintech statement' },
  ecas: { label: 'NSDL/CDSL statement' },
  aa: { label: 'Account Aggregator' },
  kite: { label: 'Zerodha' },
  ai: { label: 'Read by Claude' },
  coindcx: { label: 'CoinDCX' },
  coinswitch: { label: 'CoinSwitch' },
  wazirx: { label: 'WazirX' },
};

/** The API on techswitch.in (the phone apps call it by full address). */
export const apiBase = () => (isNative() ? 'https://wealthily.techswitch.in/api/' : new URL('api/', new URL('./', location.href)).href);

export async function api(path, { method = 'GET', body, timeout = 30000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(apiBase() + path, { method, signal: ctrl.signal, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 200) }; }
    if (!res.ok) throw Object.assign(new Error(data.error || `The server answered ${res.status}`), { status: res.status, data });
    return data;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('The server took too long to answer. Try again.');
    if (e instanceof TypeError) throw new Error('Could not reach techswitch.in. Check your connection.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

const askPassword = async (again) => window.prompt(again
  ? 'Wrong password. Try again:'
  : 'This statement is password-protected. Enter its password (it stays on this device).\n\nCAMS/KFintech: the password you chose when requesting it.\nNSDL/CDSL: usually your PAN in capitals.');

export function connectorsPanel(ctx) {
  return el('div', { class: 'connectors' }, [
    aaCard(ctx),
    statementCard(ctx, {
      title: 'Mutual funds (CAMS / KFintech CAS)',
      body: 'One statement lists every mutual fund folio across all fund houses, with units, NAV, cost and value.',
      how: [
        ['Request a detailed CAS from CAMS', 'https://www.camsonline.com/Investors/Statements/Consolidated-Account-Statement'],
        ['or from MF Central', 'https://app.mfcentral.com/investor/signin'],
      ],
      tip: 'Choose “Detailed”, a period ending today, and a password you will remember. It arrives by email in a few minutes.',
      source: 'cas',
    }),
    statementCard(ctx, {
      title: 'Stocks, ETFs & bonds (NSDL / CDSL e-CAS)',
      body: 'The monthly depository statement lists the shares, ETFs, bonds and SGBs in all your demat accounts, from every broker.',
      how: [
        ['NSDL e-CAS', 'https://nsdlcas.nsdl.com/'],
        ['CDSL e-CAS', 'https://www.cdslindia.com/CAS/LoginCAS.aspx'],
      ],
      tip: 'It is emailed every month you have a transaction (otherwise every six months). The password is usually your PAN in capitals.',
      source: 'ecas',
    }),
    kiteCard(ctx),
    cryptoCard(ctx),
    el('section', { class: 'connector' }, [
      el('h3', {}, 'NPS, EPF, PPF, Sukanya Samriddhi, deposits & cash'),
      el('p', { class: 'muted small' }, 'These schemes have no open API yet (NPS comes through the Account Aggregator when your CRA shares it). Add each balance from its passbook or statement; Wealth Ally works out what it will be worth at maturity.'),
      el('ul', { class: 'links small' }, [
        ['EPF passbook (EPFO)', 'https://passbook.epfindia.gov.in/'],
        ['NPS statement (Protean CRA)', 'https://cra-nsdl.com/CRA/'],
        ['NPS statement (KFintech CRA)', 'https://cra.karvy.com/'],
        ['PPF & SSY: your bank or India Post', 'https://www.indiapost.gov.in/Financial/Pages/Content/Post-Office-Saving-Schemes.aspx'],
      ].map(([t, href]) => el('li', {}, el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, `${t} ↗`)))),
      el('div', { class: 'row-gap' }, ['nps', 'epf', 'ppf', 'ssy', 'fd', 'cash'].map((t) => el('button', { type: 'button', class: 'btn small ghost', onclick: async () => (await import('./page.js')).editHolding({ type: t }, ctx.rebuild) }, `+ ${TYPES[t].label}`))),
    ]),
  ]);
}

function statementCard(ctx, { title, body, how, tip, source }) {
  const input = el('input', { type: 'file', accept: 'application/pdf,.pdf', hidden: true });
  const status = el('p', { class: 'muted small', 'aria-live': 'polite' });
  const last = ctx.wealth().connections?.[source];
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    status.textContent = `Reading ${file.name}…`;
    try {
      const lines = await pdfLines(new Uint8Array(await file.arrayBuffer()), askPassword);
      const read = parseHoldings(lines);
      if (!read.holdings.length) throw new Error(read.kind ? `This looks like a ${KIND_LABEL[read.kind]}, but no holdings with a balance were found in it.` : 'No holdings found. Use the CAMS/KFintech CAS or the NSDL/CDSL e-CAS PDF.');
      status.textContent = '';
      reviewHoldings(ctx, read, read.kind === 'mf' ? 'cas' : source === 'cas' && read.kind !== 'mf' ? 'ecas' : source, file.name);
    } catch (e) {
      status.textContent = e.message;
    }
  });
  return el('section', { class: 'connector' }, [
    el('h3', {}, title),
    el('p', { class: 'muted small' }, body),
    el('ul', { class: 'links small' }, how.map(([t, href]) => el('li', {}, el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, `${t} ↗`)))),
    el('p', { class: 'hint' }, tip),
    el('div', { class: 'row-gap' }, [el('button', { type: 'button', class: 'btn small', onclick: () => input.click() }, 'Import the PDF'), input]),
    last ? el('p', { class: 'muted small' }, `Last imported ${new Date(last.at).toLocaleDateString('en-IN')}: ${last.count} holding${last.count === 1 ? '' : 's'}${last.file ? ` from ${last.file}` : ''}.`) : null,
    status,
  ]);
}

/** Lets the user check what was read before it is saved: include or leave out, fix names, kinds and values. */
export function reviewHoldings(ctx, read, source, fileName) {
  const rows = read.holdings.map((h) => ({ ...h, include: true }));
  const total = el('strong');
  const recount = () => { total.textContent = money(rows.filter((r) => r.include).reduce((t, r) => t + (+r.value || 0), 0)); };
  const kinds = TYPE_ORDER.map((k) => [k, TYPES[k].label]);
  const tbody = el('tbody', {}, rows.map((r) => {
    const tr = el('tr', {}, [
      el('td', {}, el('input', { type: 'checkbox', checked: true, 'aria-label': 'Include', onchange: (e) => { r.include = e.target.checked; tr.classList.toggle('left-out', !r.include); recount(); } })),
      el('td', {}, [el('input', { type: 'text', value: r.name, 'aria-label': 'Name', oninput: (e) => { r.name = e.target.value; } }), el('div', { class: 'muted small' }, [r.isin, r.account].filter(Boolean).join(' · '))]),
      el('td', {}, (() => { const s = el('select', { 'aria-label': 'Kind', onchange: (e) => { r.type = e.target.value; } }, kinds.map(([v, t]) => el('option', { value: v }, t))); s.value = r.type; return s; })()),
      el('td', { class: 'num' }, (+r.units).toLocaleString('en-IN', { maximumFractionDigits: 4 })),
      el('td', { class: 'num' }, el('input', { type: 'text', inputmode: 'decimal', value: String(r.value), 'aria-label': 'Value', oninput: (e) => { r.value = +e.target.value.replace(/,/g, '') || 0; recount(); } })),
      el('td', { class: 'num' }, r.invested ? money(r.invested) : '—'),
    ]);
    return tr;
  }));
  recount();
  const dialog = el('dialog', { class: 'review', 'aria-labelledby': 'hold-title' }, [
    el('header', { class: 'review-head' }, [
      el('div', {}, [
        el('h2', { id: 'hold-title' }, `${rows.length} holding${rows.length === 1 ? '' : 's'} found`),
        el('p', { class: 'muted small' }, `${read.kind === 'aa' ? 'From your Account Aggregator' : read.kind === 'crypto' ? `From ${fileName}` : KIND_LABEL[read.kind] || 'Statement'}${read.asOf ? `, values as on ${new Date(read.asOf).toLocaleDateString('en-IN')}` : ''}. Untick anything you don’t want, and fix names or kinds. Holdings already brought in this way are updated, not duplicated.`),
      ]),
      el('button', { type: 'button', class: 'btn small ghost', onclick: () => dialog.close() }, 'Cancel'),
    ]),
    el('div', { class: 'review-tools' }, [el('span', {}, ['Total: ', total])]),
    el('div', { class: 'review-scroll' }, el('table', { class: 'review-table' }, [
      el('thead', {}, el('tr', {}, ['', 'Holding', 'Kind', 'Units', 'Value', 'Cost'].map((h) => el('th', { scope: 'col' }, h)))),
      tbody,
    ])),
    el('footer', { class: 'review-foot' }, [
      el('button', { type: 'button', class: 'btn', onclick: () => {
        const keep = rows.filter((r) => r.include).map(({ include, ...h }) => ({ ...h, key: [h.type, h.isin, h.account || ''].join('|') }));
        const w = structuredClone(ctx.wealth());
        const r = merge(w.holdings, keep, source);
        w.holdings = r.holdings;
        w.connections = { ...w.connections, [source]: { at: new Date().toISOString(), count: keep.length, file: fileName } };
        ctx.saveWealth(w);
        toast(`${r.added} added, ${r.updated} updated${r.gone ? `, ${r.gone} no longer in the statement` : ''}`);
        dialog.close();
        ctx.rebuild();
      } }, 'Save to Wealth Ally'),
    ]),
  ]);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

/** Latest NAVs for mutual funds (by ISIN, from AMFI) and prices for crypto. One failing doesn't hold up the other. */
export async function refreshPrices(w, save) {
  const funds = w.holdings.filter((h) => h.isin && (h.type === 'mf' || h.isin.startsWith('INF')) && +h.units > 0);
  const coins = w.holdings.filter((h) => h.type === 'crypto' && +h.units > 0 && h.details?.symbol);
  if (!funds.length && !coins.length) return { updated: 0, message: 'Prices refresh for mutual funds with an ISIN and for crypto with a coin symbol.' };
  const [a, b] = await Promise.allSettled([
    funds.length ? api(`nav?isin=${encodeURIComponent([...new Set(funds.map((h) => h.isin))].join(','))}`) : { navs: {} },
    coins.length ? api('crypto-prices') : { prices: {} },
  ]);
  const bad = [a, b].filter((r) => r.status === 'rejected');
  if (bad.length === (funds.length ? 1 : 0) + (coins.length ? 1 : 0)) throw bad[0].reason;
  const navs = a.value || { navs: {} };
  const crypto = b.value || { prices: {} };
  const next = structuredClone(w);
  let updated = 0;
  let failed = 0;
  for (const h of next.holdings) {
    if (h.isin && navs.navs?.[h.isin] && +h.units > 0) {
      const { nav, date } = navs.navs[h.isin];
      h.price = nav;
      h.value = Math.round(nav * +h.units * 100) / 100;
      h.asOf = date;
      updated++;
    } else if (h.isin && funds.includes(w.holdings.find((x) => x.id === h.id))) failed++;
    const sym = h.type === 'crypto' && h.details?.symbol?.toUpperCase();
    if (sym && crypto.prices?.[sym] && +h.units > 0) {
      h.price = crypto.prices[sym];
      h.value = Math.round(crypto.prices[sym] * +h.units * 100) / 100;
      h.asOf = new Date().toISOString().slice(0, 10);
      updated++;
    }
  }
  save(next);
  return { updated, failed, problem: bad[0] ? `${a.status === 'rejected' ? 'Fund' : 'Crypto'} prices didn’t come through: ${bad[0].reason.message}` : '' };
}
