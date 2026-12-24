// One money profile for all six modules. The user enters income and spending once (by hand or from
// a statement); every module reads the same numbers, and what one module can work out from them
// (income sources, loan EMIs, fixed and variable spending, salary) fills in the others.
// Pure functions: no DOM, no storage (js/profile.js keeps it in the browser).
import { summarize, withStatement, merchantKey } from './statement.js';
import { analyze as analyzeSpending } from './spending.js';
import { summary as wealthSummary, DEBTS } from './wealth.js';

const blankExpense = () => ({ name: '', amount: 0, freq: 'monthly', category: '' });

export const blankProfile = () => ({
  income: 0, household: 1, expenses: [blankExpense()], statement: null,
  sources: [], capital: 0, hours: '', skills: '',
  debts: [], extra: 0, done: {},
  fixed: null, variable: null, savingsNow: 0, goal: 'emergency', goalAmount: 0, stability: 'stable', annualReturn: 6,
  role: '', company: '', years: '', salaryNow: 0, salaryTarget: 0, wins: '',
  budget: 0, ideas: ['', '', '', '', ''], hustleOverrides: {},
});

// Each module's own field names → the profile's.
export const MAPS = {
  spending: { income: 'income', household: 'household', expenses: 'expenses', statement: 'statement' },
  income: { sources: 'sources', capital: 'capital', hours: 'hours', skills: 'skills' },
  debt: { debts: 'debts', extra: 'extra', done: 'done' },
  savings: { income: 'income', fixed: 'fixed', variable: 'variable', current: 'savingsNow', goal: 'goal', goalAmount: 'goalAmount', stability: 'stability', annualReturn: 'annualReturn' },
  salary: { role: 'role', company: 'company', years: 'years', current: 'salaryNow', target: 'salaryTarget', wins: 'wins' },
  hustle: { skills: 'skills', hours: 'hours', budget: 'budget', ideas: 'ideas', overrides: 'hustleOverrides' },
};
// The data every module stands on; a module's own Example / Clear leaves these alone.
export const SHARED = new Set(['income', 'household', 'expenses', 'statement']);

/** Builds a profile from the per-tool saves of earlier versions (spending wins for income and household). */
export function fromTools(tools = {}) {
  const p = blankProfile();
  for (const id of ['savings', 'income', 'debt', 'salary', 'hustle', 'spending']) {
    const t = tools[id];
    if (!t) continue;
    for (const [k, pk] of Object.entries(MAPS[id])) if (t[k] !== undefined) p[pk] = t[k];
  }
  return p;
}

/** The combined example: one person across all six modules. Income and the savings split are left to be worked out. */
export function exampleProfile(examples) {
  return { ...fromTools(examples), income: 0, fixed: null, variable: null };
}

const sum = (xs, f = (x) => x) => xs.reduce((t, x) => t + (+f(x) || 0), 0);
const hasRows = (list) => Array.isArray(list) && list.some((r) => (r.name || '').trim() || +r.monthly || +r.balance || +r.min || +r.amount);
const title = (s) => String(s).split(' ').map((w) => (/\d/.test(w) || (/^[A-Z&]{2,5}$/.test(w) && !/[AEIOUY]/.test(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join(' ');
const FIXED = new Set(['housing', 'debt', 'insurance', 'energy', 'family']);
const SALARY = (t) => /SALARY|PAYROLL/.test(t.srcCategory || '') || /\b(salary|payroll|sal cr)\b/i.test(t.desc);

/** Income credits in the statement, one row per payer, small ones grouped. */
export function statementSources(statement, months) {
  const credits = (statement?.txns || []).filter((t) => t.dir === 'credit' && t.use === 'income' && t.amount > 0);
  const groups = new Map();
  for (const t of credits) {
    const key = merchantKey(t.desc);
    const g = groups.get(key) || { name: title(t.desc), kind: SALARY(t) ? 'salary' : /RENT/.test(t.srcCategory) || /\brent\b/i.test(t.desc) ? 'rent' : '', monthly: 0 };
    g.monthly += t.amount / months;
    groups.set(key, g);
  }
  const all = [...groups.values()].sort((a, b) => b.monthly - a.monthly);
  const total = sum(all, (g) => g.monthly);
  const rows = all.filter((g) => g.monthly >= total * 0.02).map((g) => ({ name: g.kind ? `${g.name} (${g.kind})` : g.name, monthly: Math.round(g.monthly) }));
  const rest = sum(all.filter((g) => g.monthly < total * 0.02), (g) => g.monthly);
  if (rest >= 1) rows.push({ name: 'Other income (rewards, refunds, small credits)', monthly: Math.round(rest) });
  return rows;
}

/** What can be worked out from the profile (and Wealth Ally's holdings and loans), for every module to use. */
export function facts(p, wealth = null) {
  const st = p.statement?.txns?.length ? summarize(p.statement) : null;
  const sources = st ? statementSources(p.statement, st.months) : [];
  const ownSources = hasRows(p.sources) ? p.sources : [];
  const income = +p.income > 0 ? +p.income : sum(ownSources, (s) => s.monthly) || st?.monthlyIncome || 0;
  const incomeFrom = +p.income > 0 ? 'entered' : ownSources.length && sum(ownSources, (s) => s.monthly) ? 'sources' : st?.monthlyIncome ? 'statement' : 'none';
  const spend = analyzeSpending(withStatement({ income, household: p.household, expenses: p.expenses, statement: p.statement }));
  const cats = spend.empty ? [] : spend.catTotals;
  const spending = spend.empty ? 0 : Math.round(spend.total);
  const fixed = Math.round(sum(cats.filter((c) => FIXED.has(c.key)), (c) => c.total));
  const loans = cats.find((c) => c.key === 'debt')?.items || [];
  // Loans: Wealth Ally's list has balances and rates, so it wins over EMIs spotted in spending.
  const owed = (wealth?.debts || []).filter((d) => +d.balance > 0);
  const debts = owed.length
    ? owed.map((d) => ({ name: d.name || DEBTS[d.kind]?.label || 'Loan', balance: +d.balance, rate: d.rate ?? DEBTS[d.kind]?.rate ?? '', min: +d.emi || 0, fromWealth: true }))
    : loans.map((e) => ({ name: e.name.replace(/\s*\(\d+×\)$/, ''), balance: '', rate: '', min: Math.round(e.monthly), fromSpending: true }));
  const salaryCredits = st ? (p.statement.txns.filter((t) => t.dir === 'credit' && t.use === 'income' && SALARY(t))) : [];
  let annualSalary = salaryCredits.length ? Math.round((sum(salaryCredits, (t) => t.amount) / st.months) * 12) : 0;
  if (!annualSalary) {
    const s = (ownSources.length ? ownSources : []).find((x) => /salary|wage|payroll/i.test(x.name || ''));
    if (s) annualSalary = Math.round(+s.monthly * 12);
  }
  const ws = wealth?.holdings?.length || owed.length ? wealthSummary(wealth, spending) : null;
  return {
    wealth: ws, liquid: ws?.liquid || 0, netWorth: ws?.netWorth ?? null,
    income, incomeFrom, sources, spending, fixed, variable: Math.max(0, spending - fixed), debts,
    emi: Math.round(sum(loans, (e) => e.monthly)), annualSalary, surplus: income - spending, statement: st,
    spendingFrom: st ? (hasRows(p.expenses) ? 'statement and your list' : 'statement') : hasRows(p.expenses) ? 'your list' : 'none',
  };
}

/** A module's state, as its form and engine expect it, from the profile (with worked-out values filled in). */
export function viewState(id, p, f = facts(p)) {
  const base = blankProfile();
  const s = {};
  for (const [k, pk] of Object.entries(MAPS[id])) s[k] = p[pk] ?? base[pk];
  const derived = {};
  if (id === 'spending') s.income = +p.income || f.income;
  if (id === 'income' && !hasRows(p.sources)) { s.sources = f.sources.length ? f.sources : [{ name: '', monthly: 0 }]; derived.sources = f.sources.length > 0; }
  if (id === 'debt' && !hasRows(p.debts)) { s.debts = f.debts.length ? f.debts : [{ name: '', balance: 0, rate: '', min: 0 }]; derived.debts = f.debts.length ? (f.debts[0].fromWealth ? 'wealth' : 'spending') : false; }
  if (id === 'savings') {
    s.income = +p.income || f.income;
    derived.fixed = p.fixed == null; derived.variable = p.variable == null;
    if (derived.fixed) s.fixed = f.fixed;
    if (derived.variable) s.variable = f.variable;
    if (!(+p.savingsNow) && f.liquid) { s.current = f.liquid; derived.current = true; }
  }
  if (id === 'salary' && !(+p.salaryNow) && f.annualSalary) { s.current = f.annualSalary; derived.current = true; }
  s._derived = derived;
  s._facts = f;
  return s;
}

/** A change made in a module, as a change to the profile. */
export function profilePatch(id, patch) {
  const out = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (k.startsWith('_')) continue;
    const pk = MAPS[id][k];
    if (pk) out[pk] = v;
  }
  return out;
}

/** A module's own fields reset to a given module state (its example or blank), leaving shared data as it is. */
export function resetModule(id, p, moduleState) {
  const out = { ...p };
  for (const [k, pk] of Object.entries(MAPS[id])) {
    if (id !== 'spending' && SHARED.has(pk)) continue;
    out[pk] = moduleState[k] ?? blankProfile()[pk];
  }
  if (id === 'savings') { out.fixed = null; out.variable = null; }
  if (id === 'salary' && !moduleState.current) out.salaryNow = 0;
  return out;
}
