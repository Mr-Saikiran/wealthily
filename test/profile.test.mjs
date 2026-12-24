// The shared money profile and the overview's per-module findings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blankProfile, fromTools, facts, viewState, profilePatch, resetModule } from '../js/engines/profile.js';
import { MODULES, insight, rank } from '../js/engines/insights.js';

const person = () => ({
  ...blankProfile(),
  income: 100000,
  expenses: [
    { name: 'Rent', amount: 30000, freq: 'monthly', category: 'housing' },
    { name: 'Car loan EMI', amount: 12000, freq: 'monthly', category: 'debt' },
    { name: 'Food delivery', amount: 8000, freq: 'monthly', category: 'food' },
  ],
});

test('facts: spending, fixed/variable split and loans come from the one expense list', () => {
  const f = facts(person());
  assert.equal(f.income, 100000);
  assert.equal(f.incomeFrom, 'entered');
  assert.equal(f.spending, 50000);
  assert.equal(f.fixed, 42000);
  assert.equal(f.variable, 8000);
  assert.equal(f.surplus, 50000);
  assert.equal(f.emi, 12000);
  assert.equal(f.debts.length, 1);
  assert.equal(f.debts[0].min, 12000);
  assert.equal(f.spendingFrom, 'your list');
});

test('facts: income falls back to the income sources when none is entered', () => {
  const p = { ...person(), income: 0, sources: [{ name: 'Salary', monthly: 90000 }, { name: 'Rent', monthly: 10000 }] };
  const f = facts(p);
  assert.equal(f.income, 100000);
  assert.equal(f.incomeFrom, 'sources');
  assert.equal(f.annualSalary, 90000 * 12);
});

test('viewState fills a module from the shared data and marks what was worked out', () => {
  const p = person();
  const debt = viewState('debt', p);
  assert.equal(debt._derived.debts, 'spending');
  assert.equal(debt.debts[0].min, 12000);
  const savings = viewState('savings', p);
  assert.equal(savings.income, 100000);
  assert.equal(savings.fixed, 42000);
  assert.equal(savings._derived.fixed, true);
  // Once the user types their own split, it wins.
  const own = viewState('savings', { ...p, fixed: 40000, variable: 10000 });
  assert.equal(own.fixed, 40000);
  assert.equal(own._derived.fixed, false);
});

test('profilePatch maps module field names back and drops private keys', () => {
  assert.deepEqual(profilePatch('salary', { current: 1200000, target: 1500000, _facts: {}, nope: 1 }), { salaryNow: 1200000, salaryTarget: 1500000 });
  assert.deepEqual(profilePatch('hustle', { overrides: { a: 1 } }), { hustleOverrides: { a: 1 } });
});

test('fromTools migrates the old per-tool saves; spending wins for income', () => {
  const p = fromTools({ savings: { income: 50000, current: 20000 }, spending: { income: 80000, household: 3 }, salary: { role: 'Engineer' } });
  assert.equal(p.income, 80000);
  assert.equal(p.household, 3);
  assert.equal(p.savingsNow, 20000);
  assert.equal(p.role, 'Engineer');
});

test('resetModule leaves the shared income and expenses alone', () => {
  const p = { ...person(), salaryNow: 1000000, role: 'Analyst' };
  const next = resetModule('salary', p, { role: '', company: '', years: '', current: 0, target: 0, wins: '' });
  assert.equal(next.role, '');
  assert.equal(next.salaryNow, 0);
  assert.equal(next.income, 100000);
  assert.equal(next.expenses.length, 3);
});

test('insights: every module reports a status and a headline from the same profile', () => {
  const p = person();
  const f = facts(p);
  for (const id of Object.keys(MODULES)) {
    const it = insight(id, viewState(id, p, f), f);
    assert.ok(['ready', 'needs'].includes(it.status), id);
    assert.ok(it.headline, id);
  }
  // Loans were found but have no balance, so the debt module asks for one.
  assert.equal(insight('debt', viewState('debt', p, f), f).status, 'needs');
});

test('rank: bigger share of income and urgency raise priority', () => {
  const [a, b, c] = rank([
    { impact: 10000, status: 'ready' },
    { impact: 3000, status: 'ready' },
    { impact: 100, status: 'needs', urgent: true },
  ], 100000);
  assert.equal(a.priority, 3);
  assert.equal(b.priority, 2);
  assert.equal(c.priority, 3);
  assert.ok(c.score > b.score);
});
