import { el, field, moneyInput, numberInput, textInput, card, stat } from '../ui.js';
import { money } from '../format.js';
import { analyze, CRITERIA } from '../engines/sidehustle.js';

// Start-up costs are compared with your budget as a share of monthly income, taken from the other tools if you filled them in.

export default {
  id: 'hustle',
  n: 6,
  title: 'Side Hustle Validator',
  tagline: 'Test your idea before investing time and money',
  summary: 'Score five ideas on eight criteria, see the best fit, and get a 30-day plan to your first customer.',
  example: () => ({
    skills: 'Python, AWS, DevOps, explaining things simply, video editing',
    hours: 8,
    budget: 15000,
    ideas: ['DevOps consulting for startups', 'Python tutoring for college students', 'YouTube channel on cloud careers', '', ''],
    overrides: {},
  }),
  blank: () => ({ skills: '', hours: '', budget: 0, ideas: ['', '', '', '', ''], overrides: {} }),

  form(s, set) {
    const ideas = [...(s.ideas || []), '', '', '', '', ''].slice(0, 5);
    return el('div', { class: 'form' }, [
      field('Your skills', textInput(s.skills, (v) => set({ skills: v }), { placeholder: 'Excel, design, baking, Spanish…' })),
      el('div', { class: 'grid-2' }, [
        field('Available hours per week', numberInput(s.hours, (v) => set({ hours: v }), { min: 0, step: 1 })),
        field('Initial budget', moneyInput(s.budget, (n) => set({ budget: n }))),
      ]),
      el('fieldset', { class: 'field' }, [
        el('legend', { class: 'label' }, 'Ideas you’re considering (up to 5)'),
        el('p', { class: 'hint' }, 'Leave some blank and Wealthily suggests ideas that fit your skills.'),
        ...ideas.map((v, i) => textInput(v, (val) => set((cur) => {
          const next = [...(cur.ideas || []), '', '', '', '', ''].slice(0, 5);
          next[i] = val;
          return { ideas: next };
        }), { placeholder: `Idea ${i + 1}`, label: `Idea ${i + 1}` })),
      ]),
    ]);
  },

  results(s, set) {
    const r = analyze(s, s._facts?.income || 0);
    if (r.empty) return el('p', { class: 'empty' }, 'Add your skills or at least one idea to build the matrix.');
    const nodes = [];
    nodes.push(el('div', { class: 'stats' }, [
      stat('Best option', r.best.idea, `${r.best.total.toFixed(1)} / 5 overall`, 'good'),
      stat('Ideas scored', String(r.rows.length), r.suggested.length ? `${r.suggested.length} suggested for your skills` : 'all yours'),
      stat('Time · budget', `${+s.hours || 0} h/wk · ${money(+s.budget || 0, { compact: true })}`),
    ]));

    const setScore = (idea, key, v) => set((cur) => ({ overrides: { ...(cur.overrides || {}), [idea]: { ...((cur.overrides || {})[idea] || {}), [key]: v } } }));
    const sorted = [...r.rows].sort((a, b) => b.total - a.total);
    nodes.push(card('Evaluation matrix', [
      el('p', { class: 'muted small' }, 'Scores are 1 (worst) to 5 (best). They start from typical figures for each kind of business; change any score you know better, and the ranking updates.'),
      el('div', { class: 'table-wrap' }, el('table', { class: 'matrix' }, [
        el('thead', {}, el('tr', {}, [el('th', { scope: 'col' }, 'Idea'), ...CRITERIA.map((c) => el('th', { scope: 'col', class: 'num' }, c.label)), el('th', { scope: 'col', class: 'num' }, 'Overall')])),
        el('tbody', {}, sorted.map((row) => el('tr', { class: row === r.best ? 'picked' : '' }, [
          el('th', { scope: 'row' }, [
            el('div', {}, [row.idea, row === r.best ? el('span', { class: 'badge good' }, ' ✓ Best') : null, row.suggested ? el('span', { class: 'badge' }, ' Suggested') : null]),
            row.archetypeName && row.archetypeName !== row.idea ? el('div', { class: 'muted small' }, `Scored as: ${row.archetypeName}`) : null,
            ...row.notes.map((n) => el('div', { class: 'small warn-text' }, n)),
          ]),
          ...CRITERIA.map((c) => el('td', { class: 'num' }, el('select', { class: `score s${row.scores[c.key]}`, 'aria-label': `${c.label} for ${row.idea}`, onchange: (e) => setScore(row.idea, c.key, +e.target.value) }, [1, 2, 3, 4, 5].map((v) => el('option', { value: v, ...(v === row.scores[c.key] ? { selected: true } : {}) }, String(v)))))),
          el('td', { class: 'num strong' }, row.total.toFixed(1)),
        ]))),
      ])),
      Object.keys(s.overrides || {}).length ? el('button', { type: 'button', class: 'btn ghost small', onclick: () => set({ overrides: {} }) }, 'Reset my score changes') : null,
    ], { class: 'wide' }));

    nodes.push(card(`30-day action plan: ${r.best.idea}`, [
      el('p', { class: 'callout good' }, [el('strong', {}, 'Goal: '), r.plan.goal]),
      ...r.plan.weeks.map((w) => el('div', { class: 'week' }, [el('h4', {}, w.title), el('ul', { class: 'checklist' }, w.tasks.map((t) => el('li', {}, t)))])),
      el('p', { class: 'muted small' }, `Where to find first customers: ${r.best.channels.join('; ')}.`),
    ]));
    return el('div', { class: 'results-inner' }, nodes);
  },
};
