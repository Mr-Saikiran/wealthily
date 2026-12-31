import { el, field, select, card, stat, copyText, download, toast, debounce } from './ui.js';
import { CURRENCIES, setCurrency, money, pct } from './format.js';
import * as profile from './profile.js';
import { viewState, profilePatch, resetModule } from './engines/profile.js';
import { GROUPS, MODULES, insight, rank } from './engines/insights.js';
import * as store from './store.js';
import { PROMPTS } from './prompts.js';
import { render as renderMarkdown } from './markdown.js';
import { ask, MODELS, EFFORTS } from './ai.js';
import { initNative, setBarStyle } from './native.js';
import income from './tools/income.js';
import debt from './tools/debt.js';
import spending from './tools/spending.js';
import salary from './tools/salary.js';
import savings from './tools/savings.js';
import hustle from './tools/hustle.js';
import { showWealth, wealthTeaser } from './wealth/page.js';
import { handleReturn as aaReturn } from './wealth/aa.js';
import { handleReturn as kiteReturn } from './wealth/kite.js';
import { lockCard } from './lock.js';
import { showPrivacy } from './privacy.js';

const TOOLS = [income, debt, spending, salary, savings, hustle];
const byId = Object.fromEntries(TOOLS.map((t) => [t.id, t]));
profile.registerExamples(TOOLS);
const main = document.getElementById('main');
const nav = document.getElementById('tool-nav');
let current = null; // aborts a running Claude request when leaving a page

setCurrency(store.settings().currency);
initNative();

// ---------- theme ----------
// Light and dark share techswitch.in's "mode" setting; dark cyan is Wealthily's own (stored as a dark mode too).
const THEMES = [['system', 'Match my device'], ['light', 'Light'], ['dark', 'Dark'], ['cyan', 'Dark cyan']];
const THEME_KEY = 'wealthily:theme';
const themeBtn = document.getElementById('theme-toggle');
const themeColor = document.querySelector('meta[name="theme-color"]');
function currentTheme() {
  try {
    if (localStorage.getItem(THEME_KEY) === 'cyan') return 'cyan';
    const m = localStorage.getItem('mode');
    return m === 'dark' || m === 'light' ? m : 'system';
  } catch { return 'system'; }
}
function applyTheme(theme) {
  const d = document.documentElement;
  try {
    localStorage.setItem(THEME_KEY, theme);
    if (theme === 'system') localStorage.removeItem('mode');
    else localStorage.setItem('mode', theme === 'light' ? 'light' : 'dark');
  } catch {}
  if (theme === 'cyan') d.dataset.theme = 'cyan'; else delete d.dataset.theme;
  if (theme === 'system') delete d.dataset.mode; else d.dataset.mode = theme === 'light' ? 'light' : 'dark';
  const dark = theme === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : theme !== 'light';
  themeColor?.setAttribute('content', theme === 'cyan' ? '#04181c' : dark ? '#0d110f' : '#0f3d2e');
  const next = nextTheme(theme, dark);
  const label = Object.fromEntries(THEMES)[next];
  themeBtn.setAttribute('aria-label', `Theme: ${theme === 'system' ? (dark ? 'dark' : 'light') : Object.fromEntries(THEMES)[theme]}. Switch to ${label}`);
  themeBtn.title = `Switch to ${label.toLowerCase()}`;
  themeBtn.dataset.theme = theme;
  setBarStyle(dark);
}
// The button cycles light → dark → dark cyan → light.
const nextTheme = (theme, dark) => (theme === 'cyan' ? 'light' : theme === 'dark' || (theme === 'system' && dark) ? 'cyan' : 'dark');
applyTheme(currentTheme());
themeBtn.addEventListener('click', () => {
  const t = themeBtn.dataset.theme;
  const dark = t === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : t !== 'light';
  applyTheme(nextTheme(t, dark));
});

// ---------- navigation ----------
// Overview and Your data first, then the modules grouped by what they help with.
const GROUP_ICON = { cut: '↘', save: '◎', earn: '↗' };
nav.replaceChildren(
  el('a', { href: '#/', 'data-route': '', class: 'nav-top' }, [el('span', { class: 'ico', 'aria-hidden': 'true' }, '⌂'), el('span', {}, 'Overview')]),
  el('a', { href: '#/wealth', 'data-route': 'wealth', class: 'nav-top' }, [el('span', { class: 'ico', 'aria-hidden': 'true' }, '◈'), el('span', {}, 'Wealth Ally')]),
  el('a', { href: '#/data', 'data-route': 'data', class: 'nav-top' }, [el('span', { class: 'ico', 'aria-hidden': 'true' }, '▤'), el('span', {}, 'Your data')]),
  ...GROUPS.map((g) => el('details', { class: 'nav-group', open: true }, [
    el('summary', {}, [el('span', { class: 'ico', 'aria-hidden': 'true' }, GROUP_ICON[g.id]), el('span', {}, g.label)]),
    ...TOOLS.filter((t) => MODULES[t.id].group === g.id).map((t) => el('a', { href: `#/${t.id}`, 'data-id': t.id }, [el('span', { class: 'n' }, String(t.n)), el('span', {}, t.title)])),
  ])),
);
// The groups only fold in the desktop sidebar; on a phone the nav is one row of chips and must stay open.
const wide = matchMedia('(min-width: 1024px)');
const unfold = () => { if (!wide.matches) for (const d of nav.querySelectorAll('.nav-group')) d.open = true; };
wide.addEventListener('change', unfold);
for (const d of nav.querySelectorAll('.nav-group')) d.addEventListener('toggle', unfold);

function route() {
  current?.abort();
  current = null;
  const id = location.hash.replace(/^#\/?/, '').split('?')[0];
  for (const a of document.querySelectorAll('[data-id]')) a.toggleAttribute('aria-current', a.dataset.id === id);
  for (const a of document.querySelectorAll('[data-route]')) a.toggleAttribute('aria-current', a.dataset.route === id);
  if (byId[id]) showTool(byId[id]);
  else if (id === 'settings') showSettings();
  else if (id === 'privacy') showPrivacy(main);
  else if (id === 'data') showData();
  else if (id === 'wealth') { current = new AbortController(); showWealth(main, current.signal); }
  else showHome();
  window.scrollTo({ top: 0 });
  main.focus({ preventScroll: true });
}
window.addEventListener('hashchange', route);

// ---------- shared data ----------
const fromLabel = { entered: 'entered by you', sources: 'from your income sources', statement: 'from your statement', none: 'not added yet' };

function exampleBanner() {
  return el('p', { class: 'callout example-banner', hidden: !profile.isExample() }, [
    el('strong', {}, 'Example data. '), 'Every module is showing one example person. ',
    el('a', { href: '#/data' }, 'Add your own statement or numbers'), ' and all six analyses update from it.',
  ]);
}

// The strip at the top of every module: the numbers it is using and where they came from.
function dataBar() {
  const f = profile.facts();
  const st = f.statement;
  return el('div', { class: 'data-bar' }, [
    el('div', { class: 'data-bar-head' }, [el('span', { class: 'label' }, profile.isExample() ? 'Shared data (example)' : 'Using your data'), el('a', { class: 'btn ghost small', href: '#/data' }, profile.isExample() ? 'Add yours' : 'Edit data')]),
    el('dl', { class: 'data-facts' }, [
      el('div', {}, [el('dt', {}, 'Income'), el('dd', {}, f.income ? `${money(f.income)}/mo` : '—'), el('dd', { class: 'muted small' }, fromLabel[f.incomeFrom])]),
      el('div', {}, [el('dt', {}, 'Spending'), el('dd', {}, f.spending ? `${money(f.spending)}/mo` : '—'), el('dd', { class: 'muted small' }, f.spendingFrom === 'none' ? 'not added yet' : `from ${f.spendingFrom}`)]),
      el('div', {}, [el('dt', {}, 'Left over'), el('dd', { class: f.surplus < 0 ? 'neg' : '' }, f.income ? `${money(f.surplus)}/mo` : '—'), st ? el('dd', { class: 'muted small' }, `${st.total} transactions`) : null]),
    ]),
  ]);
}

// ---------- overview ----------
const view = { q: '', sort: 'recommended', group: 'all', status: 'all', by: 'group' };
const PRIORITY = ['', 'Low priority', 'Medium priority', 'High priority'];
const prioIcon = (n) => el('span', { class: `prio p${n}`, 'aria-hidden': 'true' }, [el('i'), el('i'), el('i')]);

function moduleItems() {
  const p = profile.get();
  const f = profile.facts();
  return rank(TOOLS.map((t) => {
    let ins;
    try { ins = insight(t.id, viewState(t.id, p, f), f); } catch (e) { console.error(e); ins = { status: 'needs', headline: t.tagline, need: 'Open to see the result', impact: 0 }; }
    return { tool: t, meta: MODULES[t.id], ...ins };
  }), f.income);
}

function moduleCard(it, compact = false) {
  const t = it.tool;
  return el('article', { class: `mod${compact ? ' compact' : ''}` }, [
    el('h3', {}, el('a', { href: `#/${t.id}` }, [t.title, el('span', { class: 'arrow', 'aria-hidden': 'true' }, ' →')])),
    el('p', { class: 'mod-headline' }, it.headline),
    !compact && it.detail ? el('p', { class: 'mod-detail' }, it.detail) : null,
    !compact ? el('p', { class: 'muted small' }, t.summary) : null,
    el('ul', { class: 'tags', 'aria-label': 'Uses' }, [el('li', { class: 'tag group' }, GROUPS.find((g) => g.id === it.meta.group).label), ...it.meta.uses.map((u) => el('li', { class: 'tag' }, u))]),
    el('p', { class: 'mod-meta' }, [
      it.status === 'ready'
        ? el('span', { class: 'badge good' }, [el('span', { 'aria-hidden': 'true' }, '✓'), ' Ready'])
        : el('span', { class: 'badge warning' }, [el('span', { 'aria-hidden': 'true' }, '!'), ` Needs: ${it.need ? it.need.charAt(0).toLowerCase() + it.need.slice(1) : 'more details'}`]),
      el('span', { class: 'meta-item' }, [prioIcon(it.priority), PRIORITY[it.priority]]),
      it.impact >= 1 ? el('span', { class: 'meta-item' }, [el('span', { 'aria-hidden': 'true' }, '≈'), ` ${money(it.impact)}/mo at stake`]) : null,
      el('span', { class: 'meta-item' }, [el('span', { 'aria-hidden': 'true' }, '◷'), ` ${it.meta.minutes} min`]),
    ]),
  ]);
}

function showHome() {
  document.title = 'Wealthily: your money, analysed six ways';
  const f = profile.facts();
  const items = moduleItems();
  const listHost = el('div', { class: 'mod-list', 'aria-live': 'polite' });
  const count = el('span', { class: 'count' });

  const draw = () => {
    const q = view.q.trim().toLowerCase();
    let list = items.filter((it) => (view.group === 'all' || it.meta.group === view.group) && (view.status === 'all' || it.status === view.status)
      && (!q || `${it.tool.title} ${it.tool.summary} ${it.headline} ${it.meta.uses.join(' ')}`.toLowerCase().includes(q)));
    const sorters = { recommended: (a, b) => b.score - a.score, impact: (a, b) => b.impact - a.impact, az: (a, b) => a.tool.title.localeCompare(b.tool.title), order: (a, b) => a.tool.n - b.tool.n };
    list = [...list].sort(sorters[view.sort]);
    count.textContent = `(${list.length})`;
    if (!list.length) return listHost.replaceChildren(el('p', { class: 'empty' }, 'No analyses match. Clear the search or filters.'));
    const sections = view.by === 'group' ? GROUPS.map((g) => [g.label, g.blurb, list.filter((it) => it.meta.group === g.id)])
      : view.by === 'status' ? [['Ready', 'Worked out from your data', list.filter((it) => it.status === 'ready')], ['Needs a few details', 'Add what is missing to unlock these', list.filter((it) => it.status !== 'ready')]]
      : view.by === 'priority' ? [3, 2, 1].map((n) => [PRIORITY[n], '', list.filter((it) => it.priority === n)])
      : [[null, null, list]];
    listHost.replaceChildren(...sections.filter(([, , xs]) => xs.length).map(([label, blurb, xs]) => el('section', { class: 'mod-section' }, [
      label ? el('h3', { class: 'mod-section-title' }, [label, el('span', { class: 'muted' }, ` · ${xs.length}`), blurb ? el('span', { class: 'muted small blurb' }, blurb) : null]) : null,
      ...xs.map((it) => moduleCard(it)),
    ])));
  };

  const labeled = (label, control) => el('label', { class: 'ctl' }, [el('span', {}, label), control]);
  const sel = (key, options) => {
    const s = el('select', { onchange: () => { view[key] = s.value; draw(); } }, options.map(([v, l]) => el('option', { value: v }, l)));
    s.value = view[key];
    return s;
  };
  const search = el('input', { type: 'search', placeholder: 'Search names, findings or data used', 'aria-label': 'Find an analysis by name', value: view.q, oninput: () => { view.q = search.value; draw(); } });

  const top = [...items].sort((a, b) => b.score - a.score).slice(0, 3);
  const st = f.statement;
  main.replaceChildren(
    el('header', { class: 'tool-head overview-head' }, [
      el('p', { class: 'eyebrow' }, 'Overview'),
      el('h1', {}, 'Your money, analysed six ways'),
      el('p', { class: 'lede' }, 'Add your numbers once, by importing a bank or expense-app statement or typing them in. Every module works from the same data: spending leaks, debt payoff, a savings system, income streams, salary scripts and side-hustle ideas.'),
      el('div', { class: 'btn-row' }, [
        el('a', { class: 'btn', href: '#/data' }, profile.isExample() ? 'Add your data' : 'Edit your data'),
        el('button', { type: 'button', class: 'btn ghost', onclick: () => how.toggleAttribute('open') }, 'How it works'),
      ]),
    ]),
    exampleBanner(),
    wealthTeaser(),
    el('section', { class: 'snapshot', 'aria-label': 'Snapshot' }, [
      el('div', { class: 'stats' }, [
        stat('Income', f.income ? `${money(f.income)}/mo` : '—', fromLabel[f.incomeFrom]),
        stat('Spending', f.spending ? `${money(f.spending)}/mo` : '—', f.income && f.spending ? `${pct(f.spending / f.income)} of income` : f.spendingFrom === 'none' ? 'not added yet' : `from ${f.spendingFrom}`),
        stat('Left over', f.income ? `${money(f.surplus)}/mo` : '—', f.income ? `${pct(Math.max(0, f.surplus) / f.income)} could be saved` : null, f.income && f.surplus < 0 ? 'serious' : f.surplus > 0 ? 'good' : null),
        stat('Loan EMIs', f.emi ? `${money(f.emi)}/mo` : '—', f.emi && f.income ? `${pct(f.emi / f.income)} of income` : 'none found', f.income && f.emi / f.income > 0.4 ? 'serious' : null),
      ]),
      st ? el('p', { class: 'muted small' }, `From ${st.total} statement transactions over ${st.days} days${st.attention ? `; ${st.attention} need a look in Your data` : ''}.`) : null,
    ]),
    el('div', { class: 'overview-grid' }, [
      el('section', { class: 'catalog', 'aria-labelledby': 'catalog-title' }, [
        el('h2', { id: 'catalog-title' }, ['Analyses ', count]),
        el('div', { class: 'catalog-controls' }, [
          el('div', { class: 'ctl-row two' }, [el('label', { class: 'ctl grow' }, [el('span', { class: 'sr-only' }, 'Search'), search]), labeled('Sort by', sel('sort', [['recommended', 'Recommended'], ['impact', 'Money at stake'], ['order', 'Tool order'], ['az', 'A–Z']]))]),
          el('div', { class: 'ctl-row' }, [
            labeled('Goal', sel('group', [['all', 'All goals'], ...GROUPS.map((g) => [g.id, g.label])])),
            labeled('Status', sel('status', [['all', 'All'], ['ready', 'Ready'], ['needs', 'Needs details']])),
            labeled('Group by', sel('by', [['group', 'Goal'], ['priority', 'Priority'], ['status', 'Status'], ['none', 'No grouping']])),
          ]),
        ]),
        listHost,
      ]),
      el('aside', { class: 'start-here', 'aria-labelledby': 'start-title' }, [
        el('h2', { id: 'start-title' }, 'Start here'),
        el('p', { class: 'muted small' }, 'The three that matter most for your numbers right now.'),
        ...top.map((it) => moduleCard(it, true)),
      ]),
    ]),
  );
  const how = el('details', { class: 'how' }, [
    el('summary', {}, 'How it works'),
    el('ol', { class: 'how-steps' }, [
      el('li', {}, [el('strong', {}, 'Add your data once. '), 'Import a PDF or CSV statement (or a link to one), or type your income and expenses. Duplicates and transfers are caught for you to check.']),
      el('li', {}, [el('strong', {}, 'Every module uses it. '), 'Spending, savings, debt, income and salary read the same numbers; EMIs, income sources and your salary are picked up from the statement.']),
      el('li', {}, [el('strong', {}, 'Fill the gaps, then ask Claude. '), 'Each module asks only for what it still needs, calculates on your device, and can build an expert prompt for Claude with your numbers.']),
    ]),
    el('p', { class: 'muted small' }, 'Your data stays in this browser. It is only sent to Anthropic when you run a Claude analysis with your own key. Wealthily is for education and planning, not licensed financial advice.'),
  ]);
  main.querySelector('.overview-head').after(how);
  draw();
}

// ---------- your data ----------
function showData() {
  document.title = 'Your data · Wealthily';
  const spendingTool = byId.spending;
  const formHost = el('div');
  const summaryHost = el('div', { class: 'results', 'aria-live': 'polite' });
  const banner = exampleBanner();
  const getState = () => viewState('spending', profile.get(), profile.facts());
  const renderSummary = () => {
    const f = profile.facts();
    const items = moduleItems();
    summaryHost.replaceChildren(
      el('div', { class: 'stats' }, [
        stat('Income', f.income ? `${money(f.income)}/mo` : '—', fromLabel[f.incomeFrom]),
        stat('Spending', f.spending ? `${money(f.spending)}/mo` : '—', f.spendingFrom === 'none' ? 'not added yet' : `from ${f.spendingFrom}`),
        stat('Left over', f.income ? `${money(f.surplus)}/mo` : '—', null, f.income && f.surplus < 0 ? 'serious' : null),
        stat('Loan EMIs', f.emi ? `${money(f.emi)}/mo` : '—', f.debts.length ? `${f.debts.length} loan${f.debts.length > 1 ? 's' : ''} found` : 'none found'),
      ]),
      card('What each module found', el('div', { class: 'mod-list' }, items.sort((a, b) => b.score - a.score).map((it) => moduleCard(it, true)))),
      f.sources.length ? card('Income found in the statement', [
        el('ul', {}, f.sources.map((s) => el('li', {}, `${s.name}: ${money(s.monthly)}/mo`))),
        el('p', { class: 'muted small' }, 'The Income Stream Map starts from these until you edit its list.'),
      ]) : null,
    );
  };
  const rerender = debounce(renderSummary, 180);
  function set(patch) {
    const p = typeof patch === 'function' ? patch(getState()) : patch;
    profile.update(profilePatch('spending', p));
    banner.hidden = !profile.isExample();
    rerender();
  }
  const rebuildForm = () => formHost.replaceChildren(spendingTool.dataForm(getState(), set, rebuildForm));
  main.replaceChildren(
    el('header', { class: 'tool-head' }, [
      el('p', { class: 'eyebrow' }, 'Your data'),
      el('h1', {}, 'One set of numbers for every module'),
      el('p', { class: 'lede' }, 'Import a statement or type your income and spending. The six analyses all read from here; each asks only for the extra details it needs.'),
    ]),
    banner,
    el('div', { class: 'tool-layout' }, [
      el('section', { class: 'inputs card', 'aria-labelledby': 'data-in' }, [
        el('div', { class: 'row-between' }, [
          el('h2', { id: 'data-in' }, 'Income and spending'),
          el('div', { class: 'btn-row' }, [
            el('button', { type: 'button', class: 'btn ghost small', onclick: () => { profile.replace(profile.example()); rebuildForm(); renderSummary(); toast('Example loaded'); } }, 'Example'),
            el('button', { type: 'button', class: 'btn ghost small', onclick: () => { if (!profile.isExample() && !confirm('Clear all your data in every module? Settings and your API key stay.')) return; profile.replace(profile.blank()); banner.hidden = true; rebuildForm(); renderSummary(); } }, 'Clear all'),
          ]),
        ]),
        formHost,
      ]),
      el('div', { class: 'outputs' }, [el('h2', { class: 'sr-only' }, 'Summary'), summaryHost]),
    ]),
  );
  rebuildForm();
  renderSummary();
}

// ---------- module page ----------
function showTool(tool) {
  document.title = `${tool.title} · Wealthily`;
  const getState = () => viewState(tool.id, profile.get(), profile.facts());
  const formHost = el('div');
  const resultsHost = el('div', { class: 'results', 'aria-live': 'polite' });
  const claudeHost = el('div');
  const banner = exampleBanner();
  const barHost = el('div');

  const renderResults = () => {
    try {
      resultsHost.replaceChildren(tool.results(getState(), set));
    } catch (e) {
      console.error(e);
      resultsHost.replaceChildren(el('p', { class: 'callout serious' }, 'Something went wrong with these numbers. Check the inputs for typos.'));
    }
    barHost.replaceChildren(dataBar());
    claudePanel.update();
  };
  const rerender = debounce(renderResults, 180);
  function set(patch) {
    const p = typeof patch === 'function' ? patch(getState()) : patch;
    profile.update(profilePatch(tool.id, p));
    banner.hidden = !profile.isExample();
    rerender();
  }
  const rebuildForm = () => formHost.replaceChildren(tool.form ? tool.form(getState(), set, rebuildForm) : el('div', { class: 'form' }, [
    el('p', { class: 'muted' }, 'This module works entirely from Your data: your income, the statement you imported and the expenses you listed.'),
    el('div', { class: 'btn-row' }, [el('a', { class: 'btn small', href: '#/data' }, 'Import a statement or edit expenses')]),
  ]));
  const reset = (state, msg) => { profile.replace(resetModule(tool.id, profile.get(), state)); banner.hidden = !profile.isExample(); rebuildForm(); renderResults(); if (msg) toast(msg); };

  const claudePanel = makeClaudePanel(tool, getState);
  claudeHost.append(claudePanel.node);
  const group = GROUPS.find((g) => g.id === MODULES[tool.id].group);

  main.replaceChildren(
    el('header', { class: 'tool-head' }, [
      el('p', { class: 'eyebrow' }, `${group.label} · module ${tool.n} of 6`),
      el('h1', {}, tool.title),
      el('p', { class: 'lede' }, tool.tagline),
    ]),
    banner,
    el('div', { class: 'tool-layout' }, [
      el('section', { class: 'inputs card', 'aria-labelledby': `${tool.id}-in` }, [
        barHost,
        el('div', { class: 'row-between' }, [
          el('h2', { id: `${tool.id}-in` }, tool.form ? 'Details for this module' : 'Your details'),
          tool.form ? el('div', { class: 'btn-row' }, [
            el('button', { type: 'button', class: 'btn ghost small', onclick: () => reset(tool.example(), 'Example loaded for this module') }, 'Example'),
            el('button', { type: 'button', class: 'btn ghost small', onclick: () => reset(tool.blank()) }, 'Clear'),
          ]) : null,
        ]),
        formHost,
      ]),
      el('div', { class: 'outputs' }, [el('h2', { class: 'sr-only' }, 'Results'), resultsHost, claudeHost]),
    ]),
  );
  rebuildForm();
  renderResults();
}

// ---------- Claude panel ----------
function makeClaudePanel(tool, getState) {
  const promptPre = el('pre', { class: 'prompt' });
  const output = el('div', { class: 'answer prose' });
  const meta = el('p', { class: 'muted small answer-meta' });
  const stale = el('p', { class: 'callout warning small', hidden: true }, 'Your inputs have changed since this answer. Run it again for an updated plan.');
  const runBtn = el('button', { type: 'button', class: 'btn' }, 'Run with Claude');
  const stopBtn = el('button', { type: 'button', class: 'btn ghost', hidden: true }, 'Stop');
  const copyAnswerBtn = el('button', { type: 'button', class: 'btn ghost small', hidden: true }, 'Copy answer');
  const dlBtn = el('button', { type: 'button', class: 'btn ghost small', hidden: true }, 'Download');
  const keyNote = el('p', { class: 'small muted' });
  let prompt = '';
  let answerText = '';

  const claudeUrl = () => `https://claude.ai/new?q=${encodeURIComponent(prompt)}`;
  const openLink = el('a', { class: 'btn ghost', target: '_blank', rel: 'noopener noreferrer', href: '#' }, 'Open in Claude.ai ↗');

  const showAnswer = (saved) => {
    answerText = saved?.text || '';
    output.innerHTML = answerText ? renderMarkdown(answerText) : '';
    meta.textContent = saved ? `${MODELS.find((m) => m.id === saved.model)?.name || saved.model} · ${new Date(saved.at).toLocaleString()}` : '';
    copyAnswerBtn.hidden = dlBtn.hidden = !answerText;
    stale.hidden = !saved || saved.prompt === prompt;
  };

  const update = () => {
    prompt = PROMPTS[tool.id](getState());
    promptPre.textContent = prompt;
    openLink.href = claudeUrl();
    const hasKey = !!store.apiKey();
    keyNote.replaceChildren(...(hasKey
      ? [`Uses your API key with ${MODELS.find((m) => m.id === store.settings().model)?.name}. `, el('a', { href: '#/settings' }, 'Change')]
      : ['To run it here, ', el('a', { href: '#/settings' }, 'add your Anthropic API key'), '. Or copy the prompt into Claude.ai, no key needed.']));
    const saved = store.getAnswer(tool.id);
    if (!runBtn.disabled) stale.hidden = !saved || saved.prompt === prompt;
  };

  runBtn.addEventListener('click', async () => {
    const key = store.apiKey();
    if (!key) { location.hash = '#/settings'; toast('Add your API key first'); return; }
    const { model, effort } = store.settings();
    const controller = new AbortController();
    current = controller;
    runBtn.disabled = true;
    runBtn.textContent = 'Thinking…';
    stopBtn.hidden = false;
    stale.hidden = true;
    output.innerHTML = '<p class="muted pulse">Claude is analysing your numbers. Long plans can take a minute or two.</p>';
    meta.textContent = '';
    copyAnswerBtn.hidden = dlBtn.hidden = true;
    const sentPrompt = prompt;
    let frame = 0;
    try {
      const res = await ask({
        apiKey: key, model, effort, prompt: sentPrompt, signal: controller.signal,
        onText: (t) => {
          answerText = t;
          if (!frame) frame = requestAnimationFrame(() => { frame = 0; output.innerHTML = renderMarkdown(answerText); });
        },
      });
      const saved = { text: res.text, model: res.model, at: Date.now(), prompt: sentPrompt };
      store.saveAnswer(tool.id, saved);
      cancelAnimationFrame(frame);
      showAnswer(saved);
      if (res.stopReason === 'max_tokens') output.append(el('p', { class: 'callout warning small' }, 'The answer hit the length limit. Ask a narrower question in Claude.ai to continue.'));
    } catch (e) {
      cancelAnimationFrame(frame);
      if (e.aborted && answerText) {
        output.innerHTML = renderMarkdown(answerText);
        output.append(el('p', { class: 'muted small' }, 'Stopped.'));
      } else {
        output.replaceChildren(el('p', { class: 'callout serious', role: 'alert' }, e.message || 'Something went wrong.'));
      }
    } finally {
      if (current === controller) current = null;
      runBtn.disabled = false;
      runBtn.textContent = 'Run again';
      stopBtn.hidden = true;
    }
  });
  stopBtn.addEventListener('click', () => current?.abort());
  copyAnswerBtn.addEventListener('click', () => copyText(answerText, 'Answer copied'));
  dlBtn.addEventListener('click', () => download(`wealthily-${tool.id}.md`, answerText, 'text/markdown'));

  const node = card('Get a personalised plan from Claude', [
    el('p', { class: 'muted' }, 'Wealthily turns your details into an expert prompt. Claude adds judgement the calculator can’t: your trade-offs, your country’s options, and a plan in plain words.'),
    el('details', { class: 'prompt-box' }, [el('summary', {}, 'See the prompt'), promptPre]),
    el('div', { class: 'btn-row' }, [runBtn, stopBtn, el('button', { type: 'button', class: 'btn ghost', onclick: () => copyText(prompt, 'Prompt copied') }, 'Copy prompt'), openLink]),
    keyNote,
    stale,
    output,
    el('div', { class: 'row-between' }, [meta, el('div', { class: 'btn-row' }, [copyAnswerBtn, dlBtn])]),
  ], { class: 'claude' });

  update();
  showAnswer(store.getAnswer(tool.id));
  return { node, update };
}

// ---------- settings ----------
function showSettings() {
  document.title = 'Settings · Wealthily';
  const s = store.settings();
  const keyInput = el('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'sk-ant-…', value: store.apiKey() });
  const remember = el('input', { type: 'checkbox', checked: s.rememberKey, id: 'remember-key' });
  const show = el('button', { type: 'button', class: 'btn ghost small', onclick: () => { keyInput.type = keyInput.type === 'password' ? 'text' : 'password'; show.textContent = keyInput.type === 'password' ? 'Show' : 'Hide'; } }, 'Show');
  const saveKey = () => { store.setApiKey(keyInput.value.trim(), remember.checked); store.saveSettings({ rememberKey: remember.checked }); };
  keyInput.addEventListener('change', () => { saveKey(); toast(keyInput.value ? 'Key saved' : 'Key removed'); });
  remember.addEventListener('change', saveKey);
  const fileInput = el('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async () => {
    try { store.importAll(await fileInput.files[0].text()); profile.reload(); setCurrency(store.settings().currency); toast('Backup restored'); showSettings(); }
    catch (e) { toast(e.message || 'Could not read that file'); }
  } });

  main.replaceChildren(
    el('header', { class: 'tool-head' }, [el('h1', {}, 'Settings'), el('p', { class: 'lede' }, 'Currency, Claude and your data.')]),
    el('div', { class: 'settings-grid' }, [
      card('Appearance', [
        field('Theme', select(currentTheme(), THEMES, (v) => { applyTheme(v); toast(`Theme: ${Object.fromEntries(THEMES)[v]}`); })),
        el('p', { class: 'muted small' }, 'The moon button in the top bar also switches between light, dark and dark cyan.'),
      ]),
      card('Currency', [
        field('Show amounts in', select(s.currency, Object.entries(CURRENCIES).map(([k, c]) => [k, c.label]), (v) => { store.saveSettings({ currency: v }); setCurrency(v); toast(`Currency set to ${v}`); })),
        el('p', { class: 'muted small' }, 'Amounts are not converted; this changes the symbol, number format and country-specific account suggestions. You can type “1.5L”, “2cr” or “12k” in any amount box.'),
      ]),
      card('Claude', [
        field('Anthropic API key', el('div', { class: 'key-row' }, [keyInput, show])),
        el('label', { class: 'check-row', for: 'remember-key' }, [remember, ' Remember the key on this device (otherwise it’s forgotten when you close the tab)']),
        el('p', { class: 'muted small' }, ['Get a key at ', el('a', { href: 'https://console.anthropic.com/settings/keys', target: '_blank', rel: 'noopener noreferrer' }, 'console.anthropic.com'), '. Usage is billed to your Anthropic account. The key is stored only on this device and sent only to api.anthropic.com. Use a key with a spending limit, and remove it on a shared computer.']),
        el('div', { class: 'grid-2' }, [
          field('Model', select(s.model, MODELS.map((m) => [m.id, `${m.name} · ${m.note}`]), (v) => store.saveSettings({ model: v }))),
          field('Effort', select(s.effort, EFFORTS.map((e) => [e, e[0].toUpperCase() + e.slice(1) + (e === 'medium' ? ' (default)' : e === 'high' ? ' · slower, more thorough' : ' · fastest')]), (v) => store.saveSettings({ effort: v }))),
        ]),
      ]),
      lockCard(showSettings),
      card('Your data', [
        el('p', { class: 'muted small' }, ['Everything you enter is saved on this device only. Browsers can clear it: Safari does after 7 days of use without a visit, and so does clearing your history. Keep a backup. ', el('a', { href: '#/privacy' }, 'What is stored and what leaves this device')]),
        el('p', { class: 'small' }, s.lastBackup ? `Last backup: ${new Date(s.lastBackup).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}.` : 'No backup made yet.'),
        el('div', { class: 'btn-row' }, [
          el('button', { type: 'button', class: 'btn ghost', onclick: () => { store.saveSettings({ lastBackup: new Date().toISOString() }); download(`wealthily-backup-${new Date().toISOString().slice(0, 10)}.json`, store.exportAll(), 'application/json'); showSettings(); } }, 'Export backup'),
          el('button', { type: 'button', class: 'btn ghost', onclick: () => fileInput.click() }, 'Import backup'),
          fileInput,
          el('button', { type: 'button', class: 'btn danger', onclick: () => { if (confirm('Erase all Wealthily data, keys and the app lock from this device? This can’t be undone.')) { store.eraseAll(); profile.reload(); setCurrency('INR'); toast('All data erased'); showSettings(); } } }, 'Erase everything'),
        ]),
        el('p', { class: 'muted small' }, 'The backup file is not encrypted, so keep it somewhere private. It leaves out your Anthropic, exchange and broker keys.'),
      ]),
    ]),
  );
}

aaReturn();
kiteReturn();
route();
