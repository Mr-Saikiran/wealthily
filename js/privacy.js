// The privacy page: what is kept, what leaves the device, and how to remove it. Keep it true: when a
// feature starts sending something new, add it here.
import { el } from './ui.js';

const LEAVES = [
  ['You ask Claude for a plan, or upload loan statements', 'Anthropic (api.anthropic.com), straight from your device with your own key', 'The prompt you can read on the page, or the loan files you chose. Anthropic’s terms apply to it.'],
  ['You paste a link to a statement', 'The site the link points to. In a browser, through techswitch.in', 'The link. The file passes through and is not kept.'],
  ['You refresh prices', 'techswitch.in, which reads AMFI, CoinDCX and WazirX', 'Fund ISINs. Not your units or values.'],
  ['You connect CoinDCX, CoinSwitch or WazirX', 'The exchange, through techswitch.in (the phone app calls CoinDCX itself)', 'Your API key and a one-time signature. Never the secret.'],
  ['You connect Zerodha', 'Zerodha, through techswitch.in', 'Your API key, a one-time login token with its checksum, and that day’s access token. Never the API secret.'],
  ['You connect an Account Aggregator', 'The aggregator you choose, through a licensed gateway', 'Your mobile number and the consent you approve. Your accounts come back to this device. It is off until a gateway is set up.'],
];

export function showPrivacy(main) {
  document.title = 'Privacy · Wealthily';
  main.replaceChildren(
    el('header', { class: 'tool-head' }, [el('h1', {}, 'Privacy'), el('p', { class: 'lede' }, 'What Wealthily keeps, what leaves your device, and how to remove it.')]),
    el('article', { class: 'card prose' }, [
      el('h2', {}, 'What is kept, and where'),
      el('p', {}, 'Your income, spending, transactions, holdings, loans, Claude’s answers and any keys you save stay on this device. There is no Wealthily account and no database, so nobody at Wealthily can see them, and nobody can restore them for you.'),
      el('p', {}, ['By default they are stored as plain data, which someone using this device’s browser could open. Turn on the ', el('a', { href: '#/settings' }, 'app lock'), ' to encrypt them with a passcode.']),
      el('h2', {}, 'What leaves this device'),
      el('p', {}, 'Nothing, until you do one of these:'),
      el('div', { class: 'review-scroll' }, el('table', { class: 'mini-table' }, [
        el('thead', {}, el('tr', {}, ['When', 'Goes to', 'What is sent'].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, LEAVES.map((r) => el('tr', {}, r.map((c) => el('td', {}, c))))),
      ])),
      el('p', {}, 'techswitch.in passes these requests on and does not save their contents. It runs on Cloudflare, which sees your IP address as any web host does. Wealthily has no ads, analytics or tracking cookies.'),
      el('h2', {}, 'Your choices'),
      el('ul', {}, [
        el('li', {}, ['See, correct or remove any entry on its own page, or export everything as a file in ', el('a', { href: '#/settings' }, 'Settings'), '.']),
        el('li', {}, 'Erase everything in Settings. It is gone at once, because there is no other copy apart from backups you made.'),
        el('li', {}, 'Stop a connector with “Forget key”, and delete the key at the exchange or broker too. Withdraw an Account Aggregator consent in the aggregator’s app.'),
      ]),
      el('h2', {}, 'Not advice'),
      el('p', {}, 'Wealthily is for education and planning. It is not registered with SEBI as an investment adviser or research analyst, and it sells no products. Projections assume today’s rates and rules carry on. Check with a registered adviser or a chartered accountant before a big decision.'),
      el('h2', {}, 'Questions'),
      el('p', {}, ['Ask on ', el('a', { href: 'https://github.com/Mr-Saikiran/wealthily/issues', target: '_blank', rel: 'noopener noreferrer' }, 'GitHub'), ', where the source code is too. Issues are public, so leave out personal details.']),
      el('p', { class: 'muted small' }, 'Last changed 31 December 2026.'),
    ]),
  );
}
