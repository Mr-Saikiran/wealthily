import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthsLeft, interestLeft, prepayEffect, tenure, tenureLabel, loanAdvice, parseJson, normaliseLoan, mergeDebts, endMonth } from '../js/engines/loans.js';
import { matchBank, shortBank, BANKS } from '../js/engines/banks.js';

test('banks: list, matching free text, short names', () => {
  assert.ok(BANKS.length > 50);
  assert.equal(new Set(BANKS).size, BANKS.length);
  assert.equal(matchBank('HDFC savings'), 'HDFC Bank');
  assert.equal(matchBank('sbi'), 'State Bank of India');
  assert.equal(matchBank('Kotak 811'), 'Kotak Mahindra Bank');
  assert.equal(matchBank('HDFC Credila'), '');
  assert.equal(matchBank('My cooperative bank'), '');
  assert.equal(shortBank('State Bank of India'), 'SBI');
  assert.equal(shortBank('Axis Bank'), 'Axis Bank');
});

test('loan maths: months left, interest, prepayment', () => {
  // ₹30 lakh at 8.5% for 20 years → EMI ≈ ₹26,035; 240 months.
  assert.equal(monthsLeft(3000000, 8.5, 26035), 240);
  assert.equal(monthsLeft(100000, 0, 10000), 10);
  assert.equal(monthsLeft(100000, 24, 1500), Infinity); // EMI below the ₹2,000 monthly interest
  assert.equal(monthsLeft(0, 10, 1000), 0);
  const total = interestLeft(3000000, 8.5, 26035);
  assert.ok(Math.abs(total - (26035 * 240 - 3000000)) < 26035, `interest ${total}`);
  const e = prepayEffect(3000000, 8.5, 26035, 100000);
  assert.ok(e.monthsSaved >= 14 && e.monthsSaved <= 20, `months saved ${e.monthsSaved}`);
  assert.ok(e.interestSaved > 300000 && e.interestSaved < 500000, `saved ${e.interestSaved}`);
});

test('tenure: stated months win, else end date, else worked out', () => {
  const today = new Date('2026-12-24T00:00:00Z');
  assert.deepEqual(tenure({ months: 54 }, today), { months: 54, endsOn: '2031-06', stated: true });
  assert.deepEqual(tenure({ endsOn: '2027-12' }, today), { months: 12, endsOn: '2027-12', stated: true });
  assert.deepEqual(tenure({ kind: 'home', balance: 3000000, rate: 8.5, emi: 26035 }, today), { months: 240, endsOn: '2046-12', stated: false });
  assert.equal(tenure({ kind: 'card', balance: 5000 }, today), null);
  assert.equal(tenureLabel({ months: 54, endsOn: '2031-06' }), '4 yr 6 mo left · ends Jun 2031');
  assert.equal(endMonth(1, today), '2027-01');
});

test('advice: interest cost, card first, order, EMI share, prepayment, missing data', () => {
  const debts = [
    { kind: 'home', lender: 'SBI', balance: 3000000, rate: 8.5, emi: 26035 },
    { kind: 'personal', lender: 'Bajaj Finance', balance: 300000, rate: 15, emi: 10500 },
    { kind: 'card', lender: 'HDFC Bank', balance: 40000, rate: 42, emi: 2000 },
    { kind: 'car', lender: 'Axis Bank', balance: 400000, rate: '', emi: 0 },
  ];
  const a = loanAdvice(debts, { income: 90000, spending: 60000, liquid: 500000 });
  const titles = a.map((x) => x.title).join('\n');
  assert.match(titles, /a month goes to interest/);
  assert.match(titles, /Clear credit card balances first/);
  assert.match(titles, /highest rate first/);
  assert.equal(a.find((x) => /highest rate/.test(x.title)).list[0], 'HDFC Bank credit card — 42%');
  assert.match(titles, /EMIs take 43% of your income/);
  assert.match(titles, /Prepaying ₹50,000 on the Bajaj Finance personal loan saves/);
  assert.match(titles, /Home loan tax benefit/);
  assert.match(titles, /Add the EMI and rate/);
  assert.deepEqual(loanAdvice([], {}), []);
});

test('reading Claude’s answer: JSON, loans and merging', () => {
  const data = parseJson('Here you go:\n```json\n{"loans":[{"kind":"Home","lender":"SBI","account":"XXXX1234","balance":"28,45,000","rate":"8.40%","emi":26035,"monthsLeft":214,"endsOn":"2044-10","asOf":"2026-11-30"},{"kind":"bnpl","lender":"Fibe","balance":"1.2L","rate":null,"emi":null}],"suggestions":[{"title":"Prepay","text":"x","saving":123}],"summary":"ok"}\n```');
  const loans = data.loans.map((l) => normaliseLoan(l, '2026-12-24'));
  assert.deepEqual(loans[0], { kind: 'home', name: '', lender: 'SBI', account: '1234', balance: 2845000, rate: 8.4, emi: 26035, months: 214, endsOn: '2044-10', sanctioned: undefined, asOf: '2026-11-30', note: undefined });
  assert.equal(loans[1].kind, 'other');
  assert.equal(loans[1].balance, 120000);
  assert.equal(loans[1].rate, '');
  assert.throws(() => parseJson('no json here'), /no loan data/);

  const existing = [{ id: 'a', kind: 'home', lender: 'SBI', account: '1234', balance: 2900000, rate: 8.5, emi: 26035, name: 'My home loan', source: 'manual' }];
  const m = mergeDebts(existing, loans, 'ai', () => 'new');
  assert.equal(m.added, 1);
  assert.equal(m.updated, 1);
  assert.equal(m.debts[0].balance, 2845000);
  assert.equal(m.debts[0].name, 'My home loan');
  assert.equal(m.debts[0].id, 'a');
  assert.equal(m.debts[1].id, 'new');
});
