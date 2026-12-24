// The six prompts, as written in the original carousel, filled in with the user's data.
import { money, getCurrency } from './format.js';
import { GOALS } from './engines/savings.js';
import { withStatement } from './engines/statement.js';

const or = (v, placeholder) => (v === undefined || v === null || String(v).trim() === '' ? placeholder : v);
const amt = (v, placeholder = '[amount]') => (+v > 0 ? money(+v) : placeholder);
const list = (xs, placeholder = '[list]') => (xs.length ? xs.join('; ') : placeholder);

export function incomePrompt(s) {
  const sources = (s.sources || []).filter((x) => x.name || +x.monthly).map((x) => `${or(x.name, 'Income')} (${amt(x.monthly)} per month)`);
  return `Act as a personal financial strategist. I want to build more income streams and reduce my dependence on a single source of income.

Analyze my current income sources: ${list(sources)}
Available capital: ${amt(s.capital)}
Available time per week: ${+s.hours > 0 ? `${s.hours} hours` : '[hours]'}${s.skills ? `\nMy skills: ${s.skills}` : ''}

Design 7 potential income streams for my situation, including salary, investments, a side business, dividends, rental income, digital products, affiliate marketing, or services.

For each income stream, include: difficulty of getting started, initial cost, time to generate income, risk, scalability, and recommended order of implementation.

Then create a 12-month roadmap for building these income streams and a checklist to make my financial situation more resilient.`;
}

export function debtPrompt(s) {
  const debts = (s.debts || []).filter((d) => d.name || +d.balance).map((d) => `${or(d.name, 'Debt')}: balance ${amt(d.balance)}, interest rate ${+d.rate || 0}% a year, minimum payment ${amt(d.min)}`);
  return `Act as a debt elimination specialist. Here are my debts:
${debts.length ? debts.map((d) => `- ${d}`).join('\n') : '[list with balance, interest rate, and minimum payment]'}
Available extra monthly payment: ${amt(s.extra)}

Compare three strategies:
→ Snowball: pay off the smallest debt first.
→ Avalanche: pay off the debt with the highest interest rate first.
→ Hybrid: balance motivation and interest savings.

For each strategy, calculate: repayment order, recommended monthly payment, estimated interest costs, estimated debt payoff date, advantages, disadvantages, and which one you would choose for my situation.

Finish with a clear monthly plan and a tracking table.`;
}

export function spendingPrompt(input) {
  const s = withStatement(input);
  const lines = (s.expenses || []).filter((e) => e.name || +e.amount).map((e) => `${or(e.name, 'Expense')}: ${amt(e.amount)}${e.freq && e.freq !== 'monthly' ? ` ${e.freq}` : ' monthly'}`);
  return `Act as a personal spending auditor. I want to identify hidden spending leaks in my monthly budget.

Analyze these expenses:
${lines.length ? lines.map((l) => `- ${l}`).join('\n') : '[paste expenses or categories]'}
Household size: ${+s.household > 0 ? `${s.household} ${+s.household === 1 ? 'person' : 'people'}` : '[number of people]'}
Monthly income: ${amt(s.income)}

Look for spending leaks in forgotten subscriptions, food delivery, impulse purchases, overpriced bills, bank fees, insurance, energy, transportation, entertainment, and recurring small expenses.

Classify each spending leak by: potential savings, difficulty of eliminating it, impact on quality of life, and priority.

Give me a 30-day spending reduction plan without turning my life into a financial prison.`;
}

export function salaryPrompt(s) {
  return `Act as a salary negotiation expert.

My position is: ${or(s.role, '[role]')}
Company or industry: ${or(s.company, '[company/industry]')}
Years of experience: ${or(s.years, '[number]')}
Current salary or offer: ${amt(s.current)}
Target salary: ${amt(s.target)}${s.wins ? `\nMy key achievements: ${String(s.wins).split('\n').filter(Boolean).join('; ')}` : ''}

Create 3 negotiation scripts:
→ Negotiating a raise.
→ Making a counteroffer after receiving an offer.
→ Having a conversation when they say “there’s no budget.”

Include: the main argument, market data I should research, exact phrases, likely objections, responses to each objection, and alternatives if they cannot increase the salary: bonuses, remote work, professional development, vacation time, or a salary review in 90 days.

Finish with a 1-hour practice routine before the conversation.`;
}

export function savingsPrompt(s) {
  const goal = GOALS[s.goal] ? GOALS[s.goal].toLowerCase() : '[emergency fund / travel / investment / home / debt]';
  return `Act as a personal financial planner. I want to create an automated savings system that does not rely on my willpower.

My monthly net income is: ${amt(s.income)}
My fixed expenses are: ${amt(s.fixed)}${+s.variable > 0 ? `\nMy variable expenses are about: ${amt(s.variable)}` : ''}
Current savings: ${amt(s.current, '[amount]')}
Main goal: ${goal}${+s.goalAmount > 0 && s.goal !== 'emergency' ? ` (target ${amt(s.goalAmount)})` : ''}${s.stability === 'variable' ? '\nMy income is variable (freelance/commission).' : ''}

Design a savings hierarchy that includes: an initial emergency savings goal, a target of 3 to 6 months of expenses, a recommended automated savings percentage, transfer frequency, the ideal account for each goal, rules to avoid touching the money, and a plan to gradually increase savings.

Include a simulation with small, moderate, and aggressive contributions.`;
}

export function hustlePrompt(s) {
  const ideas = (s.ideas || []).map((x) => String(x).trim()).filter(Boolean);
  return `Act as an expert in generating additional income. I want to validate a side hustle idea before investing too much time or money.

My skills are: ${or(s.skills, '[list]')}
Available hours per week: ${or(s.hours, '[number]')}
Initial budget: ${amt(s.budget)}
Ideas I am considering: ${list(ideas)}

Evaluate 5 ideas using a matrix that includes: ease of getting started, speed of generating the first income, market demand, competition, profit margin, scalability, required skills, and risk.

Then, choose the best option and design a 30-day action plan to secure the first customer or make the first sale.`;
}

export const PROMPTS = { income: incomePrompt, debt: debtPrompt, spending: spendingPrompt, salary: salaryPrompt, savings: savingsPrompt, hustle: hustlePrompt };

export function systemPrompt() {
  const today = new Date().toISOString().slice(0, 10);
  return `You are Wealthily, a practical personal-finance assistant inside a web app. Today is ${today}. The user's currency is ${getCurrency()}; express every amount in it.

Write for a smart non-expert. Be specific to the numbers given and show the key calculations. Use Markdown: short headings, bullet lists, and tables where the request asks for comparisons, matrices, plans or tracking. Keep it skimmable: lead with the recommendation, then the detail.

Where advice depends on the user's country (accounts, tax, regulation), say which country's rules you are assuming, based on the currency. Mention when something needs a licensed adviser (tax, legal, insurance), but do not refuse or pad the answer with disclaimers; one short line at the end is enough.`;
}
