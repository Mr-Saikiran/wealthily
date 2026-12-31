// Loans in Wealth Ally: read loan statements with Claude, review what it found, and show suggestions
// in the panel beside the loan list.
//
// Files go from this device straight to Anthropic with the user's own API key, the same way the
// analyses do. Text PDFs (password-protected ones too) are read here first and sent as text; scans and
// photos are sent as the PDF or image itself, which Claude can read.
import { el, toast } from '../ui.js';
import { money } from '../format.js';
import * as store from '../store.js';
import * as profile from '../profile.js';
import { ask, MODELS } from '../ai.js';
import { pdfLines } from '../importer.js';
import { DEBTS, summary, newId } from '../engines/wealth.js';
import { loanAdvice, parseJson, normaliseLoan, mergeDebts, tenure, tenureLabel } from '../engines/loans.js';
import { NBFCS, BANKS } from '../engines/banks.js';

const MAX_FILE = 20 * 1024 * 1024;
const MAX_IMAGE = 5 * 1024 * 1024;
const IMAGE_TYPES = { 'image/png': 1, 'image/jpeg': 1, 'image/webp': 1, 'image/gif': 1 };

export const LOAN_SYSTEM = `You read Indian loan documents: loan account statements, repayment or amortisation schedules, sanction letters, foreclosure letters, credit card statements and credit reports (CIBIL, Experian, Equifax, CRIF). You find every loan or card that still has money owed, and then suggest how this person can pay less interest.

Answer with one JSON object and nothing else:
{
  "loans": [{
    "kind": "home" | "car" | "personal" | "education" | "gold" | "card" | "other",
    "name": "short label, e.g. HDFC home loan",
    "lender": "bank or NBFC name",
    "account": "last 4 characters of the loan or card number, or empty",
    "balance": outstanding principal in rupees (number; for a card, the total amount due),
    "rate": interest rate in % a year (number), or null if no document gives it,
    "emi": monthly instalment in rupees (number; for a card, the minimum amount due), or null,
    "monthsLeft": instalments still to pay (number), or null,
    "endsOn": "YYYY-MM" of the last instalment, or null,
    "sanctioned": original loan amount (number), or null,
    "asOf": "YYYY-MM-DD" the balance is as of,
    "note": anything that matters for repayment (floating rate and its benchmark, a rate reset, overdue amount, prepayment or foreclosure charges), or empty
  }],
  "suggestions": [{ "title": "one line", "text": "one to three sentences with rupee amounts and months", "saving": estimated rupees saved (number) or null }],
  "summary": "one or two sentences on the overall position"
}

Rules:
- Use only figures the documents show. Never guess a balance, rate or EMI. If the remaining tenure is not stated, work it out only when balance, rate and EMI are all known; otherwise null.
- Leave out closed loans and accounts with nothing owed. If the same loan appears in several documents, give it once with the latest figures.
- Amounts are plain numbers in rupees (no commas, no ₹, no lakh/crore words).
- Give 3 to 6 suggestions, the biggest saving first, specific to these loans and the numbers given about the person: which loan to prepay first and what a realistic prepayment saves, balance transfer or refinance when a rate is well above what lenders currently offer, clearing card balances, the EMI-to-income ratio, tax effects, and foreclosure charges. No generic advice, no product promotion.
- Tax: the Income-tax Act 2025 applies from 1 April 2026 and renumbered the sections. Give the new number with the old one: Section 22 (earlier 24(b)) for home loan interest, Section 123 (earlier 80C) for principal, Section 129 (earlier 80E) for education loan interest. All three need the old tax regime, except interest on a let-out home.
- Prepayment: RBI's Pre-payment Charges on Loans Directions, 2025 bar charges on floating-rate, non-business loans to individuals sanctioned or renewed on or after 1 January 2026; earlier RBI rules already barred them on floating-rate home loans. For fixed-rate loans the lender's disclosed charge applies, so subtract it from the saving.`;

const readAs64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Files → content blocks for Claude. */
export async function fileBlocks(files, askPassword) {
  const blocks = [];
  const names = [];
  for (const f of files) {
    if (f.size > MAX_FILE) throw new Error(`${f.name} is larger than 20 MB.`);
    const bytes = new Uint8Array(await f.arrayBuffer());
    const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
    names.push(f.name);
    if (isPdf) {
      let lines = null;
      try {
        lines = await pdfLines(bytes, askPassword);
      } catch (e) {
        if (/password/i.test(e.message)) throw e;
        lines = null; // a scan: send the PDF itself
      }
      if (lines && lines.join(' ').length > 200) blocks.push({ type: 'text', text: `<document name="${f.name.replace(/"/g, '')}">\n${lines.join('\n')}\n</document>` });
      else blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: readAs64(bytes) }, title: f.name });
    } else if (IMAGE_TYPES[f.type]) {
      if (f.size > MAX_IMAGE) throw new Error(`${f.name} is larger than 5 MB. Take a smaller photo or a screenshot.`);
      blocks.push({ type: 'text', text: `Image: ${f.name}` }, { type: 'image', source: { type: 'base64', media_type: f.type, data: readAs64(bytes) } });
    } else {
      const text = new TextDecoder().decode(bytes);
      if (/[\x00-\x08]/.test(text.slice(0, 2000))) throw new Error(`${f.name} isn’t a PDF, image, CSV or text file.`);
      blocks.push({ type: 'text', text: `<document name="${f.name.replace(/"/g, '')}">\n${text.slice(0, 300000)}\n</document>` });
    }
  }
  return { blocks, names };
}

/** What Claude is told about the person, besides the files: no names, only the numbers that shape advice. */
export function contextText(w, f, today = new Date().toISOString().slice(0, 10)) {
  const s = summary(w, f.spending || 0);
  const known = (w.debts || []).map((d) => ({ kind: d.kind, lender: d.lender || '', account: d.account || '', balance: +d.balance || 0, rate: d.rate === '' ? null : d.rate, emi: +d.emi || 0, monthsLeft: d.months || null }));
  return [
    `Today is ${today}.`,
    f.income ? `Take-home income: about ₹${Math.round(f.income)} a month.` : 'Monthly income: not known.',
    f.spending ? `Spending: about ₹${Math.round(f.spending)} a month.` : '',
    `Cash and bank balances: ₹${Math.round(s.liquid || 0)}. Investments and savings: ₹${Math.round((s.assets || 0) - (s.liquid || 0))}.`,
    known.length ? `Loans already on record (update these rather than repeating them):\n${JSON.stringify(known)}` : 'No loans on record yet.',
  ].filter(Boolean).join('\n');
}

async function runClaude(content, onProgress, signal) {
  const key = store.apiKey();
  if (!key) throw Object.assign(new Error('Add your Anthropic API key in Settings first.'), { noKey: true });
  const { model, effort } = store.settings();
  const res = await ask({ apiKey: key, model, effort, system: LOAN_SYSTEM, prompt: content, signal, onText: (t) => onProgress?.(t.length) });
  return { data: parseJson(res.text), model: res.model };
}

/** The upload dialog: choose files → Claude reads them → review the loans → save. */
export function importLoans(rebuild) {
  const status = el('p', { class: 'small', 'aria-live': 'polite' });
  const input = el('input', { type: 'file', multiple: true, accept: '.pdf,.csv,.txt,image/png,image/jpeg,image/webp,application/pdf,text/csv,text/plain' });
  const list = el('ul', { class: 'small file-list' });
  input.addEventListener('change', () => list.replaceChildren(...[...input.files].map((f) => el('li', {}, `${f.name} · ${(f.size / 1024).toFixed(0)} KB`))));
  const hasKey = !!store.apiKey();
  const usingModel = MODELS.find((m) => m.id === store.settings().model)?.name || 'Claude';
  let controller = null;

  const go = el('button', { type: 'button', class: 'btn', disabled: !hasKey }, 'Read with Claude');
  const body = el('div', { class: 'sheet-body' }, [
    el('p', {}, 'Upload loan statements, repayment schedules, sanction letters, credit card statements or a credit report (CIBIL, Experian). Claude finds each loan with its balance, interest rate, EMI and months left, then suggests how to pay less interest.'),
    el('label', { class: 'drop' }, [el('strong', {}, 'Choose files'), el('span', { class: 'muted small' }, 'PDF (password-protected is fine), photo or screenshot, CSV'), input]),
    list,
    hasKey
      ? el('p', { class: 'muted small' }, `Uses your API key with ${usingModel}. The files go from this device straight to Anthropic; techswitch.in never sees them. A few statements usually cost a few rupees.`)
      : el('p', { class: 'callout small' }, ['This needs your Anthropic API key. ', el('a', { href: '#/settings', onclick: () => dialog.close() }, 'Add it in Settings'), ', then come back.']),
    status,
  ]);
  const dialog = el('dialog', { class: 'sheet', 'aria-label': 'Read loan statements' }, [
    el('header', { class: 'sheet-head' }, [el('h2', {}, 'Read loan statements with Claude'), el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => dialog.close() }, '×')]),
    body,
    el('footer', { class: 'sheet-foot' }, [el('span'), el('span', { class: 'row-gap' }, [el('button', { type: 'button', class: 'btn ghost', onclick: () => dialog.close() }, 'Cancel'), go])]),
  ]);

  go.addEventListener('click', async () => {
    const files = [...input.files];
    if (!files.length) { status.textContent = 'Choose at least one file.'; return; }
    go.disabled = true;
    controller = new AbortController();
    try {
      status.textContent = 'Reading the files on this device…';
      const { blocks, names } = await fileBlocks(files, async (again) => window.prompt(again ? 'Wrong password. Try again:' : `${files.length > 1 ? 'A file' : 'This file'} is password-protected. Enter its password (it stays on this device).`));
      status.textContent = 'Claude is reading the statements. This can take a minute…';
      const w = store.getWealth();
      const content = [...blocks, { type: 'text', text: `${contextText(w, profile.facts())}\n\nFind the loans in the documents above and answer with the JSON object.` }];
      const { data, model } = await runClaude(content, (n) => { status.textContent = `Claude is reading the statements… (${n.toLocaleString('en-IN')} characters so far)`; }, controller.signal);
      const loans = (Array.isArray(data.loans) ? data.loans : []).map((l) => normaliseLoan(l)).filter((l) => l.balance > 0);
      dialog.close();
      reviewLoans({ loans, suggestions: data.suggestions, summary: data.summary, model, files: names }, rebuild);
    } catch (e) {
      status.replaceChildren(el('span', { class: 'callout serious', role: 'alert' }, e.message || 'Something went wrong.'));
      go.disabled = false;
    }
  });
  dialog.addEventListener('close', () => { controller?.abort(); dialog.remove(); });
  document.body.append(dialog);
  dialog.showModal();
}

function saveAdvice(w, r) {
  const items = (Array.isArray(r.suggestions) ? r.suggestions : []).filter((s) => s && (s.title || s.text)).slice(0, 8)
    .map((s) => ({ title: String(s.title || '').slice(0, 160), text: String(s.text || '').slice(0, 600), saving: +s.saving > 0 ? Math.round(+s.saving) : null }));
  w.loanAdvice = { at: new Date().toISOString(), model: r.model, summary: String(r.summary || '').slice(0, 600), items, files: r.files || [] };
}

/** The loans Claude found, editable, before they're saved. */
export function reviewLoans(r, rebuild) {
  const rows = r.loans.map((l) => ({ ...l, include: true }));
  const kinds = Object.entries(DEBTS).map(([k, v]) => [k, v.label]);
  const cell = (r0, key, { width, numeric = true } = {}) => el('input', {
    type: 'text', inputmode: numeric ? 'decimal' : 'text', value: r0[key] === '' || r0[key] == null ? '' : String(r0[key]), 'aria-label': key, style: width ? `width:${width}` : null,
    oninput: (e) => { r0[key] = numeric ? (e.target.value.trim() === '' ? '' : +e.target.value.replace(/[,%₹\s]/g, '') || 0) : e.target.value; },
  });
  const tbody = el('tbody', {}, rows.map((row) => {
    const tr = el('tr', {}, [
      el('td', {}, el('input', { type: 'checkbox', checked: true, 'aria-label': 'Include', onchange: (e) => { row.include = e.target.checked; tr.classList.toggle('left-out', !row.include); } })),
      el('td', {}, [cell(row, 'lender', { numeric: false }), el('div', { class: 'muted small' }, [row.account ? `••${row.account}` : '', row.note || ''].filter(Boolean).join(' · '))]),
      el('td', {}, (() => { const s = el('select', { 'aria-label': 'Kind', onchange: (e) => { row.kind = e.target.value; } }, kinds.map(([v, t]) => el('option', { value: v }, t))); s.value = row.kind; return s; })()),
      el('td', { class: 'num' }, cell(row, 'balance')),
      el('td', { class: 'num' }, cell(row, 'rate', { width: '5em' })),
      el('td', { class: 'num' }, cell(row, 'emi')),
      el('td', { class: 'num' }, cell(row, 'months', { width: '5em' })),
    ]);
    return tr;
  }));

  const save = () => {
    const keep = rows.filter((x) => x.include).map(({ include, ...l }) => ({ ...l, name: l.name || `${l.lender} ${DEBTS[l.kind]?.label.toLowerCase() || 'loan'}`.trim() }));
    const w = structuredClone(store.getWealth());
    w.debts = w.debts || [];
    w.holdings = w.holdings || [];
    const m = mergeDebts(w.debts, keep, 'ai', newId);
    w.debts = m.debts;
    saveAdvice(w, r);
    store.saveWealth(w);
    toast(keep.length ? `${m.added} loan${m.added === 1 ? '' : 's'} added, ${m.updated} updated` : 'Suggestions saved');
    dialog.close();
    rebuild();
  };

  const dialog = el('dialog', { class: 'review', 'aria-labelledby': 'loan-title' }, [
    el('header', { class: 'review-head' }, [
      el('div', {}, [
        el('h2', { id: 'loan-title' }, rows.length ? `${rows.length} loan${rows.length === 1 ? '' : 's'} found` : 'No loans with money owed were found'),
        el('p', { class: 'muted small' }, `Read by ${modelName(r.model)} from ${r.files.join(', ')}. Check the figures against your statement and fix anything that’s off: blank rates and EMIs can be filled in later. A loan you already have from the same lender and account is updated, not added twice.`),
      ]),
      el('button', { type: 'button', class: 'btn small ghost', onclick: () => dialog.close() }, 'Cancel'),
    ]),
    el('div', { class: 'review-tools' }, r.summary ? el('p', { class: 'small' }, r.summary) : el('span')),
    el('div', { class: 'review-scroll' }, rows.length ? el('table', { class: 'review-table' }, [
      el('thead', {}, el('tr', {}, ['', 'Lender', 'Kind', 'Outstanding ₹', 'Rate %', 'EMI ₹', 'Months left'].map((h) => el('th', { scope: 'col' }, h)))),
      tbody,
    ]) : el('p', { class: 'muted', style: 'padding:20px' }, 'Try a statement that shows the outstanding balance, or add the loan by hand.')),
    el('footer', { class: 'review-foot' }, [el('button', { type: 'button', class: 'btn', onclick: save }, rows.length ? 'Save loans and suggestions' : 'Save suggestions')]),
  ]);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

/** Suggestions only, from the loans already saved (no files). */
async function refreshAdvice(btn, rebuild) {
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = 'Asking Claude…';
  try {
    const w = store.getWealth();
    const { data, model } = await runClaude([{ type: 'text', text: `${contextText(w, profile.facts())}\n\nThere are no documents this time. Return "loans": [] and give suggestions for the loans on record.` }], null);
    const next = structuredClone(w);
    saveAdvice(next, { ...data, model, files: [] });
    store.saveWealth(next);
    rebuild();
  } catch (e) {
    toast(e.message);
    if (e.noKey) location.hash = '#/settings';
    btn.disabled = false;
    btn.textContent = old;
  }
}

const modelName = (id) => (id ? MODELS.find((m) => id.startsWith(m.id))?.name || 'Claude' : 'Claude');

const TONE = { serious: 'serious', warning: 'warning', good: 'good', info: '' };

/** The right-hand panel beside the loan list. */
export function advicePanel(w, rebuild) {
  const f = profile.facts();
  const s = summary(w, f.spending || 0);
  const rules = loanAdvice(w.debts || [], { income: f.income || 0, spending: f.spending || 0, liquid: s.liquid || 0 });
  const ai = w.loanAdvice;
  const hasKey = !!store.apiKey();
  return el('aside', { class: 'loan-advice', 'aria-label': 'Suggestions' }, [
    el('h3', {}, 'Suggestions'),
    ai?.items?.length ? el('div', { class: 'advice-ai' }, [
      el('p', { class: 'muted small' }, `From ${modelName(ai.model)}, ${new Date(ai.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}${ai.files?.length ? ` · ${ai.files.length} file${ai.files.length > 1 ? 's' : ''}` : ''}`),
      ai.summary ? el('p', { class: 'small' }, ai.summary) : null,
      el('ol', { class: 'advice-list' }, ai.items.map((i) => el('li', {}, [
        el('strong', {}, i.title),
        i.saving ? el('span', { class: 'chip good' }, `saves ~${money(i.saving)}`) : null,
        i.text ? el('p', { class: 'small' }, i.text) : null,
      ]))),
    ]) : null,
    rules.length ? el('div', { class: 'advice-rules' }, [
      ai?.items?.length ? el('h4', { class: 'small' }, 'By the numbers') : null,
      el('ul', { class: 'advice-list' }, rules.map((a) => el('li', { class: TONE[a.level] ? `tone-${TONE[a.level]}` : '' }, [
        el('strong', {}, a.title),
        a.list ? el('ol', { class: 'small' }, a.list.map((t) => el('li', {}, t))) : el('p', { class: 'small' }, a.text),
      ]))),
    ]) : el('p', { class: 'muted small' }, 'Add a loan, or upload a statement, to see what to pay off first and what a prepayment saves.'),
    el('div', { class: 'row-gap wrap' }, [
      el('button', { type: 'button', class: 'btn small', onclick: () => importLoans(rebuild) }, 'Upload statements'),
      (w.debts || []).length ? el('button', { type: 'button', class: 'btn small ghost', title: hasKey ? '' : 'Needs your API key in Settings', onclick: (e) => refreshAdvice(e.currentTarget, rebuild) }, ai ? 'Refresh with Claude' : 'Ask Claude') : null,
      (w.debts || []).length ? el('a', { class: 'btn small ghost', href: '#/debt' }, 'Payoff plan') : null,
    ]),
  ]);
}

export function lenderList() {
  return el('datalist', { id: 'lenders' }, [...BANKS, ...NBFCS].map((n) => el('option', { value: n })));
}

export { tenure, tenureLabel };
