// Wealth Ally: totals, allocation, projections and statement reading.
import test from 'node:test';
import assert from 'node:assert/strict';
import { summary, split, fundClass, grow, project, checks, merge, npsExit } from '../js/engines/wealth.js';
import { parseHoldings, findTriple, typeOf, isoDate } from '../js/engines/holdings-import.js';
import { facts, viewState, blankProfile } from '../js/engines/profile.js';

const W = () => ({
  holdings: [
    { id: 'a', type: 'bank', name: 'HDFC savings', value: 200000 },
    { id: 'b', type: 'mf', name: 'Parag Parikh Flexi Cap Fund', value: 300000, invested: 250000 },
    { id: 'c', type: 'mf', name: 'HDFC Liquid Fund', value: 100000, invested: 98000 },
    { id: 'd', type: 'mf', name: 'ICICI Balanced Advantage Fund (Hybrid)', value: 100000 },
    { id: 'e', type: 'ppf', name: 'PPF', value: 400000, details: { openedOn: '2020-04-10', yearly: 150000 } },
    { id: 'f', type: 'crypto', name: 'BTC', value: 50000, invested: 60000 },
    { id: 'g', type: 'nps', name: 'NPS', value: 100000, details: { equityPct: 60 } },
    { id: 'h', type: 'cash', name: 'Ignored', value: 999999, hidden: true },
  ],
  debts: [{ id: 'x', kind: 'card', balance: 50000, emi: 5000 }, { id: 'y', kind: 'home', balance: 2000000, rate: 8.6, emi: 21000 }],
});

test('summary: net worth, quick-access money and allocation', () => {
  const s = summary(W(), 50000);
  assert.equal(s.assets, 1250000);
  assert.equal(s.owed, 2050000);
  assert.equal(s.netWorth, -800000);
  assert.equal(s.liquid, 300000); // bank + liquid fund
  assert.equal(s.coverMonths, 6);
  assert.equal(s.locked, 500000); // PPF + NPS
  const cls = Object.fromEntries(s.byClass.map((c) => [c.id, c.value]));
  assert.equal(cls.equity, 300000 + 60000 + 60000); // flexi cap + 60% hybrid + 60% NPS
  assert.equal(cls.cash, 300000);
  assert.equal(cls.crypto, 50000);
  assert.equal(s.gain, 300000 + 100000 + 50000 - 408000);
});

test('fund classes from scheme names', () => {
  assert.equal(fundClass('Nippon India Liquid Fund'), 'cash');
  assert.equal(fundClass('SBI Magnum Gilt Fund'), 'debt');
  assert.equal(fundClass('Kotak Equity Arbitrage Fund'), 'debt');
  assert.equal(fundClass('HDFC Gold ETF Fund of Fund'), 'gold');
  assert.equal(fundClass('Axis Bluechip Fund'), 'equity');
  assert.deepEqual(split({ type: 'mf', name: 'Multi Asset Allocation Fund', value: 100 }), { equity: 60, debt: 40 });
});

test('grow: deposits at the start of each year, compounded yearly', () => {
  assert.equal(Math.round(grow(0, 100, 10, 2)), 231); // (100×1.1 + 100)×1.1
  assert.equal(Math.round(grow(1000, 0, 10, 1)), 1100);
  assert.equal(Math.round(grow(0, 100, 10, 3, 1)), 133); // one deposit, three years
});

test('Sukanya Samriddhi: deposits for 15 years, matures at 21', () => {
  const p = project({ type: 'ssy', value: 100000, details: { openedOn: '2020-01-15', yearly: 150000, rate: 8.2 } }, new Date('2026-01-15'));
  assert.equal(p.date, '2041-01-15');
  assert.equal(p.contributions, 150000 * 9); // 2026…2034
  assert.ok(p.value > 150000 * 9 * 2, `value ${p.value}`);
  assert.match(p.note, /21 years/);
});

test('PPF past 15 years moves into a 5-year extension', () => {
  const p = project({ type: 'ppf', value: 1000000, details: { openedOn: '2008-06-01', yearly: 0 } }, new Date('2026-01-01'));
  assert.equal(p.date, '2029-03-31'); // opened in FY 2008-09: 15 full years end 31 March 2024
  assert.match(p.note, /first 5-year extension/);
});

test('PPF matures 15 full financial years after the one it was opened in', () => {
  const at = (openedOn) => project({ type: 'ppf', value: 1, details: { openedOn } }, new Date('2026-12-31')).date;
  assert.equal(at('2016-05-10'), '2032-03-31');
  assert.equal(at('2017-03-31'), '2032-03-31');
  assert.equal(at('2017-04-01'), '2033-03-31');
});

test('NPS exit: PFRDA slabs from December 2025', () => {
  assert.deepEqual(npsExit(800000), { lump: 800000, annuity: 0, rule: 'all' });
  assert.deepEqual(npsExit(1000000), { lump: 600000, annuity: 400000, rule: 'middle' });
  assert.equal(npsExit(10000000).lump, 8000000);
  assert.equal(npsExit(10000000, 'govt').lump, 6000000);
  const note = (details) => project({ type: 'nps', value: 5000000, details: { age: 50, ...details } }, new Date('2026-12-31')).note;
  assert.match(note({}), /up to 80%.*at least 20%.*Only 60%/);
  assert.match(note({ sector: 'govt' }), /up to 60%.*at least 40%.*tax-free/);
  assert.match(note({ retireAt: 75 }), /^At 75/);
  assert.equal(project({ type: 'nps', value: 1, details: { age: 50, tier: 'II' } }), null);
});

test('checks: deposit insurance per bank, and quarterly rates that have run out', () => {
  const w = { holdings: [
    { type: 'bank', institution: 'HDFC Bank', value: 300000 }, { type: 'fd', institution: 'HDFC Bank', value: 400000 },
    { type: 'fd', institution: 'India Post (Post Office Savings)', value: 900000 }, { type: 'bank', institution: 'Axis Bank', value: 400000 },
    { type: 'ppf', value: 1000, details: { openedOn: '2020-01-01' } },
  ] };
  const say = (day) => checks(w, summary(w), 0, new Date(day)).map((c) => c.text).join('\n');
  assert.match(say('2027-01-15'), /₹7,00,000 sits with HDFC Bank/);
  assert.doesNotMatch(say('2027-01-15'), /India Post|Axis|every quarter/);
  assert.match(say('2027-04-02'), /every quarter/);
});

test('EPF projects to 58, NPS to 60 with the 60% lump sum noted', () => {
  const e = project({ type: 'epf', value: 500000, details: { age: 30, monthly: 5000 } }, new Date('2026-01-01'));
  assert.equal(e.date.slice(0, 4), '2054');
  const n = project({ type: 'nps', value: 100000, details: { age: 40, monthly: 5000 } }, new Date('2026-01-01'));
  assert.equal(n.date.slice(0, 4), '2046');
  assert.match(n.note, /60%/);
});

test('checks flag card debt and crypto concentration', () => {
  const w = W();
  w.holdings.push({ id: 'z', type: 'crypto', name: 'ETH', value: 200000 });
  const texts = checks(w, summary(w, 50000), 50000).map((c) => c.text).join(' ');
  assert.match(texts, /Credit card/);
  assert.match(texts, /Crypto is/);
});

test('merge updates holdings from the same source and marks ones that disappeared', () => {
  const first = merge([], [{ type: 'mf', isin: 'INF1', name: 'A', value: 10 }, { type: 'mf', isin: 'INF2', name: 'B', value: 20 }], 'cas');
  assert.equal(first.added, 2);
  const second = merge(first.holdings, [{ type: 'mf', isin: 'INF1', name: 'A', value: 15 }], 'cas');
  assert.equal(second.updated, 1);
  assert.equal(second.gone, 1);
  assert.equal(second.holdings.find((h) => h.isin === 'INF1').value, 15);
  assert.equal(second.holdings.find((h) => h.isin === 'INF1').id, first.holdings[0].id);
});

test('CAMS detailed CAS: scheme, folio, closing units, NAV, cost and value', () => {
  const lines = [
    'Consolidated Account Statement', '01-Apr-2026 To 30-Nov-2026',
    'Parag Parikh Mutual Fund',
    'Folio No: 12345678 / 0  KYC: OK  PAN: OK',
    'PP001ZG-Parag Parikh Flexi Cap Fund - Direct Plan Growth - ISIN: INF879O01027(Advisor: DIRECT) Registrar : CAMS',
    'Opening Unit Balance: 1,000.000',
    'Closing Unit Balance: 1,061.234  NAV on 28-Nov-2026: INR 92.1234  Total Cost Value: 85,000.00  Market Value on 28-Nov-2026: INR 97,764.03',
    'HDFC Mutual Fund', 'Folio No: 9988776/45',
    'B123-HDFC Liquid Fund - Direct Plan - Growth Option - ISIN: INF179KB1HK0 (Advisor: DIRECT) Registrar : CAMS',
    'Closing Unit Balance: 10.500 NAV on 28-Nov-2026: INR 5,100.0000',
    'Total Cost Value: 50,000.00 Market Value on 28-Nov-2026: INR 53,550.00',
    'ICICI Prudential Mutual Fund', 'Folio No: 555',
    'X1-ICICI Prudential Technology Fund - Growth - ISIN: INF109K01Z48',
    'Closing Unit Balance: 0.000 NAV on 28-Nov-2026: INR 200.00 Market Value on 28-Nov-2026: INR 0.00',
  ];
  const r = parseHoldings(lines);
  assert.equal(r.kind, 'mf');
  assert.equal(r.holdings.length, 2); // the redeemed fund (0 units) is left out
  const [a, b] = r.holdings;
  assert.equal(a.name, 'Parag Parikh Flexi Cap Fund - Direct Plan Growth');
  assert.equal(a.isin, 'INF879O01027');
  assert.equal(a.units, 1061.234);
  assert.equal(a.value, 97764.03);
  assert.equal(a.invested, 85000);
  assert.equal(a.account, '12345678 / 0');
  assert.equal(a.institution, 'Parag Parikh Mutual Fund');
  assert.equal(b.value, 53550);
  assert.equal(b.asOf, '2026-11-28');
});

test('CDSL e-CAS: ISIN rows with quantity × price = value', () => {
  const r = parseHoldings([
    'CDSL Consolidated Account Statement (CAS)', 'Statement for the period from 01-11-2026 to 30-11-2026',
    'BO ID: 1208160012345678',
    'INE002A01018 RELIANCE INDUSTRIES LTD 25.000 25.000 0.000 0.000 0.000 0.000 1,312.50 32,812.50',
    'INF204KB14I2 NIPPON INDIA ETF NIFTY BEES 100.000 100.000 0.000 0.000 0.000 0.000 285.10 28,510.00',
    'IN0020230010 SGB 2023-24 SR-I 2 2 0 0 0 0 7,650.00 15,300.00',
  ]);
  assert.equal(r.kind, 'cdsl');
  assert.deepEqual(r.holdings.map((h) => [h.type, h.units, h.value]), [['stock', 25, 32812.5], ['stock', 100, 28510], ['bond', 2, 15300]]);
  assert.equal(r.holdings[0].asOf, '2026-11-30');
  assert.equal(r.holdings[0].account, '1208160012345678');
});

test('helpers: triple finder, ISIN kinds, dates', () => {
  assert.deepEqual(findTriple([10, 0, 250.5, 2505]), { units: 10, price: 250.5, value: 2505 });
  assert.equal(findTriple([1, 2, 3]), null);
  assert.equal(typeOf('INF179KB1HK0', 'HDFC Liquid'), 'mf');
  assert.equal(typeOf('INE002A01018', 'Reliance'), 'stock');
  assert.equal(isoDate('28-Nov-2026'), '2026-11-28');
  assert.equal(isoDate('05/01/2026'), '2026-01-05');
});

test('Wealth Ally loans and cash feed the debt and savings modules', () => {
  const p = { ...blankProfile(), income: 100000, expenses: [{ name: 'Rent', amount: 30000, freq: 'monthly', category: 'housing' }] };
  const f = facts(p, W());
  assert.equal(f.debts.length, 2);
  assert.equal(f.debts[1].balance, 2000000);
  assert.equal(f.liquid, 300000);
  const debt = viewState('debt', p, f);
  assert.equal(debt._derived.debts, 'wealth');
  const savings = viewState('savings', p, f);
  assert.equal(savings.current, 300000);
  assert.equal(savings._derived.current, true);
  // Without Wealth Ally data nothing changes.
  assert.equal(facts(p).netWorth, null);
});

test('statement markers: KFintech CAS, NSDL with NPS, fund houses ending in MF', () => {
  const r = parseHoldings([
    'KFINCASWS  Consolidated Account Statement', '01-Jan-2026 To 30-Nov-2026',
    'Quant MF',
    'Folio No: 7788  PAN: ABCDE1234F  KYC: OK',
    'QX12-quant Small Cap Fund - Direct Plan Growth - ISIN: INF966L01689 (Advisor: DIRECT) Registrar : KFINTECH',
    'Closing Unit Balance: 300.000 NAV on 28-Nov-2026: INR 250.00 Total Cost Value: 60,000.00 Market Value on 28-Nov-2026: INR 75,000.00',
  ]);
  assert.equal(r.kind, 'mf');
  assert.equal(r.holdings[0].institution, 'Quant MF');
  assert.equal(r.holdings[0].account, '7788');
  const n = parseHoldings([
    'NSDL Consolidated Account Statement', 'for the period from 01-Nov-2026 to 30-Nov-2026',
    'INE002A01018 RELIANCE INDUSTRIES LTD 10 1,312.50 13,125.00',
    'NPS', 'PRAN ID : 110012345678', 'Portfolio Value (₹) 4,56,789.10',
  ]);
  assert.equal(n.kind, 'nsdl');
  assert.deepEqual(n.holdings.map((h) => [h.type, h.value]), [['stock', 13125], ['nps', 456789.1]]);
});

test('Zerodha Kite holdings and token expiry', async () => {
  const { kiteHoldings, tokenValid } = await import('../js/wealth/kite.js');
  const h = kiteHoldings([
    { tradingsymbol: 'INFY', exchange: 'NSE', isin: 'INE009A01021', quantity: 10, t1_quantity: 2, average_price: 1400, last_price: 1500 },
    { tradingsymbol: 'NIFTYBEES', exchange: 'NSE', isin: 'INF204KB14I2', quantity: 100, t1_quantity: 0, average_price: 250, last_price: 280 },
    { tradingsymbol: 'SGBMAR29-GB', exchange: 'NSE', isin: 'IN0020230184', quantity: 5, average_price: 6000, last_price: 7800 },
    { tradingsymbol: 'SOLD', exchange: 'NSE', isin: 'INE000000000', quantity: 0, last_price: 10 },
  ], '2026-12-24');
  assert.deepEqual(h.map((x) => [x.name, x.type, x.units, x.value, x.invested]), [
    ['INFY', 'stock', 12, 18000, 16800], ['NIFTYBEES', 'stock', 100, 28000, 25000], ['SGBMAR29', 'bond', 5, 39000, 30000],
  ]);
  // Issued 10:00 IST on 24 Dec → valid until 06:00 IST on 25 Dec.
  const k = { accessToken: 'x', tokenAt: '2026-12-24T04:30:00Z' };
  assert.equal(tokenValid(k, new Date('2026-12-25T00:29:00Z')), true);
  assert.equal(tokenValid(k, new Date('2026-12-25T00:31:00Z')), false);
  // Issued 02:00 IST → expires 06:00 the same morning.
  assert.equal(tokenValid({ accessToken: 'x', tokenAt: '2026-12-23T20:30:00Z' }, new Date('2026-12-24T01:00:00Z')), false);
});

test('gold and silver ETFs count as gold', async () => {
  const { split } = await import('../js/engines/wealth.js');
  assert.deepEqual(split({ type: 'stock', name: 'GOLDBEES', value: 100 }), { gold: 100 });
  assert.deepEqual(split({ type: 'stock', name: 'Nippon India Silver ETF', value: 50 }), { gold: 50 });
  assert.deepEqual(split({ type: 'stock', name: 'NIFTYBEES', value: 70 }), { equity: 70 });
});

test('Zerodha Coin mutual funds', async () => {
  const { kiteMfHoldings } = await import('../js/wealth/kite.js');
  const h = kiteMfHoldings([
    { folio: '123456/78', fund: 'Parag Parikh Flexi Cap Fund - Direct Plan', tradingsymbol: 'INF879O01027', average_price: 70, last_price: 96.3245, last_price_date: '2026-12-23', quantity: 500.123 },
    { folio: '9', fund: 'Redeemed fund', tradingsymbol: 'INF000000000', average_price: 10, last_price: 12, quantity: 0 },
  ], '2026-12-24');
  assert.equal(h.length, 1);
  assert.deepEqual([h[0].type, h[0].isin, h[0].account, h[0].asOf, h[0].value, h[0].invested, h[0].key],
    ['mf', 'INF879O01027', '123456/78', '2026-12-23', 48174.1, 35008.61, 'kite|mf|INF879O01027|123456/78']);
});
