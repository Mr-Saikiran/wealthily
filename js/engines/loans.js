// Loan maths and the plain-rule suggestions shown beside the loan list in Wealth Ally, plus the
// parsing and merging of loans that Claude reads from uploaded statements. Pure: no DOM, no storage.
import { DEBTS } from './wealth.js';

const num = (v) => (Number.isFinite(+v) ? +v : 0);
const inr = (v) => `₹${Math.round(v).toLocaleString('en-IN')}`;

/** Months to clear `balance` at `rate`% a year paying `emi` a month. Infinity if the EMI doesn't cover the interest. */
export function monthsLeft(balance, rate, emi) {
  const B = num(balance);
  const E = num(emi);
  if (!(B > 0)) return 0;
  if (!(E > 0)) return Infinity;
  const r = num(rate) / 1200;
  if (!r) return Math.ceil(B / E);
  if (E <= B * r) return Infinity;
  return Math.ceil(-Math.log(1 - (r * B) / E) / Math.log(1 + r));
}

/** Interest still to pay from here at the current EMI (the last EMI is a part payment). */
export function interestLeft(balance, rate, emi) {
  const n = monthsLeft(balance, rate, emi);
  if (!Number.isFinite(n)) return Infinity;
  let b = num(balance);
  const r = num(rate) / 1200;
  let interest = 0;
  for (let i = 0; i < n && b > 0.5; i++) {
    const int = b * r;
    interest += int;
    b = b + int - Math.min(num(emi), b + int);
  }
  return Math.round(interest);
}

/** What prepaying `amount` today saves, keeping the EMI the same (so the tenure shortens). */
export function prepayEffect(balance, rate, emi, amount) {
  const P = Math.min(num(amount), num(balance));
  const before = { months: monthsLeft(balance, rate, emi), interest: interestLeft(balance, rate, emi) };
  const after = { months: monthsLeft(num(balance) - P, rate, emi), interest: interestLeft(num(balance) - P, rate, emi) };
  return { amount: P, monthsSaved: before.months - after.months, interestSaved: before.interest - after.interest };
}

/** "YYYY-MM" a loan ends, `months` from `today`. */
export function endMonth(months, today = new Date()) {
  if (!Number.isFinite(months) || months <= 0) return null;
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + months, 1));
  return d.toISOString().slice(0, 7);
}

/** Months left as the statement says, else worked out from balance, rate and EMI. */
export function tenure(d, today = new Date()) {
  if (num(d.months) > 0) return { months: Math.round(num(d.months)), endsOn: d.endsOn || endMonth(Math.round(num(d.months)), today), stated: true };
  if (d.endsOn && /^\d{4}-\d{2}/.test(d.endsOn)) {
    const [y, m] = d.endsOn.split('-').map(Number);
    const months = (y - today.getUTCFullYear()) * 12 + (m - 1 - today.getUTCMonth());
    if (months > 0) return { months, endsOn: d.endsOn.slice(0, 7), stated: true };
  }
  if (d.kind === 'card') return null;
  const months = monthsLeft(d.balance, d.rate === '' || d.rate == null ? DEBTS[d.kind]?.rate : d.rate, d.emi);
  if (!months) return null;
  return { months, endsOn: Number.isFinite(months) ? endMonth(months, today) : null, stated: false };
}

export const tenureLabel = (t) => {
  if (!t) return '';
  if (!Number.isFinite(t.months)) return 'EMI doesn’t cover the interest';
  const y = Math.floor(t.months / 12);
  const m = t.months % 12;
  const span = [y ? `${y} yr` : '', m ? `${m} mo` : ''].filter(Boolean).join(' ');
  const end = t.endsOn ? new Date(`${t.endsOn}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
  return `${span} left${end ? ` · ends ${end}` : ''}`;
};

/**
 * Suggestions from plain rules, always shown: pay order, cost of interest, EMI load, what a prepayment
 * saves, and missing details. `ctx` = { income, spending, liquid } a month / today.
 */
export function loanAdvice(debts = [], { income = 0, spending = 0, liquid = 0 } = {}) {
  const live = debts.filter((d) => num(d.balance) > 0 && !d.hidden);
  if (!live.length) return [];
  const rateOf = (d) => (d.rate === '' || d.rate == null ? DEBTS[d.kind]?.rate || 12 : num(d.rate));
  const label = (d) => d.name || `${d.lender ? `${d.lender} ` : ''}${DEBTS[d.kind]?.label.toLowerCase() || 'loan'}`;
  const out = [];

  const monthlyInterest = live.reduce((t, d) => t + (num(d.balance) * rateOf(d)) / 1200, 0);
  const balance = live.reduce((t, d) => t + num(d.balance), 0);
  out.push({ level: 'info', title: `About ${inr(monthlyInterest)} a month goes to interest`, text: `On ${inr(balance)} owed across ${live.length} loan${live.length > 1 ? 's' : ''}, at an average of ${((monthlyInterest * 1200) / balance).toFixed(1)}% a year.` });

  const cards = live.filter((d) => d.kind === 'card');
  if (cards.length) {
    out.push({ level: 'serious', title: 'Clear credit card balances first', text: `${inr(cards.reduce((t, d) => t + num(d.balance), 0))} on cards costs about ${rateOf(cards[0])}% a year. Paying only the minimum keeps most of it rolling. A personal loan at 11–16% to pay it off in one go costs far less.` });
  }

  const ordered = [...live].sort((a, b) => rateOf(b) - rateOf(a));
  if (ordered.length > 1) {
    out.push({ level: 'info', title: 'Pay extra in this order (highest rate first)', text: ordered.map((d, i) => `${i + 1}. ${label(d)} at ${rateOf(d)}%`).join('  ·  '), list: ordered.map((d) => `${label(d)} — ${rateOf(d)}%`) });
  }

  const emi = live.reduce((t, d) => t + num(d.emi), 0);
  if (income > 0 && emi > 0) {
    const share = emi / income;
    if (share > 0.5) out.push({ level: 'serious', title: `EMIs take ${Math.round(share * 100)}% of your income`, text: 'Lenders treat more than 50% as over-stretched. Avoid new loans, and look at stretching the tenure of the costliest loan or consolidating to a lower rate to free up cash.' });
    else if (share > 0.4) out.push({ level: 'warning', title: `EMIs take ${Math.round(share * 100)}% of your income`, text: 'Above 40% leaves little room for savings or a surprise. Aim to bring it under 30–35% before taking on anything new.' });
    else out.push({ level: 'good', title: `EMIs take ${Math.round(share * 100)}% of your income`, text: 'Within the 30–40% that lenders and planners treat as manageable.' });
  }

  const target = ordered.find((d) => d.kind !== 'card' && num(d.emi) > 0 && Number.isFinite(monthsLeft(d.balance, rateOf(d), d.emi)));
  if (target) {
    const step = num(target.balance) > 1000000 ? 100000 : num(target.balance) > 200000 ? 50000 : Math.round(num(target.balance) / 4 / 1000) * 1000;
    const e = prepayEffect(target.balance, rateOf(target), target.emi, step);
    if (e.interestSaved > 0 && e.amount > 0) {
      out.push({ level: 'good', title: `Prepaying ${inr(e.amount)} on the ${label(target)} saves ${inr(e.interestSaved)}`, text: `Keep the EMI the same and it ends ${e.monthsSaved} month${e.monthsSaved === 1 ? '' : 's'} sooner. RBI bars prepayment charges on floating-rate loans to individuals that aren’t for business (its 2025 directions cover every lender for loans sanctioned or renewed from 1 January 2026). On a fixed-rate loan the lender may charge a fee, which has to be in your loan’s key facts statement or agreement.` });
    }
  }

  if (spending > 0 && liquid > spending * 6 && ordered[0] && rateOf(ordered[0]) > 9) {
    const spare = liquid - spending * 6;
    out.push({ level: 'info', title: `${inr(spare)} of cash sits above a 6-month buffer`, text: `Savings accounts earn 3–7%; the ${label(ordered[0])} costs ${rateOf(ordered[0])}%. Using part of the surplus to prepay it is a guaranteed return at that rate.` });
  }

  const home = live.find((d) => d.kind === 'home');
  if (home) out.push({ level: 'info', title: 'Home loan tax benefit', text: 'Under the old tax regime, interest up to ₹2 lakh a year on a self-occupied home (Section 22 of the Income-tax Act 2025, earlier 24(b)) and principal within the ₹1.5 lakh of Section 123 (earlier 80C) are deductible. The new regime allows neither, so a prepayment there loses nothing.' });

  const missing = live.filter((d) => d.kind !== 'card' && (!(num(d.emi) > 0) || d.rate === '' || d.rate == null));
  if (missing.length) out.push({ level: 'info', title: 'Add the EMI and rate to see more', text: `${missing.map(label).join(', ')}: without the EMI and interest rate, the tenure and prepayment savings can’t be worked out.` });
  return out;
}

// ---------- reading Claude's answer ----------

const KINDS = new Set(Object.keys(DEBTS));

/** The first JSON object in Claude's answer (it may be fenced or have words around it). */
export function parseJson(text = '') {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const src = fenced ? fenced[1] : text;
  const start = src.indexOf('{');
  const end = src.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Claude’s answer had no loan data in it. Try again, or add the loans by hand.');
  try { return JSON.parse(src.slice(start, end + 1)); } catch { throw new Error('Claude’s answer could not be read. Try again.'); }
}

const money = (v) => {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').replace(/[₹,\s]|rs\.?|inr/gi, '');
  const m = /^(-?[\d.]+)(l|lakh|lac|cr|crore|k)?$/i.exec(s);
  if (!m) return 0;
  const mult = { l: 1e5, lakh: 1e5, lac: 1e5, cr: 1e7, crore: 1e7, k: 1e3 }[(m[2] || '').toLowerCase()] || 1;
  return Math.round(parseFloat(m[1]) * mult * 100) / 100;
};

/** One loan from Claude → a Wealth Ally debt (unknown kinds become "other"). */
export function normaliseLoan(l = {}, today = new Date().toISOString().slice(0, 10)) {
  const kind = KINDS.has(String(l.kind).toLowerCase()) ? String(l.kind).toLowerCase() : 'other';
  const rate = l.rate === null || l.rate === undefined || l.rate === '' ? '' : Math.round(num(String(l.rate).replace('%', '')) * 100) / 100;
  const months = Math.round(num(l.monthsLeft ?? l.remainingMonths ?? l.months));
  const endsOn = /^\d{4}-\d{2}/.test(String(l.endsOn || '')) ? String(l.endsOn).slice(0, 7) : '';
  return {
    kind,
    name: String(l.name || '').trim().slice(0, 80),
    lender: String(l.lender || '').trim().slice(0, 80),
    account: String(l.account || '').replace(/[^\dA-Za-z]/g, '').slice(-4),
    balance: money(l.balance),
    rate,
    emi: money(l.emi),
    months: months > 0 ? months : '',
    endsOn,
    sanctioned: money(l.sanctioned) || undefined,
    asOf: /^\d{4}-\d{2}-\d{2}$/.test(String(l.asOf || '')) ? l.asOf : today,
    note: String(l.note || '').trim().slice(0, 200) || undefined,
  };
}

/** Adds or updates loans: the same lender and account (or lender and kind when there's no account) is one loan. */
export function mergeDebts(existing = [], incoming = [], source = 'ai', newId = () => `d${Math.random().toString(36).slice(2, 10)}`) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const same = (a, b) => norm(a.lender) && norm(a.lender) === norm(b.lender) && (a.account && b.account ? a.account === b.account : a.kind === b.kind);
  const out = existing.map((d) => ({ ...d }));
  let added = 0;
  let updated = 0;
  for (const l of incoming) {
    const i = out.findIndex((d) => same(d, l));
    if (i >= 0) {
      const keep = Object.fromEntries(Object.entries(l).filter(([, v]) => v !== '' && v !== undefined && v !== 0));
      out[i] = { ...out[i], ...keep, id: out[i].id, name: out[i].name || l.name, source };
      updated++;
    } else {
      out.push({ ...l, id: newId(), source });
      added++;
    }
  }
  return { debts: out, added, updated };
}
