import { el, field, moneyInput, rowsEditor, card, stat, download } from '../ui.js';
import { money, monthLabel, duration, pct } from '../format.js';
import { analyze, STRATEGIES } from '../engines/debt.js';
import { lineChart } from '../chart.js';

const blankDebt = () => ({ name: '', balance: 0, rate: '', min: 0 });

export default {
  id: 'debt',
  n: 2,
  title: 'Debt Elimination Engine',
  tagline: 'Three strategies compared for your specific situation',
  summary: 'Snowball, avalanche and hybrid payoff plans with interest, dates and a tracking table.',
  example: () => ({
    debts: [
      { name: 'Credit card', balance: 85000, rate: 42, min: 4250 },
      { name: 'Personal loan', balance: 320000, rate: 14, min: 9500 },
      { name: 'Phone EMI', balance: 18000, rate: 16, min: 3000 },
      { name: 'Two-wheeler loan', balance: 60000, rate: 11, min: 2800 },
    ],
    extra: 8000,
    done: {},
  }),
  blank: () => ({ debts: [blankDebt()], extra: 0, done: {} }),

  form(s, set) {
    return el('div', { class: 'form' }, [
      el('div', { class: 'field' }, [
        el('span', { class: 'label' }, 'Your debts'),
        s._derived?.debts === 'wealth' ? el('p', { class: 'callout small' }, [el('strong', {}, `${s.debts.length} loan${s.debts.length > 1 ? 's' : ''} from Wealth Ally`), ' with their balances and rates. ', el('a', { href: '#/wealth' }, 'Edit them there'), ', or change the list below to try other numbers.']) : null,
        s._derived?.debts === 'spending' ? el('p', { class: 'callout small' }, [el('strong', {}, `Found ${s.debts.length} loan${s.debts.length > 1 ? 's' : ''} in your spending`), ` (${money(s.debts.reduce((t, d) => t + (+d.min || 0), 0))}/mo in EMIs). Add each one’s outstanding balance and interest rate to compare payoff plans.`]) : null,
        rowsEditor({
          caption: 'Debts',
          columns: [
            { key: 'name', label: 'Debt', placeholder: 'Credit card' },
            { key: 'balance', label: 'Balance', type: 'money' },
            { key: 'rate', label: 'Rate % / yr', type: 'number', placeholder: '18' },
            { key: 'min', label: 'Min / month', type: 'money' },
          ],
          rows: s.debts,
          blank: blankDebt,
          addLabel: 'Add debt',
          onChange: (debts) => set({ debts, done: {} }),
        }),
      ]),
      field('Extra you can pay each month', moneyInput(s.extra, (n) => set({ extra: n, done: {} })), 'On top of all the minimums. Freed-up minimums roll into the next debt automatically.'),
    ]);
  },

  results(s, set) {
    const r = analyze(s);
    if (r.empty) return el('p', { class: 'empty' }, 'Add at least one debt with a balance to see the three plans.');
    const best = r.results[r.pick];
    const nodes = [];

    nodes.push(el('div', { class: 'stats' }, [
      stat('Total debt', money(r.totalDebt)),
      stat('Monthly payment', money(r.totalMin + r.extra), `${money(r.totalMin)} minimums + ${money(r.extra)} extra`),
      stat('Debt-free', best.finished ? monthLabel(best.months) : 'Not on this budget', best.finished ? `in ${duration(best.months)} with ${STRATEGIES[r.pick].name.toLowerCase()}` : null),
      stat('Interest saved', r.minimumsOnly.finished && best.finished ? money(r.minimumsOnly.totalInterest - best.totalInterest) : '—', 'vs paying only minimums'),
    ]));

    if (r.underwater) {
      nodes.push(el('p', { class: 'callout serious', role: 'alert' }, `Your payments (${money(r.totalMin + r.extra)}) don’t cover this month’s interest (${money(r.firstMonthInterest)}). The balance grows every month. Raise the extra payment or ask lenders about a lower rate or consolidation.`));
    }

    const reason = {
      'small-gap': `Snowball costs only ${money(r.gap)} more interest than avalanche here, so the early wins are almost free.`,
      'hybrid-close': `Hybrid keeps most of avalanche’s savings (only ${money(r.hybridGap)} more) and clears your first debt in month ${r.firstWin.hybrid}.`,
      'avalanche-saves': `Avalanche saves ${money(r.gap)} in interest compared with snowball, which is worth the slower first win.`,
      never: 'At this payment the debts never reach zero. Increase the extra amount until every plan finishes.',
    }[r.reason];
    nodes.push(el('div', { class: 'callout good' }, [el('strong', {}, `Recommended: ${STRATEGIES[r.pick].name}. `), reason]));

    // comparison table
    const keys = Object.keys(STRATEGIES);
    const row = (label, f) => el('tr', {}, [el('th', { scope: 'row' }, label), ...keys.map((k) => el('td', { class: k === r.pick ? 'picked' : '' }, f(r.results[k], k)))]);
    nodes.push(card('Strategy comparison', el('div', { class: 'table-wrap' }, el('table', { class: 'compare' }, [
      el('thead', {}, el('tr', {}, [el('th', {}, ''), ...keys.map((k) => el('th', { scope: 'col', class: k === r.pick ? 'picked' : '' }, [STRATEGIES[k].name, k === r.pick ? el('span', { class: 'badge good' }, ' ✓ Pick') : null]))])),
      el('tbody', {}, [
        row('Rule', (_, k) => STRATEGIES[k].rule),
        row('Repayment order', (x) => el('ol', { class: 'tight' }, x.payoffOrder.map((d) => el('li', {}, `${d.name}${d.month ? ` · ${monthLabel(d.month)}` : ''}`)))),
        row('Monthly payment', (x) => money(x.monthlyPayment)),
        row('Total interest', (x) => (x.finished ? money(x.totalInterest) : '—')),
        row('Debt-free date', (x) => (x.finished ? `${monthLabel(x.months)} (${duration(x.months)})` : 'Never at this payment')),
        row('First debt cleared', (x) => (x.payoffOrder[0]?.month ? `Month ${x.payoffOrder[0].month}` : '—')),
        row('Advantages', (_, k) => el('ul', { class: 'tight' }, STRATEGIES[k].pros.map((p) => el('li', {}, p)))),
        row('Disadvantages', (_, k) => el('ul', { class: 'tight' }, STRATEGIES[k].cons.map((p) => el('li', {}, p)))),
      ]),
    ]))));

    // chart: total balance over time, one line per strategy
    const len = Math.max(...keys.map((k) => r.results[k].schedule.length));
    if (len > 1 && len < 600) {
      const series = keys.map((k, i) => {
        const sch = r.results[k].schedule;
        return { name: STRATEGIES[k].name, slot: i + 1, values: [r.totalDebt, ...Array.from({ length: len }, (_, m) => (m < sch.length ? sch[m].total : null))] };
      });
      nodes.push(card('Balance over time', lineChart({
        series,
        xLabel: 'Month',
        xFormat: (i) => (i === 0 ? 'Now' : monthLabel(i)),
        yFormat: (v, full) => money(v, { compact: !full }),
        tableEvery: len > 36 ? 6 : 3,
      })));
    }

    // monthly plan + tracking table for the picked strategy
    if (best.finished) {
      const done = s.done || {};
      const doneCount = Object.values(done).filter(Boolean).length;
      const table = el('table', { class: 'tracker' }, [
        el('thead', {}, el('tr', {}, [el('th', { scope: 'col' }, 'Paid'), el('th', { scope: 'col' }, 'Month'), ...best.debts.map((d) => el('th', { scope: 'col', class: 'num' }, d.name)), el('th', { scope: 'col', class: 'num' }, 'Interest'), el('th', { scope: 'col', class: 'num' }, 'Left to pay')])),
        el('tbody', {}, best.schedule.map((m) =>
          el('tr', { class: done[m.month] ? 'is-done' : '' }, [
            el('td', {}, el('input', { type: 'checkbox', checked: !!done[m.month], 'aria-label': `Mark ${monthLabel(m.month)} as paid`, onchange: (e) => set({ done: { ...done, [m.month]: e.target.checked } }) })),
            el('th', { scope: 'row' }, monthLabel(m.month)),
            ...m.payments.map((p, j) => el('td', { class: 'num' }, p ? [money(p), m.balances[j] === 0 && (m.month === 1 || best.schedule[m.month - 2].balances[j] > 0) ? el('span', { class: 'badge good' }, ' ✓ paid off') : null] : '—')),
            el('td', { class: 'num muted' }, money(m.interest)),
            el('td', { class: 'num' }, money(m.total)),
          ]),
        )),
      ]);
      const csv = () => {
        const head = ['Month', ...best.debts.map((d) => `${d.name} payment`), 'Interest', 'Remaining'];
        const lines = best.schedule.map((m) => [monthLabel(m.month), ...m.payments.map((p) => p.toFixed(2)), m.interest.toFixed(2), m.total.toFixed(2)]);
        download('debt-plan.csv', [head, ...lines].map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv');
      };
      nodes.push(card(`Your monthly plan · ${STRATEGIES[r.pick].name}`, [
        el('ol', { class: 'steps' }, [
          el('li', {}, `Every month, pay the minimum on every debt (${money(r.totalMin)} in total).`),
          el('li', {}, `Send the extra ${money(r.extra)} to ${best.payoffOrder[0].name}. When it’s paid off, add its minimum to the extra and move to the next debt.`),
          el('li', {}, `Order: ${best.payoffOrder.map((d) => d.name).join(' → ')}.`),
          el('li', {}, 'Set every payment to auto-debit a day after payday, and tick each month below when it’s done.'),
        ]),
        el('div', { class: 'row-between' }, [el('p', { class: 'muted' }, `${doneCount} of ${best.schedule.length} months done${doneCount ? ` · ${pct(doneCount / best.schedule.length)}` : ''}`), el('button', { type: 'button', class: 'btn ghost small', onclick: csv }, 'Download CSV')]),
        el('div', { class: 'table-wrap tall' }, table),
      ]));
    }
    return el('div', { class: 'results-inner' }, nodes);
  },
};
