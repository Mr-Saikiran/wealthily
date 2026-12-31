// Wealth Ally: everything you own and owe, in one place. Pure functions, no DOM, no storage.
// A holding is { id, type, name, institution, value, invested, units, price, isin, asOf, source, details }.
// `value` is today's value in the user's currency; `details` holds what a type needs for its projection.

// Rates the projections start from. Each holding can carry its own rate in details.rate.
// Small-savings rates are set by the Government every quarter (unchanged for January–March 2027, notified
// 31 December 2026); EPF by EPFO every year (8.25% for 2025-26, the latest announced). "until" is the last
// day the quarterly rates are known for; after it, checks() says to look them up.
export const RATES = { ppf: 7.1, ssy: 8.2, epf: 8.25, nps: 10, fd: 7, asOf: 'January–March 2027', until: '2027-03-31' };

// Deposit insurance: DICGC covers this much per depositor per bank, interest included.
export const DICGC = 500000;

// Asset classes for the allocation view.
export const CLASSES = [
  { id: 'cash', label: 'Cash & bank' },
  { id: 'debt', label: 'Fixed income' },
  { id: 'equity', label: 'Equity' },
  { id: 'gold', label: 'Gold & silver' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'property', label: 'Property' },
  { id: 'other', label: 'Other' },
];

// What each kind of holding is. `cls` is its asset class (mutual funds and NPS are split further);
// `locked` means the money can't be taken out freely (lock-in, maturity or retirement).
export const TYPES = {
  bank: { label: 'Bank account', plural: 'Bank accounts', cls: 'cash', locked: false, hint: 'Savings or current account balance' },
  cash: { label: 'Cash reserve', plural: 'Cash reserves', cls: 'cash', locked: false, hint: 'Cash at home, wallets, sweep or emergency fund kept aside' },
  fd: { label: 'Fixed / recurring deposit', plural: 'Fixed & recurring deposits', cls: 'debt', locked: true, hint: 'Bank or post-office FD, RD, NSC, SCSS, POMIS, KVP' },
  mf: { label: 'Mutual fund', plural: 'Mutual funds', cls: 'equity', locked: false, hint: 'From your CAMS/KFintech statement or typed in' },
  stock: { label: 'Stock or ETF', plural: 'Stocks & ETFs', cls: 'equity', locked: false, hint: 'Shares and ETFs held in a demat account' },
  bond: { label: 'Bond / SGB', plural: 'Bonds & SGBs', cls: 'debt', locked: false, hint: 'Government, corporate or sovereign gold bonds' },
  nps: { label: 'NPS', plural: 'NPS', cls: 'equity', locked: true, hint: 'National Pension System, Tier I and II' },
  epf: { label: 'EPF / VPF', plural: 'Provident fund (EPF)', cls: 'debt', locked: true, hint: 'Employees’ Provident Fund balance from your EPFO passbook' },
  ppf: { label: 'PPF', plural: 'Public Provident Fund', cls: 'debt', locked: true, hint: '15-year account at a bank or post office' },
  ssy: { label: 'Sukanya Samriddhi', plural: 'Sukanya Samriddhi Yojana', cls: 'debt', locked: true, hint: 'Account for a daughter, matures 21 years after opening' },
  crypto: { label: 'Crypto', plural: 'Crypto', cls: 'crypto', locked: false, hint: 'CoinDCX, CoinSwitch, WazirX or a wallet' },
  gold: { label: 'Gold & silver', plural: 'Gold & silver', cls: 'gold', locked: false, hint: 'Jewellery, coins, digital gold' },
  property: { label: 'Property', plural: 'Property', cls: 'property', locked: true, hint: 'Home, land or other real estate at today’s value' },
  insurance: { label: 'Insurance cash value', plural: 'Insurance (cash value)', cls: 'debt', locked: true, hint: 'Surrender value of endowment or ULIP policies' },
  other: { label: 'Other asset', plural: 'Other assets', cls: 'other', locked: false, hint: 'Anything else you own' },
};
export const TYPE_ORDER = ['bank', 'cash', 'fd', 'mf', 'stock', 'bond', 'nps', 'epf', 'ppf', 'ssy', 'crypto', 'gold', 'property', 'insurance', 'other'];

export const DEBTS = {
  home: { label: 'Home loan', rate: 8.5 },
  car: { label: 'Car loan', rate: 9.5 },
  personal: { label: 'Personal loan', rate: 13 },
  education: { label: 'Education loan', rate: 10 },
  gold: { label: 'Gold loan', rate: 10 },
  card: { label: 'Credit card', rate: 42 },
  other: { label: 'Other loan', rate: 12 },
};

const num = (v) => (Number.isFinite(+v) ? +v : 0);
const round = (v) => Math.round(v);

/** A mutual fund's asset class from its scheme name (or its own category when the statement gives one). */
export function fundClass(name = '', category = '') {
  const s = `${category} ${name}`.toLowerCase();
  if (/\b(liquid|overnight|money market)\b/.test(s)) return 'cash';
  if (/\b(gold|silver|precious)\b/.test(s)) return 'gold';
  if (/\b(arbitrage)\b/.test(s)) return 'debt';
  if (/\b(hybrid|balanced|asset allocation|multi[- ]asset|equity savings|dynamic asset)\b/.test(s)) return 'hybrid';
  if (/\b(gilt|debt|bond|income|duration|corporate|banking (and|&) psu|credit risk|floater|floating|fmp|fixed maturity|treasury|savings fund|target maturity|sdl|g-sec|psu)\b/.test(s)) return 'debt';
  return 'equity';
}

/** How a holding's value splits across asset classes. */
export function split(h) {
  const v = num(h.value);
  if (h.type === 'mf') {
    const c = h.details?.cls || fundClass(h.name, h.details?.category);
    return c === 'hybrid' ? { equity: v * 0.6, debt: v * 0.4 } : { [c]: v };
  }
  if (h.type === 'nps') {
    const eq = Math.min(75, Math.max(0, num(h.details?.equityPct ?? 50))) / 100;
    return { equity: v * eq, debt: v * (1 - eq) };
  }
  if (h.type === 'bond' && /\bsgb|sovereign gold\b/i.test(h.name || '')) return { gold: v };
  // Gold and silver ETFs (GOLDBEES, SILVERBEES, "… Gold ETF") hold metal, not shares.
  if (h.type === 'stock' && /gold\s*(bees|etf|ietf)|silver\s*(bees|etf|ietf)|\b(gold|silver)\b.*\betf\b/i.test(h.name || '')) return { gold: v };
  return { [TYPES[h.type]?.cls || 'other']: v };
}

/** Totals for the dashboard. `monthlySpend` (from the profile) turns liquid money into months of cover. */
export function summary(wealth = {}, monthlySpend = 0) {
  const holdings = (wealth.holdings || []).filter((h) => num(h.value) > 0 && !h.hidden);
  const debts = (wealth.debts || []).filter((d) => num(d.balance) > 0);
  const assets = holdings.reduce((t, h) => t + num(h.value), 0);
  const owed = debts.reduce((t, d) => t + num(d.balance), 0);
  const invested = holdings.reduce((t, h) => t + (num(h.invested) || 0), 0);
  const withCost = holdings.filter((h) => num(h.invested) > 0);
  const costValue = withCost.reduce((t, h) => t + num(h.value), 0);
  const gain = costValue - invested;

  const byClass = Object.fromEntries(CLASSES.map((c) => [c.id, 0]));
  for (const h of holdings) for (const [c, v] of Object.entries(split(h))) byClass[c] = (byClass[c] || 0) + v;
  const byType = TYPE_ORDER.map((t) => {
    const items = holdings.filter((h) => h.type === t);
    return { type: t, label: TYPES[t].plural, count: items.length, value: items.reduce((s, h) => s + num(h.value), 0) };
  }).filter((g) => g.count);

  const liquid = holdings.filter((h) => !TYPES[h.type]?.locked && (TYPES[h.type]?.cls === 'cash' || (h.type === 'mf' && split(h).cash)))
    .reduce((t, h) => t + (h.type === 'mf' ? split(h).cash || 0 : num(h.value)), 0);
  const locked = holdings.filter((h) => TYPES[h.type]?.locked).reduce((t, h) => t + num(h.value), 0);
  const emi = debts.reduce((t, d) => t + num(d.emi), 0);
  const stale = holdings.filter((h) => h.asOf && ageDays(h.asOf) > 45).length;

  return {
    assets: round(assets), owed: round(owed), netWorth: round(assets - owed),
    invested: round(invested), gain: round(gain), gainPct: invested ? gain / invested : 0,
    byClass: CLASSES.map((c) => ({ ...c, value: round(byClass[c.id] || 0), share: assets ? (byClass[c.id] || 0) / assets : 0 })).filter((c) => c.value > 0),
    byType, liquid: round(liquid), locked: round(locked), emi: round(emi),
    coverMonths: monthlySpend > 0 ? liquid / monthlySpend : null,
    count: holdings.length, debtCount: debts.length, stale,
  };
}

export function ageDays(date, today = new Date()) {
  const d = new Date(date);
  return Number.isNaN(+d) ? Infinity : Math.floor((today - d) / 86400000);
}

const yearsBetween = (a, b) => (new Date(b) - new Date(a)) / (365.25 * 86400000);
const addYears = (date, y) => { const d = new Date(date); d.setFullYear(d.getFullYear() + y); return d.toISOString().slice(0, 10); };

/** The 31 March that ends the financial year a date falls in, `plus` years on. */
const fyEnd = (date, plus = 0) => { const [y, m] = String(date).split('-').map(Number); return `${(m >= 4 ? y + 1 : y) + plus}-03-31`; };

/**
 * What NPS Tier I rules let you take out at a normal exit, under PFRDA's Exits and Withdrawals (Amendment)
 * Regulations, 2025 (gazetted 16 December 2025). `lump` is the most that can be taken as cash.
 */
export function npsExit(corpus, sector = 'other') {
  const v = num(corpus);
  if (v <= 800000) return { lump: v, annuity: 0, rule: 'all' };
  if (v <= 1200000) return { lump: 600000, annuity: v - 600000, rule: 'middle' };
  const cash = sector === 'govt' ? 0.6 : 0.8;
  return { lump: v * cash, annuity: v * (1 - cash), rule: 'share', cash };
}

/** Grows a balance for `years` with `yearly` added at the start of each of the first `depositYears` years. */
export function grow(balance, yearly, rate, years, depositYears = years) {
  let b = num(balance);
  const r = num(rate) / 100;
  const whole = Math.floor(years);
  for (let y = 0; y < whole; y++) {
    if (y < depositYears) b += num(yearly);
    b *= 1 + r;
  }
  const part = years - whole;
  if (part > 0) b *= (1 + r) ** part;
  return b;
}

/**
 * What a holding is worth at maturity (or retirement), for types that have one.
 * Returns { date, value, contributions, note } or null.
 */
export function project(h, today = new Date()) {
  const d = h.details || {};
  const now = today.toISOString().slice(0, 10);
  if (h.type === 'ppf') {
    const opened = d.openedOn;
    if (!opened) return null;
    // 15 complete financial years, counted from the end of the one it was opened in.
    let maturity = fyEnd(opened, 15);
    let ext = 0;
    while (maturity < now) { maturity = addYears(maturity, 5); ext++; }
    const years = Math.max(0, yearsBetween(now, maturity));
    const yearly = Math.min(150000, num(d.yearly));
    return { date: maturity, value: round(grow(h.value, yearly, d.rate ?? RATES.ppf, years)), contributions: round(yearly * Math.ceil(years)),
      note: ext ? `In its ${ordinal(ext)} 5-year extension.` : 'Matures after 15 full financial years, counted from the end of the year you opened it; you can extend in blocks of 5 years.' };
  }
  if (h.type === 'ssy') {
    const opened = d.openedOn;
    if (!opened) return null;
    const maturity = addYears(opened, 21);
    const depositEnd = addYears(opened, 15);
    const years = Math.max(0, yearsBetween(now, maturity));
    const depositYears = Math.max(0, Math.ceil(yearsBetween(now, depositEnd)));
    const yearly = Math.min(150000, Math.max(0, num(d.yearly)));
    const notes = [`Deposits until ${fmtDate(depositEnd)}, matures ${fmtDate(maturity)} (21 years after opening).`];
    if (d.girlDob) notes.push(`Up to 50% can be withdrawn for education once she turns 18 (${fmtDate(addYears(d.girlDob, 18))}).`);
    if (yearly && yearly < 250) notes.push('The minimum deposit is ₹250 a year, or the account goes into default.');
    return { date: maturity, value: round(grow(h.value, yearly, d.rate ?? RATES.ssy, years, depositYears)), contributions: round(yearly * depositYears), note: notes.join(' ') };
  }
  if (h.type === 'epf' || h.type === 'nps') {
    const age = num(d.age);
    const retire = h.type === 'nps' ? Math.min(85, Math.max(60, num(d.retireAt))) : num(d.retireAt) || 58;
    if (!age || age >= retire || (h.type === 'nps' && d.tier === 'II')) return null; // Tier II has no exit age
    const years = retire - age;
    const yearly = num(d.monthly) * 12;
    const rate = d.rate ?? (h.type === 'epf' ? RATES.epf : RATES.nps);
    const value = round(grow(h.value, yearly, rate, years));
    const note = h.type === 'nps'
      ? npsNote(value, retire, d.sector)
      : `At ${retire}, assuming the rate stays at ${rate}% and contributions don’t change.`;
    return { date: addYears(now, years), value, contributions: round(yearly * years), note };
  }
  if (h.type === 'fd' && d.maturesOn && d.maturesOn > now) {
    const years = yearsBetween(now, d.maturesOn);
    const r = num(d.rate ?? RATES.fd) / 100;
    return { date: d.maturesOn, value: round(num(h.value) * (1 + r / 4) ** (4 * years)), contributions: 0, note: 'Interest compounded quarterly, before tax.' };
  }
  return null;
}

function npsNote(value, retire, sector) {
  const x = npsExit(value, sector);
  const take = x.rule === 'all' ? 'a pot of up to ₹8 lakh can be taken out in full'
    : x.rule === 'middle' ? `up to ${fmtAmount(x.lump)} can be taken at once, and the rest comes in instalments or as a pension`
      : `up to ${x.cash * 100}% (≈ ${fmtAmount(x.lump)}) can be taken at once, and at least ${Math.round((1 - x.cash) * 100)}% (≈ ${fmtAmount(x.annuity)}) buys a pension`;
  const tax = x.lump > value * 0.6 ? ' Only 60% of the pot is clearly tax-free; expect anything above that to be taxed at your slab.' : ' That part is tax-free.';
  return `At ${retire}: ${take}.${tax}`;
}

/** Things worth a look: concentration, idle cash, missing data, expensive debt, stale values. */
export function checks(wealth = {}, s = summary(wealth), monthlySpend = 0, today = new Date()) {
  const out = [];
  const holdings = (wealth.holdings || []).filter((h) => num(h.value) > 0 && !h.hidden);
  if (!holdings.length) return out;
  if (monthlySpend > 0 && s.coverMonths !== null) {
    if (s.coverMonths < 3) out.push({ level: 'warn', text: `Money you can reach quickly covers ${s.coverMonths.toFixed(1)} months of spending. Aim for 3–6 months before investing more.` });
    else if (s.coverMonths > 12) out.push({ level: 'info', text: `${s.coverMonths.toFixed(0)} months of spending sit in cash and bank accounts. More than 6–12 months may be earning less than it could.` });
  }
  const top = [...holdings].sort((a, b) => num(b.value) - num(a.value))[0];
  if (top && s.assets > 0 && num(top.value) / s.assets > 0.4 && !['property', 'epf', 'ppf'].includes(top.type)) {
    out.push({ level: 'warn', text: `${top.name || TYPES[top.type].label} is ${Math.round((num(top.value) / s.assets) * 100)}% of everything you own.` });
  }
  const crypto = s.byClass.find((c) => c.id === 'crypto');
  if (crypto && crypto.share > 0.1) out.push({ level: 'warn', text: `Crypto is ${Math.round(crypto.share * 100)}% of your assets. Gains are taxed at 30% with 1% TDS, and losses can’t be set off.` });
  // Savings, current and deposit balances add up per bank. Post office schemes are backed by the Government instead.
  const perBank = {};
  for (const h of holdings) if ((h.type === 'bank' || h.type === 'fd') && h.institution && !/post office/i.test(h.institution)) perBank[h.institution] = (perBank[h.institution] || 0) + num(h.value);
  for (const [bank, v] of Object.entries(perBank)) if (v > DICGC) out.push({ level: 'info', text: `${fmtAmount(v)} sits with ${bank}. Deposit insurance (DICGC) covers ₹5 lakh per person per bank, savings and deposits together, interest included. Spreading large deposits across banks keeps more of it covered.` });
  if (today.toISOString().slice(0, 10) > RATES.until && holdings.some((h) => (h.type === 'ppf' || h.type === 'ssy') && h.details?.rate == null)) {
    out.push({ level: 'info', text: `The PPF and Sukanya Samriddhi rates used here are for ${RATES.asOf}. The Government sets them every quarter; if they have changed, put the new rate on the account.` });
  }
  const card = (wealth.debts || []).filter((d) => d.kind === 'card' && num(d.balance) > 0);
  if (card.length) out.push({ level: 'warn', text: 'Credit card balances usually cost 36–45% a year. Clearing them beats any investment.' });
  const ssy = holdings.filter((h) => h.type === 'ssy' && !h.details?.openedOn).length + holdings.filter((h) => h.type === 'ppf' && !h.details?.openedOn).length;
  if (ssy) out.push({ level: 'info', text: 'Add the opening date to your PPF or Sukanya Samriddhi account to see its maturity value.' });
  if (s.stale) out.push({ level: 'info', text: `${s.stale} holding${s.stale > 1 ? 's were' : ' was'} last updated more than 45 days ago.` });
  return out;
}

/** Merges fetched holdings into the list: a holding from the same source and key is updated, not duplicated. */
export function merge(existing = [], incoming = [], source) {
  const keyOf = (h) => h.key || [h.type, h.isin || '', (h.institution || '').toLowerCase(), (h.account || '').toLowerCase(), (h.name || '').toLowerCase()].join('|');
  const out = existing.map((h) => ({ ...h }));
  const seen = new Set();
  let added = 0;
  let updated = 0;
  for (const h of incoming) {
    const k = keyOf(h);
    seen.add(k);
    const i = out.findIndex((x) => x.source === source && keyOf(x) === k);
    if (i >= 0) {
      out[i] = { ...out[i], ...h, id: out[i].id, details: { ...out[i].details, ...h.details }, hidden: out[i].hidden };
      updated++;
    } else {
      out.push({ ...h, source, id: h.id || newId() });
      added++;
    }
  }
  // Holdings this source no longer reports are kept but marked, so a sold fund doesn't vanish silently.
  let gone = 0;
  for (const h of out) {
    if (h.source === source && !seen.has(keyOf(h)) && !h.gone) { h.gone = true; gone++; }
    else if (h.source === source && seen.has(keyOf(h))) delete h.gone;
  }
  return { holdings: out, added, updated, gone };
}

let counter = 0;
export const newId = () => `h${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const ordinal = (n) => ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'][n - 1] || `${n}th`;
const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
const fmtAmount = (v) => `₹${Math.round(v).toLocaleString('en-IN')}`;
