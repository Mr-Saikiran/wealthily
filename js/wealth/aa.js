// Account Aggregator: RBI's consent-based way to share bank, deposit, mutual fund, demat, NPS and
// insurance data. You approve a consent in your AA app (Finvu, OneMoney, …); techswitch.in's gateway,
// acting for a registered Financial Information User, then fetches the data and passes it straight
// back to this device. Nothing is stored on the server.
//
// The gateway's API (src/wealthily/aa.js in techswitch-website) is provider-neutral:
//   GET  aa/status                → { configured, provider, sandbox, aas: [{ id, name }] , fiTypes: [...] }
//   POST aa/consents              → { id, url }        body { mobile, aa, fiTypes, months, redirect }
//   GET  aa/consents/:id          → { status }         PENDING | ACTIVE | REJECTED | REVOKED | EXPIRED | PAUSED
//   POST aa/sessions              → { id }             body { consentId, months }
//   GET  aa/sessions/:id          → { status, holdings, debts, accounts }   status PENDING | COMPLETED | PARTIAL | FAILED
import { el, toast } from '../ui.js';
import { isNative, openExternal } from '../native.js';
import { api } from './connectors.js';

const FI_LABELS = {
  DEPOSIT: 'Savings & current accounts',
  TERM_DEPOSIT: 'Fixed deposits',
  RECURRING_DEPOSIT: 'Recurring deposits',
  MUTUAL_FUNDS: 'Mutual funds (CAMS, KFintech)',
  EQUITIES: 'Shares (CDSL, NSDL)',
  ETF: 'ETFs',
  NPS: 'NPS',
  INSURANCE_POLICIES: 'Insurance policies',
  GOVT_SECURITIES: 'Government securities',
  SIP: 'SIPs',
};
const DEFAULT_FI = ['DEPOSIT', 'TERM_DEPOSIT', 'RECURRING_DEPOSIT', 'MUTUAL_FUNDS', 'EQUITIES', 'ETF', 'NPS'];

let statusCache = null;
const getStatus = async () => (statusCache ??= api('aa/status').catch(() => ({ configured: false, unreachable: true })));

/** The return from the AA app lands on ?aa-return; remember it and carry on on the Wealth Ally page. */
export function handleReturn() {
  const q = new URLSearchParams(location.search);
  if (!q.has('aa-return')) return;
  const ok = q.get('success');
  history.replaceState(null, '', `${location.pathname}#/wealth`);
  if (ok === 'false') toast('The consent was not approved.');
}

export function aaCard(ctx) {
  const box = el('section', { class: 'connector connector-aa' }, [
    el('h3', {}, 'Banks, deposits, mutual funds, shares & NPS (Account Aggregator)'),
    el('p', { class: 'muted small' }, 'Approve one consent in Finvu or another RBI-licensed Account Aggregator, and balances, deposits, fund units, demat holdings and NPS come in from every bank and depository that has joined. You choose what to share and for how long, and can revoke it in the AA app at any time.'),
  ]);
  const body = el('div', { class: 'aa-body' }, el('p', { class: 'muted small' }, 'Checking the Account Aggregator gateway…'));
  box.append(body);
  getStatus().then((s) => body.replaceChildren(...(s.configured ? connectForm(ctx, s) : notReady(s)).filter(Boolean)));
  return box;
}

function notReady(s) {
  return [
    el('p', { class: 'callout small' }, [
      el('strong', {}, s.unreachable ? 'The gateway can’t be reached right now. ' : 'Not switched on yet. '),
      'Fetching Account Aggregator data needs a Financial Information User registered with RBI, SEBI, IRDAI or PFRDA (as Fold and INDmoney are), or a licensed partner such as Setu, whose keys live on the server. Once they are added, this card turns into a “Connect with Finvu” button. Until then, import your CAS statements below: they cover the same mutual funds and demat holdings.',
    ]),
    el('details', { class: 'small' }, [
      el('summary', {}, 'What it would bring in'),
      el('ul', {}, Object.values(FI_LABELS).slice(0, 8).map((t) => el('li', {}, t))),
      el('p', { class: 'muted' }, 'EPF, PPF and Sukanya Samriddhi are not shared through Account Aggregators yet, so those stay manual.'),
    ]),
  ];
}

function connectForm(ctx, s) {
  const w = ctx.wealth();
  const conn = w.connections?.aa || {};
  const status = el('p', { class: 'small', 'aria-live': 'polite' });
  const mobile = el('input', { type: 'tel', inputmode: 'numeric', autocomplete: 'tel-national', placeholder: '10-digit mobile number', maxlength: 10, value: conn.mobile || '' });
  const aaSel = el('select', { 'aria-label': 'Account Aggregator' }, (s.aas || [{ id: 'finvu', name: 'Finvu' }]).map((a) => el('option', { value: a.id }, a.name)));
  aaSel.value = conn.aa || (s.aas || []).find((a) => a.id === 'finvu')?.id || aaSel.value;
  const offered = s.fiTypes?.length ? s.fiTypes : DEFAULT_FI;
  const chosen = new Set((conn.fiTypes || DEFAULT_FI).filter((t) => offered.includes(t)));
  const boxes = el('div', { class: 'fi-types' }, offered.filter((t) => FI_LABELS[t]).map((t) => el('label', { class: 'check' }, [
    el('input', { type: 'checkbox', checked: chosen.has(t), onchange: (e) => { if (e.target.checked) chosen.add(t); else chosen.delete(t); } }), ` ${FI_LABELS[t]}`,
  ])));

  const save = (patch) => {
    const cur = structuredClone(ctx.wealth());
    cur.connections = { ...cur.connections, aa: { ...(cur.connections?.aa || {}), ...patch } };
    ctx.saveWealth(cur);
  };

  async function connect() {
    const m = mobile.value.replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(m)) { status.textContent = 'Enter the 10-digit mobile number registered with your bank and AA app.'; return; }
    if (!chosen.size) { status.textContent = 'Choose at least one kind of account.'; return; }
    status.textContent = 'Creating the consent request…';
    try {
      const redirect = isNative() ? 'https://wealthily.techswitch.in/?aa-return' : `${location.origin}${location.pathname}?aa-return`;
      const c = await api('aa/consents', { method: 'POST', body: { mobile: m, aa: aaSel.value, fiTypes: [...chosen], months: 12, redirect } });
      save({ mobile: m, aa: aaSel.value, fiTypes: [...chosen], consentId: c.id, consentStatus: 'PENDING', requestedAt: new Date().toISOString() });
      status.textContent = 'Opening your Account Aggregator to approve…';
      if (isNative()) { openExternal(c.url); poll(); }
      else { await store.flush(); location.assign(c.url); }
    } catch (e) {
      status.textContent = e.message;
    }
  }

  // After approval: wait for the consent to turn ACTIVE, then fetch.
  let polling = false;
  async function poll() {
    if (polling) return;
    polling = true;
    const id = ctx.wealth().connections?.aa?.consentId;
    for (let i = 0; i < 40 && id; i++) {
      try {
        const c = await api(`aa/consents/${encodeURIComponent(id)}`);
        save({ consentStatus: c.status });
        if (c.status === 'ACTIVE') { polling = false; return fetchData(); }
        if (['REJECTED', 'REVOKED', 'EXPIRED', 'PAUSED'].includes(c.status)) { status.textContent = `The consent is ${c.status.toLowerCase()}. Start again to share.`; break; }
        status.textContent = 'Waiting for you to approve in the AA app…';
      } catch (e) {
        status.textContent = e.message;
        break;
      }
      await new Promise((r) => setTimeout(r, 3000));
    }
    polling = false;
  }

  async function fetchData() {
    const id = ctx.wealth().connections?.aa?.consentId;
    if (!id) return;
    status.textContent = 'Fetching your accounts…';
    try {
      const sess = await api('aa/sessions', { method: 'POST', body: { consentId: id, months: 6 } });
      for (let i = 0; i < 30; i++) {
        const r = await api(`aa/sessions/${encodeURIComponent(sess.id)}`, { timeout: 45000 });
        if (r.status === 'COMPLETED' || r.status === 'PARTIAL') {
          save({ lastFetch: new Date().toISOString(), accounts: (r.accounts || []).length });
          status.textContent = r.status === 'PARTIAL' ? 'Some banks or depositories did not answer; showing what came in.' : '';
          const { reviewHoldings } = await import('./connectors.js');
          if (!r.holdings?.length) { status.textContent = 'No accounts were shared. Check the accounts linked in your AA app.'; return; }
          reviewHoldings(ctx, { kind: 'aa', holdings: r.holdings, asOf: new Date().toISOString().slice(0, 10) }, 'aa', 'Account Aggregator');
          return;
        }
        if (r.status === 'FAILED' || r.status === 'EXPIRED') throw new Error('The banks did not send data this time. Try again in a few minutes.');
        await new Promise((res) => setTimeout(res, 3000));
      }
      throw new Error('The data is taking long to arrive. Try “Fetch again” in a minute.');
    } catch (e) {
      status.textContent = e.message;
    }
  }

  const active = conn.consentStatus === 'ACTIVE';
  const pending = conn.consentId && conn.consentStatus === 'PENDING';
  if (pending) queueMicrotask(poll);
  return [
    s.sandbox ? el('p', { class: 'callout small' }, 'Sandbox mode: this gateway uses the provider’s test banks and sample data, not real accounts.') : null,
    active ? el('p', { class: 'status-line small' }, [
      el('span', { class: 'chip' }, `Connected via ${(s.aas || []).find((a) => a.id === conn.aa)?.name || conn.aa}`),
      conn.lastFetch ? el('span', { class: 'muted' }, `Last fetched ${new Date(conn.lastFetch).toLocaleString('en-IN')}`) : null,
    ]) : null,
    active ? el('div', { class: 'row-gap' }, [
      el('button', { type: 'button', class: 'btn small', onclick: fetchData }, 'Fetch again'),
      el('button', { type: 'button', class: 'btn small ghost', onclick: () => { save({ consentId: null, consentStatus: null }); ctx.rebuild(); } }, 'Use a new consent'),
    ]) : el('form', { onsubmit: (e) => { e.preventDefault(); connect(); } }, [
      el('label', { class: 'ctl' }, [el('span', {}, 'Mobile number'), mobile]),
      el('label', { class: 'ctl' }, [el('span', {}, 'Account Aggregator'), aaSel]),
      el('fieldset', { class: 'plain' }, [el('legend', { class: 'small' }, 'Share'), boxes]),
      el('div', { class: 'row-gap' }, [
        el('button', { type: 'submit', class: 'btn small' }, pending ? 'Start again' : `Connect with ${aaSel.selectedOptions[0]?.textContent || 'Finvu'}`),
        pending ? el('button', { type: 'button', class: 'btn small ghost', onclick: poll }, 'I’ve approved it') : null,
      ]),
      el('p', { class: 'hint' }, 'Read-only, for 12 months, refreshed when you ask. Wealthily keeps what comes back on this device only.'),
    ]),
    status,
  ];
}
