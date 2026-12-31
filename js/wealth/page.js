// Wealth Ally: the net-worth page. Everything you own and owe, from connected accounts, imported
// statements and what you type in, with allocation, maturities and checks.
import { el, field, moneyInput, numberInput, textInput, select, stat, toast } from '../ui.js';
import { money, pct } from '../format.js';
import * as store from '../store.js';
import * as profile from '../profile.js';
import { TYPES, TYPE_ORDER, DEBTS, RATES, summary, project, checks, newId, fundClass } from '../engines/wealth.js';
import { connectorsPanel, refreshPrices, SOURCES } from './connectors.js';
import { BANK_GROUPS, BANKS, matchBank, shortBank } from '../engines/banks.js';
import { advicePanel, importLoans, lenderList, tenure, tenureLabel } from './loans.js';

export const wealth = () => store.getWealth();
export function saveWealth(next) {
  store.saveWealth({ holdings: [], debts: [], connections: {}, ...next });
}
const today = () => new Date().toISOString().slice(0, 10);
const dateLabel = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

export function showWealth(main, signal) {
  document.title = 'Wealth Ally · Wealthily';
  const body = el('div', { class: 'wealth' });
  main.replaceChildren(body);
  const rebuild = () => { if (!signal?.aborted) draw(); };

  function draw() {
    const w = wealth();
    const f = profile.facts();
    const s = summary(w, f.spending || 0);
    const empty = !w.holdings.length && !w.debts.length;
    body.replaceChildren(
      el('header', { class: 'tool-head' }, [
        el('p', { class: 'eyebrow' }, 'Wealth Ally'),
        el('h1', {}, 'Everything you own and owe'),
        el('p', { class: 'lede' }, 'Bank accounts, deposits, mutual funds, stocks, NPS, EPF, PPF, Sukanya Samriddhi, crypto and cash in one place. Connect an account, import a statement, or add a holding by hand. It all stays on this device.'),
        el('div', { class: 'btn-row' }, [
          el('button', { type: 'button', class: 'btn', onclick: () => editHolding(null, rebuild) }, 'Add a holding'),
          el('button', { type: 'button', class: 'btn ghost', onclick: () => editDebt(null, rebuild) }, 'Add a loan'),
          el('a', { class: 'btn ghost', href: '#/wealth?connect' , onclick: (e) => { e.preventDefault(); body.querySelector('#connect')?.scrollIntoView({ behavior: 'smooth' }); } }, 'Connect accounts'),
          w.holdings.some((h) => h.isin || h.type === 'crypto') ? el('button', { type: 'button', class: 'btn ghost', onclick: (e) => refresh(e.currentTarget) }, 'Refresh prices') : null,
        ]),
      ]),
      empty ? onboarding(rebuild) : dashboard(w, s, f, rebuild),
      el('section', { class: 'wealth-section', id: 'connect' }, [
        el('h2', {}, empty ? 'Or connect and import' : 'Connect & import'),
        connectorsPanel({ wealth, saveWealth, rebuild }),
      ]),
    );
  }

  async function refresh(btn) {
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = 'Refreshing…';
    try {
      const r = await refreshPrices(wealth(), saveWealth);
      toast(r.updated ? `Updated ${r.updated} price${r.updated > 1 ? 's' : ''}${r.failed ? `; ${r.failed} not found` : ''}${r.problem ? `. ${r.problem}` : ''}` : r.problem || r.message || 'No prices changed');
    } catch (e) {
      toast(e.message || 'Could not refresh prices');
    }
    btn.disabled = false;
    btn.textContent = old;
    rebuild();
  }

  draw();
}

function onboarding(rebuild) {
  return el('section', { class: 'wealth-start' }, [
    el('h2', {}, 'Add what you have'),
    el('p', { class: 'muted' }, 'Pick a kind of holding to add it by hand, or connect and import below. Government schemes like PPF, Sukanya Samriddhi and EPF show what they will be worth at maturity.'),
    el('div', { class: 'type-tiles' }, [
      ...TYPE_ORDER.map((t) => el('button', { type: 'button', class: 'type-tile', onclick: () => editHolding({ type: t }, rebuild) }, [
        el('strong', {}, TYPES[t].label), el('span', { class: 'muted small' }, TYPES[t].hint),
      ])),
      el('button', { type: 'button', class: 'type-tile', onclick: () => editDebt(null, rebuild) }, [el('strong', {}, 'Loan or card'), el('span', { class: 'muted small' }, 'Home, car, personal, education or gold loan, credit card')]),
      el('button', { type: 'button', class: 'type-tile accent', onclick: () => importLoans(rebuild) }, [el('strong', {}, 'Loan statements, read by AI'), el('span', { class: 'muted small' }, 'Upload statements; Claude fills in each loan with its rate and months left, and suggests what to pay off first')]),
    ]),
  ]);
}

function dashboard(w, s, f, rebuild) {
  const cover = s.coverMonths;
  const projections = w.holdings.filter((h) => !h.hidden).map((h) => ({ h, p: project(h) })).filter((x) => x.p).sort((a, b) => a.p.date.localeCompare(b.p.date));
  const notes = checks(w, s, f.spending || 0);
  return el('div', {}, [
    el('div', { class: 'stats' }, [
      stat('Net worth', money(s.netWorth), `${money(s.assets)} owned − ${money(s.owed)} owed`, s.netWorth < 0 ? 'serious' : 'good'),
      stat('Quick-access money', money(s.liquid), cover != null ? `≈ ${cover.toFixed(1)} months of spending` : 'cash, bank and liquid funds', cover != null && cover < 3 ? 'warning' : ''),
      stat('Locked in', money(s.locked), 'EPF, PPF, SSY, NPS, deposits, property'),
      s.invested ? stat('Gain on cost', `${s.gain >= 0 ? '+' : '−'}${money(Math.abs(s.gain))}`, `${pct(s.gainPct, 1)} on ${money(s.invested)} invested`, s.gain >= 0 ? 'good' : 'serious')
        : stat('Loans', money(s.owed), s.emi ? `${money(s.emi)}/mo in EMIs` : `${s.debtCount} loan${s.debtCount === 1 ? '' : 's'}`),
    ]),
    notes.length ? el('div', { class: 'wealth-checks' }, notes.map((n) => el('p', { class: `callout small ${n.level === 'warn' ? 'warning' : ''}` }, n.text))) : null,
    el('div', { class: 'wealth-grid' }, [
      el('section', { class: 'card' }, [
        el('h3', {}, 'Where your money is'),
        s.byClass.length ? el('div', { class: 'alloc', role: 'list' }, s.byClass.map((c) => el('div', { class: 'alloc-row', role: 'listitem' }, [
          el('span', { class: 'alloc-label' }, c.label),
          el('span', { class: 'alloc-track', 'aria-hidden': 'true' }, el('span', { class: 'alloc-fill', style: `width:${Math.max(1, c.share * 100).toFixed(1)}%` })),
          el('span', { class: 'alloc-value' }, money(c.value)),
          el('span', { class: 'alloc-pct' }, pct(c.share)),
        ]))) : el('p', { class: 'muted' }, 'Add holdings to see the split.'),
        el('p', { class: 'muted small' }, 'Hybrid funds count 60% equity, 40% fixed income; NPS by its equity share (50% unless you set it).'),
      ]),
      el('section', { class: 'card' }, [
        el('h3', {}, 'What matures when'),
        projections.length ? el('table', { class: 'mini-table' }, [
          el('thead', {}, el('tr', {}, [el('th', { scope: 'col' }, 'Holding'), el('th', { scope: 'col' }, 'When'), el('th', { scope: 'col', class: 'num' }, 'Worth then')])),
          el('tbody', {}, projections.map(({ h, p }) => el('tr', {}, [
            el('td', {}, [el('button', { type: 'button', class: 'linklike', onclick: () => editHolding(h, rebuild) }, h.name || TYPES[h.type].label), el('div', { class: 'muted small' }, p.note)]),
            el('td', {}, dateLabel(p.date)),
            el('td', { class: 'num' }, money(p.value)),
          ]))),
        ]) : el('p', { class: 'muted' }, 'Add a PPF or Sukanya Samriddhi opening date, a deposit’s maturity date, or your age on EPF and NPS to see what they will be worth.'),
        el('p', { class: 'muted small' }, `Rates used unless you set your own: PPF ${RATES.ppf}%, Sukanya Samriddhi ${RATES.ssy}%, EPF ${RATES.epf}%, NPS ${RATES.nps}% (an assumption). PPF and Sukanya Samriddhi rates are for ${RATES.asOf} and are reset every quarter; EPF is the 2025-26 rate, the latest announced.`),
      ]),
    ]),
    holdingsList(w, s, rebuild),
    debtsList(w, rebuild),
  ]);
}

function holdingsList(w, s, rebuild) {
  const groups = TYPE_ORDER.map((t) => ({ t, items: w.holdings.filter((h) => h.type === t) })).filter((g) => g.items.length);
  return el('section', { class: 'wealth-section' }, [
    el('div', { class: 'row-between' }, [el('h2', {}, `Holdings (${w.holdings.length})`), el('button', { type: 'button', class: 'btn small ghost', onclick: () => editHolding(null, rebuild) }, '+ Add')]),
    ...groups.map(({ t, items }) => {
      const total = items.filter((h) => !h.hidden).reduce((a, h) => a + (+h.value || 0), 0);
      return el('details', { class: 'holding-group', open: true }, [
        el('summary', {}, [el('span', { class: 'hg-name' }, TYPES[t].plural), el('span', { class: 'muted small' }, `${items.length}`), el('span', { class: 'hg-total' }, money(total)), el('span', { class: 'muted small hg-share' }, s.assets ? pct(total / s.assets) : '')]),
        el('ul', { class: 'holdings' }, items.sort((a, b) => (+b.value || 0) - (+a.value || 0)).map((h) => holdingRow(h, rebuild))),
      ]);
    }),
  ]);
}

function holdingRow(h, rebuild) {
  const gain = +h.invested > 0 ? (+h.value || 0) - +h.invested : null;
  const sub = [h.institution, h.account, +h.units ? `${fmtUnits(h.units)} × ${money(+h.price || 0)}` : null].filter(Boolean).join(' · ');
  return el('li', { class: `holding ${h.hidden ? 'is-hidden' : ''} ${h.gone ? 'is-gone' : ''}`.trim() }, [
    el('button', { type: 'button', class: 'holding-main', onclick: () => editHolding(h, rebuild) }, [
      el('span', { class: 'h-name' }, h.name || TYPES[h.type].label),
      el('span', { class: 'h-sub muted small' }, sub || TYPES[h.type].label),
    ]),
    el('span', { class: 'h-value' }, [
      el('strong', {}, money(+h.value || 0)),
      gain != null ? el('span', { class: `small ${gain >= 0 ? 'pos' : 'neg'}` }, `${gain >= 0 ? '+' : '−'}${money(Math.abs(gain))} (${pct(gain / +h.invested, 1)})`) : null,
    ]),
    el('span', { class: 'h-meta muted small' }, [
      el('span', { class: 'chip' }, SOURCES[h.source]?.label || 'Added by you'),
      h.gone ? el('span', { class: 'chip warning' }, 'No longer reported') : null,
      h.hidden ? el('span', { class: 'chip' }, 'Not counted') : null,
      el('span', {}, `Updated ${dateLabel(h.asOf)}`),
    ]),
  ]);
}
const fmtUnits = (u) => (+u >= 100 ? (+u).toLocaleString('en-IN', { maximumFractionDigits: 2 }) : (+u).toLocaleString('en-IN', { maximumFractionDigits: 4 }));

function debtsList(w, rebuild) {
  const owed = w.debts.reduce((t, d) => t + (+d.balance || 0), 0);
  return el('section', { class: 'wealth-section', id: 'loans' }, [
    el('div', { class: 'row-between' }, [
      el('h2', {}, `Loans & cards (${w.debts.length})`),
      el('span', { class: 'row-gap' }, [
        el('button', { type: 'button', class: 'btn small ghost', onclick: () => importLoans(rebuild) }, 'Upload statements'),
        el('button', { type: 'button', class: 'btn small ghost', onclick: () => editDebt(null, rebuild) }, '+ Add'),
      ]),
    ]),
    el('div', { class: 'loans-layout' }, [
      el('div', { class: 'loans-main' }, w.debts.length ? [
        el('ul', { class: 'holdings' }, [...w.debts].sort((a, b) => (+b.balance || 0) - (+a.balance || 0)).map((d) => {
          const t = tenure(d);
          return el('li', { class: 'holding' }, [
            el('button', { type: 'button', class: 'holding-main', onclick: () => editDebt(d, rebuild) }, [
              el('span', { class: 'h-name' }, d.name || DEBTS[d.kind]?.label || 'Loan'),
              el('span', { class: 'h-sub muted small' }, [DEBTS[d.kind]?.label, d.lender, d.account ? `••${d.account}` : null, d.rate !== '' && d.rate != null ? `${d.rate}% a year` : null, +d.emi ? `${money(+d.emi)}/mo` : null].filter(Boolean).join(' · ')),
              t ? el('span', { class: `h-sub small ${Number.isFinite(t.months) ? 'muted' : 'neg'}` }, `${tenureLabel(t)}${t.stated ? '' : ' (worked out)'}`) : null,
            ]),
            el('span', { class: 'h-value' }, el('strong', { class: 'neg' }, `−${money(+d.balance || 0)}`)),
            el('span', { class: 'h-meta muted small' }, [el('span', { class: 'chip' }, SOURCES[d.source]?.label || 'Added by you'), d.asOf ? el('span', {}, `Updated ${dateLabel(d.asOf)}`) : null]),
          ]);
        })),
        el('p', { class: 'muted small' }, `${money(owed)} owed in all. These loans feed the Debt Elimination module.`),
      ] : [
        el('p', { class: 'muted' }, 'No loans added. Add one by hand, or upload your loan statements and Claude fills in each loan with its balance, interest rate, EMI and months left.'),
        el('button', { type: 'button', class: 'btn', onclick: () => importLoans(rebuild) }, 'Upload loan statements'),
      ]),
      advicePanel(w, rebuild),
    ]),
  ]);
}

// ---------- editors ----------

function sheet(title, fields, { onSave, onDelete, note }) {
  const form = el('form', { method: 'dialog', class: 'sheet-body' }, [note ? el('p', { class: 'muted small' }, note) : null, ...fields]);
  const dialog = el('dialog', { class: 'sheet', 'aria-label': title }, [
    el('header', { class: 'sheet-head' }, [el('h2', {}, title), el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => dialog.close() }, '×')]),
    form,
    el('footer', { class: 'sheet-foot' }, [
      onDelete ? el('button', { type: 'button', class: 'btn danger ghost', onclick: () => { if (confirm('Remove this?')) { onDelete(); dialog.close(); } } }, 'Remove') : el('span'),
      el('span', { class: 'row-gap' }, [
        el('button', { type: 'button', class: 'btn ghost', onclick: () => dialog.close() }, 'Cancel'),
        el('button', { type: 'button', class: 'btn', onclick: () => { if (onSave() !== false) dialog.close(); } }, 'Save'),
      ]),
    ]),
  ]);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

/** A dropdown of India's major banks, grouped, with "Other" opening a text box. */
function bankPicker(value, onChange, { label = 'Bank' } = {}) {
  const known = BANKS.includes(value) ? value : matchBank(value);
  const s = el('select', { 'aria-label': label }, [
    el('option', { value: '' }, 'Choose a bank'),
    ...BANK_GROUPS.map(([g, names]) => el('optgroup', { label: g }, names.map((n) => el('option', { value: n }, n)))),
    el('option', { value: '__other' }, 'Other…'),
  ]);
  const other = el('input', { type: 'text', placeholder: 'Bank name', 'aria-label': 'Bank name', autocomplete: 'off' });
  s.value = known || (value ? '__other' : '');
  other.value = known ? '' : value || '';
  other.hidden = s.value !== '__other';
  s.addEventListener('change', () => {
    other.hidden = s.value !== '__other';
    if (!other.hidden) other.focus();
    onChange(s.value === '__other' ? other.value.trim() : s.value);
  });
  other.addEventListener('input', () => onChange(other.value.trim()));
  const wrap = el('div', { class: 'bank-picker' }, [s, other]);
  wrap.input = s;
  if (known && known !== value) queueMicrotask(() => onChange(known));
  return wrap;
}

const ACCOUNT_KINDS = [['savings', 'Savings'], ['current', 'Current']];
const OLD_KINDS = { salary: 'Salary', nre: 'NRE / NRO' };
/** "HDFC Bank savings ••4321" */
const bankName = (h) => `${shortBank(h.institution) || 'Bank'} ${h.details?.kind === 'current' ? 'current' : 'savings'}${/\d{4}$/.test(h.account || '') ? ` ••${String(h.account).slice(-4)}` : ''}`;

const DETAIL_FIELDS = {
  bank: (d, set) => [field('Account type', select(d.kind || 'savings', [...ACCOUNT_KINDS, ...(OLD_KINDS[d.kind] ? [[d.kind, OLD_KINDS[d.kind]]] : [])], (v) => set({ kind: v })))],
  fd: (d, set) => [
    field('Interest rate (% a year)', numberInput(d.rate ?? '', (v) => set({ rate: v }), { step: 0.05, placeholder: String(RATES.fd) })),
    field('Matures on', dateInput(d.maturesOn, (v) => set({ maturesOn: v }))),
  ],
  mf: (d, set, h) => [field('Kind of fund', select(d.cls || '', [['', `Work it out from the name (${({ equity: 'equity', debt: 'debt', hybrid: 'hybrid', cash: 'liquid', gold: 'gold' })[fundClass(h.name, d.category)]})`], ['equity', 'Equity'], ['debt', 'Debt'], ['hybrid', 'Hybrid'], ['cash', 'Liquid / overnight'], ['gold', 'Gold / silver']], (v) => set({ cls: v || undefined })))],
  nps: (d, set) => [
    field('Tier', select(d.tier || 'I', [['I', 'Tier I (pension)'], ['II', 'Tier II (withdrawable)']], (v) => set({ tier: v }))),
    field('Equity share (%)', numberInput(d.equityPct ?? '', (v) => set({ equityPct: v }), { max: 100, placeholder: '50' }), 'Up to 75% in active choice; lower in auto choice as you age.'),
    field('You joined as', select(d.sector || 'other', [['other', 'Private or self-employed'], ['govt', 'Government employee']], (v) => set({ sector: v })), 'Sets how much you can take as cash at the end: up to 80%, or 60% for government employees.'),
    field('Your age', numberInput(d.age ?? '', (v) => set({ age: v }), { max: 84 })),
    field('Take it out at age', numberInput(d.retireAt ?? '', (v) => set({ retireAt: v }), { min: 60, max: 85, placeholder: '60' }), 'You can stay invested until 85.'),
    field('Monthly contribution (you + employer)', moneyInput(d.monthly, (n) => set({ monthly: n }))),
    field('Expected return (% a year)', numberInput(d.rate ?? '', (v) => set({ rate: v }), { step: 0.5, placeholder: String(RATES.nps) })),
  ],
  epf: (d, set) => [
    field('Your age', numberInput(d.age ?? '', (v) => set({ age: v }), { max: 58 })),
    field('Monthly contribution (you + employer’s EPF share)', moneyInput(d.monthly, (n) => set({ monthly: n })), '12% of basic from you, and 3.67% of basic from your employer (the rest goes to EPS pension). Add VPF if you contribute extra.'),
    field('Interest rate (% a year)', numberInput(d.rate ?? '', (v) => set({ rate: v }), { step: 0.05, placeholder: String(RATES.epf) })),
  ],
  ppf: (d, set) => [
    field('Opened on', dateInput(d.openedOn, (v) => set({ openedOn: v })), 'Matures after 15 full financial years, not counting the one you opened it in; you can extend in blocks of 5.'),
    field('You deposit each year', moneyInput(d.yearly, (n) => set({ yearly: n })), '₹500 to ₹1,50,000 a year; counts for the Section 123 deduction (earlier 80C) if you use the old tax regime.'),
    field('Interest rate (% a year)', numberInput(d.rate ?? '', (v) => set({ rate: v }), { step: 0.05, placeholder: String(RATES.ppf) })),
  ],
  ssy: (d, set) => [
    field('Opened on', dateInput(d.openedOn, (v) => set({ openedOn: v })), 'Deposits for 15 years; the account matures 21 years after opening.'),
    field('Daughter’s date of birth', dateInput(d.girlDob, (v) => set({ girlDob: v })), 'The account can be opened until she turns 10.'),
    field('You deposit each year', moneyInput(d.yearly, (n) => set({ yearly: n })), '₹250 to ₹1,50,000 a year. Interest and maturity are tax-free; deposits count for Section 123 (earlier 80C) in the old tax regime.'),
    field('Interest rate (% a year)', numberInput(d.rate ?? '', (v) => set({ rate: v }), { step: 0.05, placeholder: String(RATES.ssy) })),
  ],
  gold: (d, set) => [field('Grams', numberInput(d.grams ?? '', (v) => set({ grams: v }), { step: 0.01 }))],
};
const WITH_UNITS = new Set(['mf', 'stock', 'crypto', 'bond']);
const NAME_LABEL = { cash: 'Name (e.g. Emergency fund at home)', mf: 'Scheme name', stock: 'Company or ETF', crypto: 'Coin (e.g. BTC)', ssy: 'Account name (e.g. Anaya’s SSY)', property: 'Property', epf: 'Name (e.g. EPF at current employer)', nps: 'Name (e.g. NPS Tier I)' };
const PICK_BANK = new Set(['bank', 'fd', 'ppf', 'ssy']);
const INST_LABEL = { bank: 'Bank', fd: 'Bank or post office', mf: 'Fund house (AMC)', stock: 'Broker or depository', nps: 'Pension fund manager', epf: 'Employer', ppf: 'Bank or post office', ssy: 'Bank or post office', crypto: 'Exchange or wallet' };
const ACC_LABEL = { bank: 'Account (last 4 digits)', mf: 'Folio', nps: 'PRAN', epf: 'UAN or member ID', ppf: 'Account number', ssy: 'Account number', stock: 'Demat / client ID' };

export function editHolding(h, rebuild) {
  const isNew = !h?.id;
  const draft = { type: 'bank', name: '', institution: '', account: '', value: 0, invested: 0, units: '', price: '', ...structuredClone(h || {}), details: { ...(h?.details || {}) } };
  const host = el('div', { class: 'sheet-fields' });
  const valueField = moneyInput(draft.value, (n) => { draft.value = n; });
  const setDetail = (patch) => Object.assign(draft.details, patch);
  const syncValue = () => {
    if (+draft.units > 0 && +draft.price > 0) {
      draft.value = Math.round(+draft.units * +draft.price * 100) / 100;
      valueField.input.value = String(draft.value);
    }
  };
  function fill() {
    const t = draft.type;
    host.replaceChildren(...[
      isNew ? field('Kind', select(t, TYPE_ORDER.map((k) => [k, TYPES[k].label]), (v) => { draft.type = v; fill(); }), TYPES[t].hint) : null,
      t === 'bank' ? null : field(NAME_LABEL[t] || 'Name', textInput(draft.name, (v) => { draft.name = v; })),
      INST_LABEL[t] ? field(INST_LABEL[t], PICK_BANK.has(t)
        ? bankPicker(draft.institution || (t === 'bank' ? draft.name : ''), (v) => { draft.institution = v; })
        : textInput(draft.institution, (v) => { draft.institution = v; })) : null,
      t === 'bank' ? DETAIL_FIELDS.bank(draft.details, setDetail)[0] : null,
      ACC_LABEL[t] ? field(ACC_LABEL[t], textInput(draft.account, (v) => { draft.account = v; })) : null,
      WITH_UNITS.has(t) ? el('div', { class: 'two-col' }, [
        field(t === 'crypto' ? 'Quantity' : 'Units', numberInput(draft.units, (v) => { draft.units = v; syncValue(); }, { step: 'any' })),
        field(t === 'mf' ? 'NAV' : 'Price', moneyInput(draft.price, (n) => { draft.price = n; syncValue(); })),
      ]) : null,
      field(t === 'bank' ? 'Balance' : t === 'property' ? 'What it would sell for today' : 'Value today', valueField),
      ['bank', 'cash'].includes(t) ? null : field(t === 'fd' ? 'Amount deposited' : 'Amount you put in (optional)', moneyInput(draft.invested, (n) => { draft.invested = n; }), 'Used to show your gain.'),
      ...(t === 'bank' ? [] : DETAIL_FIELDS[t]?.(draft.details, setDetail, draft) || []),
      el('label', { class: 'check' }, [el('input', { type: 'checkbox', checked: !!draft.hidden, onchange: (e) => { draft.hidden = e.target.checked; } }), ' Don’t count this in my net worth']),
    ].filter(Boolean));
  }
  fill();
  sheet(isNew ? 'Add a holding' : `Edit ${TYPES[draft.type].label.toLowerCase()}`, [host], {
    note: !isNew && draft.source && draft.source !== 'manual' ? `From ${SOURCES[draft.source]?.label || draft.source}. Your edits are kept until the next refresh from there replaces the value.` : null,
    onSave: () => {
      if (draft.type === 'bank') {
        if (!draft.institution) { toast('Choose the bank'); return false; }
        draft.details.kind ||= 'savings';
        draft.name = bankName(draft);
      }
      if (!(+draft.value > 0) && !confirm('The value is 0. Save anyway?')) return false;
      const w = structuredClone(wealth());
      if (draft.type === 'crypto' && !draft.details.symbol && /^[A-Za-z0-9]{2,10}$/.test(draft.name.trim())) draft.details.symbol = draft.name.trim().toUpperCase();
      const item = { ...draft, value: +draft.value || 0, invested: +draft.invested || 0, units: draft.units === '' ? '' : +draft.units, price: +draft.price || '', asOf: isNew || !draft.asOf || draft.source === 'manual' ? today() : draft.asOf };
      if (isNew) w.holdings.push({ ...item, id: newId(), source: 'manual' });
      else w.holdings = w.holdings.map((x) => (x.id === item.id ? item : x));
      saveWealth(w);
      toast(isNew ? 'Added' : 'Saved');
      rebuild();
    },
    onDelete: isNew ? null : () => {
      const w = structuredClone(wealth());
      w.holdings = w.holdings.filter((x) => x.id !== draft.id);
      saveWealth(w);
      rebuild();
    },
  });
}

export function editDebt(d, rebuild) {
  const isNew = !d?.id;
  const draft = { kind: 'home', name: '', lender: '', account: '', balance: 0, rate: '', emi: 0, months: '', ...structuredClone(d || {}) };
  const host = el('div', { class: 'sheet-fields' });
  const worked = el('p', { class: 'hint', 'aria-live': 'polite' });
  const showTenure = () => {
    const t = draft.kind === 'card' ? null : tenure({ ...draft, months: '' });
    worked.textContent = !(+draft.months > 0) && t ? `From the balance, rate and EMI: ${tenureLabel(t)}.` : '';
  };
  const lender = textInput(draft.lender, (v) => { draft.lender = v; }, { placeholder: 'e.g. SBI, Bajaj Finance' });
  lender.setAttribute('list', 'lenders');
  const fill = () => {
    host.replaceChildren(...[
      field('Kind', select(draft.kind, Object.entries(DEBTS).map(([k, v]) => [k, v.label]), (v) => { draft.kind = v; fill(); })),
      field('Lender', lender),
      lenderList(),
      el('div', { class: 'two-col' }, [
        field('Name (optional)', textInput(draft.name, (v) => { draft.name = v; }, { placeholder: DEBTS[draft.kind].label })),
        field(draft.kind === 'card' ? 'Card (last 4 digits)' : 'Loan account (last 4)', textInput(draft.account, (v) => { draft.account = v.replace(/\s/g, '').slice(-4); })),
      ]),
      field(draft.kind === 'card' ? 'Amount due' : 'Outstanding balance', moneyInput(draft.balance, (n) => { draft.balance = n; showTenure(); })),
      el('div', { class: 'two-col' }, [
        field('Interest (% a year)', numberInput(draft.rate, (v) => { draft.rate = v; showTenure(); }, { step: 0.05, placeholder: String(DEBTS[draft.kind].rate) })),
        field(draft.kind === 'card' ? 'Minimum due' : 'EMI per month', moneyInput(draft.emi, (n) => { draft.emi = n; showTenure(); })),
      ]),
      draft.kind === 'card' ? null : field('Months left', numberInput(draft.months, (v) => { draft.months = v; showTenure(); }, { step: 1, placeholder: 'from your statement' }), 'Leave blank to work it out from the balance, rate and EMI.'),
      draft.kind === 'card' ? null : worked,
    ].filter(Boolean));
    showTenure();
  };
  fill();
  sheet(isNew ? 'Add a loan' : 'Edit loan', [host], {
    onSave: () => {
      const w = structuredClone(wealth());
      const item = { ...draft, balance: +draft.balance || 0, emi: +draft.emi || 0, rate: draft.rate === '' ? '' : +draft.rate, months: +draft.months > 0 ? Math.round(+draft.months) : '', asOf: today() };
      if (d && item.months !== (d.months ?? '')) delete item.endsOn; // a changed tenure replaces the statement's end date
      if (isNew) w.debts.push({ ...item, id: newId(), source: 'manual' });
      else w.debts = w.debts.map((x) => (x.id === item.id ? item : x));
      saveWealth(w);
      rebuild();
    },
    onDelete: isNew ? null : () => {
      const w = structuredClone(wealth());
      w.debts = w.debts.filter((x) => x.id !== draft.id);
      saveWealth(w);
      rebuild();
    },
  });
}

function dateInput(value, onChange) {
  const i = el('input', { type: 'date', value: value || '' });
  i.addEventListener('change', () => onChange(i.value || ''));
  return i;
}

/** The Wealth Ally card on the overview. */
export function wealthTeaser() {
  const w = wealth();
  const f = profile.facts();
  const s = summary(w, f.spending || 0);
  const empty = !w.holdings.length && !w.debts.length;
  return el('a', { class: 'wealth-teaser', href: '#/wealth' }, [
    el('span', { class: 'eyebrow' }, 'Wealth Ally'),
    empty
      ? [el('strong', {}, 'See your net worth in one place'), el('span', { class: 'muted' }, 'Banks, mutual funds, stocks, NPS, EPF, PPF, Sukanya Samriddhi, crypto and cash. Connect, import or add by hand →')]
      : [el('strong', {}, `Net worth ${money(s.netWorth)}`), el('span', { class: 'muted' }, `${s.count} holding${s.count === 1 ? '' : 's'}${s.debtCount ? `, ${s.debtCount} loan${s.debtCount === 1 ? '' : 's'}` : ''} · ${money(s.liquid)} quick-access${s.coverMonths != null ? ` (${s.coverMonths.toFixed(1)} months)` : ''} →`)],
  ]);
}
