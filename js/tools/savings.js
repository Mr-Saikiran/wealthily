import { el, field, moneyInput, numberInput, select, card, stat } from '../ui.js';
import { money, pct, duration, monthLabel, getCurrency } from '../format.js';
import { analyze, GOALS } from '../engines/savings.js';
import { lineChart } from '../chart.js';

// Fixed and variable spending come from Your data until typed over; the hint says which, with a way back.
function derivedHint(s, key, plain, set, rebuild) {
  if (s._derived?.[key]) return s._facts?.spending ? `From your spending: ${key === 'fixed' ? 'housing, EMIs, bills, insurance, family' : 'everything else'}` : plain;
  return el('span', {}, [`${plain}. `, el('button', { type: 'button', class: 'linklike', onclick: () => { set({ [key]: null }); rebuild(); } }, 'Use my spending figure')]);
}

export default {
  id: 'savings',
  n: 5,
  title: 'Automated Savings System',
  tagline: 'Save money without relying on willpower',
  summary: 'A savings hierarchy, the right automatic transfer, account for each goal, and a 3-scenario simulation.',
  example: () => ({ income: 110000, fixed: 52000, variable: 18000, current: 60000, goal: 'home', goalAmount: 800000, stability: 'stable', annualReturn: 6.5 }),
  blank: () => ({ income: 0, fixed: 0, variable: 0, current: 0, goal: 'emergency', goalAmount: 0, stability: 'stable', annualReturn: 6 }),

  form(s, set, rebuild) {
    return el('div', { class: 'form' }, [
      el('div', { class: 'grid-2' }, [
        field('Fixed expenses per month', moneyInput(s.fixed, (n) => set({ fixed: n })), derivedHint(s, 'fixed', 'Rent, EMIs, bills, insurance, school fees', set, rebuild)),
        field('Variable expenses per month', moneyInput(s.variable, (n) => set({ variable: n })), derivedHint(s, 'variable', 'Food, transport, shopping, fun', set, rebuild)),
        field('Current savings', moneyInput(s.current, (n) => set({ current: n })), s._derived?.current ? 'Cash and bank balances from Wealth Ally. Type a number to use your own.' : undefined),
        field('Main goal', select(s.goal, Object.entries(GOALS), (v) => set({ goal: v }))),
        field('Goal amount (optional)', moneyInput(s.goalAmount, (n) => set({ goalAmount: n })), 'For travel, a home down payment, investing or debt'),
        field('Your income is', select(s.stability, [['stable', 'Stable (salary)'], ['variable', 'Variable (freelance, commission)']], (v) => set({ stability: v }))),
        field('Expected yearly return %', numberInput(s.annualReturn, (v) => set({ annualReturn: v }), { min: 0, max: 15, step: 0.5 }), 'Blended, after fees. Keep it modest.'),
      ]),
    ]);
  },

  results(s) {
    const r = analyze(s, getCurrency());
    if (r.empty) return el('p', { class: 'empty' }, 'Enter your monthly net income to design your savings system.');
    const nodes = [];
    nodes.push(el('div', { class: 'stats' }, [
      stat('Left after expenses', money(r.surplus), `${pct(Math.max(0, r.surplusRate))} of income`, r.surplus < 0 ? 'serious' : null),
      stat('Automate', `${pct(r.recRate)} · ${money(r.recAmount)}/mo`, 'recommended payday transfer', 'good'),
      stat('Starter emergency fund', money(r.starter), r.current >= r.starter ? '✓ already there' : `${money(r.starter - r.current)} to go`),
      stat(`Full emergency fund`, money(r.emergencyTarget), `${r.efMonths} months · range ${money(r.emergency3, { compact: true })}–${money(r.emergency6, { compact: true })}`),
    ]));
    if (r.surplus <= 0) nodes.push(el('p', { class: 'callout serious', role: 'alert' }, 'Your expenses use all of your income, so there is nothing left to automate yet. Run the Spending Leak Detector first, then start with even 3–5% on payday.'));
    else if (r.tight) nodes.push(el('p', { class: 'callout warning' }, `Less than 10% of your income is left after expenses. Start at ${pct(r.recRate)} and use the step-up plan below; the Spending Leak Detector can free up more.`));

    nodes.push(card('How the transfer works', el('ul', { class: 'checklist' }, [
      el('li', {}, r.stability === 'variable'
        ? `Move ${pct(r.recRate)} of every payment into savings the day it lands. If money comes in often, use a weekly automatic sweep.`
        : `One automatic transfer of ${money(r.recAmount)} on payday, the same day your salary lands, not at month-end.`),
      el('li', {}, 'Set it up as a standing instruction (or auto-debit) so it happens without you doing anything.'),
      el('li', {}, 'Spend what is left freely: savings are already done, so there is nothing to feel guilty about.'),
    ])));

    nodes.push(card('Your savings hierarchy', el('ol', { class: 'hierarchy' }, r.hierarchy.map((h) => el('li', {}, [
      el('div', { class: 'h-head' }, [el('strong', {}, h.name), h.target ? el('span', { class: 'h-target' }, money(h.target)) : null]),
      el('div', { class: 'small' }, [el('span', { class: 'muted' }, 'Where: '), h.account]),
      el('div', { class: 'muted small' }, h.note),
    ])))));

    const series = r.scenarios.map((sc, i) => ({ name: `${sc.name} (${pct(sc.rate)})`, slot: i + 1, values: sc.points.map((p) => p.balance) }));
    nodes.push(card('Simulation: small, moderate and aggressive', [
      el('div', { class: 'table-wrap' }, el('table', { class: 'compare' }, [
        el('thead', {}, el('tr', {}, [el('th', {}, ''), ...r.scenarios.map((sc) => el('th', { scope: 'col', class: sc.key === 'moderate' ? 'picked' : '' }, [sc.name, sc.key === 'moderate' ? el('span', { class: 'badge good' }, ' ✓ Recommended') : null]))])),
        el('tbody', {}, [
          ['Starting transfer', (sc) => `${money(sc.monthly)}/mo · ${pct(sc.rate)}`],
          ['After 12 months', (sc) => money(sc.at12)],
          ['After 24 months', (sc) => money(sc.at24)],
          ['After 36 months', (sc) => money(sc.at36)],
          ['Emergency fund full', (sc) => (sc.emergencyAt == null ? 'After 3 years' : sc.emergencyAt === 0 ? 'Already' : `${monthLabel(sc.emergencyAt)} (${duration(sc.emergencyAt)})`)],
          ...(r.goal !== 'emergency' && r.goalAmount ? [[`${GOALS[r.goal]} goal reached`, (sc) => (sc.goalAt == null ? 'After 3 years' : sc.goalAt === 0 ? 'Already' : `${monthLabel(sc.goalAt)} (${duration(sc.goalAt)})`)]] : []),
        ].map(([label, f]) => el('tr', {}, [el('th', { scope: 'row' }, label), ...r.scenarios.map((sc) => el('td', { class: sc.key === 'moderate' ? 'picked' : '' }, f(sc)))]))),
      ])),
      lineChart({ series, xLabel: 'Month', xFormat: (i) => (i === 0 ? 'Now' : monthLabel(i)), yFormat: (v, full) => money(v, { compact: !full }), tableEvery: 3 }),
      el('p', { class: 'muted small' }, `Assumes ${pct(r.annualReturn, 1)} a year, compounded monthly, and the transfer rising by 1% of income every 3 months. Returns are not guaranteed; emergency money should sit in low-risk accounts.`),
    ]));

    nodes.push(card('Rules so you never touch the money', el('ul', { class: 'checklist' }, r.rules.map((t) => el('li', {}, t)))));
    nodes.push(card('Plan to gradually increase savings', el('ul', { class: 'checklist' }, r.stepUp.map((t) => el('li', {}, t)))));
    return el('div', { class: 'results-inner' }, nodes);
  },
};
