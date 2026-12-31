# Wealthily

Your money in one place, analysed six ways. **Wealth Ally** brings together everything you own and owe: bank accounts, deposits, mutual funds, stocks, NPS, EPF, PPF, Sukanya Samriddhi, crypto and cash. Six analyses then work from your spending and those balances, with Claude when you want a personalised plan. It runs in the browser, and keeps your data on your device. Live at **https://wealthily.techswitch.in/**, and as Android and iPhone apps on the [releases page](https://github.com/Mr-Saikiran/wealthily/releases/latest).

Wealthily was called FinAdvizor until version 2.0. The old addresses, `techswitch.in/wealthily` and `techswitch.in/finadvizor`, redirect. Data saved in a browser at the old address is brought over on the first visit (`js/move.js`): the app asks a small page on techswitch.in for it through a hidden frame, so it never crosses the network, and the old copy is removed once it is safe here.

## Wealth Ally

Wealth Ally (`#/wealth`) is the net-worth side of the app.

- **What it shows.** Net worth; quick-access money and how many months of spending it covers; money that is locked in; gain on cost; where your money is by asset class; and what each scheme will be worth when it matures.
- **Asset classes.** Mutual funds are classed from their names (liquid, debt, gold, hybrid at 60/40, equity). NPS is classed by your equity share. SGBs and gold or silver ETFs count as gold.
- **Checks.** It flags a thin emergency fund, idle cash, one holding over 40% of your assets, crypto over 10%, credit card debt, more than ₹5 lakh with one bank (the DICGC deposit insurance limit), quarterly rates that have run out, a missing opening date and values older than 45 days.
- **Maturity projections:**
  - **PPF:** 15 full financial years, counted from the end of the one it was opened in ([National Savings Institute](https://www.nsiindia.gov.in/InternalPage.aspx?Id_Pk=55)), then 5-year extensions; ₹1.5 lakh a year at most.
  - **Sukanya Samriddhi:** deposits for 15 years and maturity 21 years after opening; it also notes the 50% withdrawal for education once your daughter turns 18.
  - **EPF:** to age 58, with your monthly contribution.
  - **NPS:** to age 60, or any age up to 85, with what [PFRDA's December 2025 rules](https://pfrda.org.in/w/regulatory-framework/regulations/pension-fund-regulatory-and-development-authority-exits-and-withdrawals-under-the-national-pension-system-amendment-regulations-2025) let you take: everything up to ₹8 lakh, up to ₹6 lakh from a pot of ₹8–12 lakh, and above that 80% (60% for government employees), with a pension from the rest.
  - **FDs:** to the maturity date, compounded quarterly.
  - Rates start at PPF 7.1% and Sukanya Samriddhi 8.2% (January–March 2027) and EPF 8.25% (2025-26, the latest announced), plus an assumed 10% for NPS. Each holding can use its own rate.
- **Bank accounts** are picked from a list of India's major banks (public, private, small finance, payments banks, India Post and foreign banks, or *Other*) with a Savings or Current type; the name is made from those. FDs, PPF and Sukanya Samriddhi use the same bank picker.
- **Loans and suggestions.** Each loan shows the months left and when it ends (from the statement, or worked out from balance, rate and EMI). The panel beside the list gives suggestions: interest paid each month, credit cards first, the order to pay extra (highest rate first), EMIs as a share of income, what a prepayment saves, idle cash above a 6-month buffer, and the home loan tax rules.
- **Loan statements read by Claude.** *Upload statements* takes loan statements, repayment schedules, sanction letters, card statements or a credit report (PDF, also password-protected, photos and CSV). With your own Anthropic API key, Claude finds each loan with its balance, rate, EMI and months left, and adds 3–6 suggestions specific to those loans. You review and correct the figures before they are saved. Text PDFs are read on the device and sent as text; scans and photos are sent as they are. Files go straight from the device to Anthropic.
- **Link to the analyses.** Loans you add here, with balances and rates, become the Debt Elimination list. Cash and bank balances become the current savings in the Automated Savings System.

Holdings come from five places:

| Source | Covers | How |
|---|---|---|
| **Account Aggregator** (Finvu, OneMoney, CAMS Finserv, …) | Savings and current accounts, FDs, RDs, mutual funds (CAMS, KFintech), shares and ETFs (CDSL, NSDL), NPS, government securities | You approve one consent in your AA app. techswitch.in's gateway fetches the data as a Financial Information User and passes it back without keeping it. It stays switched off until FIU credentials are added (see below). |
| **CAMS / KFintech CAS** (PDF) | Every mutual fund folio across all fund houses: units, NAV, cost and value | Request a *detailed* CAS from CAMS or MF Central and import the PDF. It is read on the device; the password stays there too. |
| **NSDL / CDSL e-CAS** (PDF) | Shares, ETFs, bonds and SGBs in all your demat accounts | Import the monthly depository statement (password: usually your PAN). |
| **Zerodha** (Kite Connect) | Shares, ETFs and SGBs held with Zerodha, and mutual funds bought on Coin, with average cost and last price | Create a free Kite Connect *Personal* app with the redirect URL `https://wealthily.techswitch.in/?kite-return` (the older `techswitch.in/wealthily` one still works), paste its key and secret, and log in to Zerodha. The device computes the login checksum, so the secret stays on it; the relay forwards only the token exchange and the two holdings calls. Login lasts until 6 am the next day. Web only, because Kite returns to a web page. |
| **CoinDCX, CoinSwitch, WazirX** | Coin balances, valued in INR | A read-only API key. Requests are signed on the device with WebCrypto (HMAC-SHA256, or Ed25519 for CoinSwitch) and relayed to the exchange's balance endpoint. The secret never leaves the device and is not part of backups. CoinDCX's firewall can turn the relay away; the phone apps call CoinDCX straight from the phone. |
| **By hand** | NPS, EPF, PPF, Sukanya Samriddhi, deposits, cash, gold, property, insurance, anything else | Type the balance from the passbook or statement. EPFO, India Post and the small-savings schemes have no open API. |

**Refresh prices** updates mutual funds from AMFI's daily NAV file (matched by ISIN) and crypto from CoinDCX's public ticker, or WazirX's when CoinDCX doesn't answer. Statements and connections update the holdings they brought in, so nothing is duplicated. A holding that a source stops reporting is marked, not deleted.

### Switching on the Account Aggregator

Only an entity regulated by RBI, SEBI, IRDAI or PFRDA can be a Financial Information User (FIU) on India's Account Aggregator network, the way Fold and INDmoney are. An individual developer can use the network through a licensed technology service provider: test with its sandbox, then go live through a regulated partner. The gateway in `techswitch-website/src/wealthily/aa.js` speaks to such a provider. It reads its configuration from Worker secrets, and the app shows "Connect with Finvu" once they are set. The secret names and steps are in that repository's README.

## One profile, six analyses

You add your spending once, on **Your data**: import a bank or expense-app statement, type your expenses, or both. All six modules read that same profile, and what one can work out fills in the others:

- income found in the statement (or your income sources) is the income for every module;
- loan EMIs in your spending start the debt list, so you only add each balance and rate;
- the fixed/variable split for the savings plan comes from your spending categories;
- salary credits give the current salary for the negotiation scripts.

Anything you type in a module overrides the worked-out value, and the module's **Example** and **Clear** reset only its own fields. The **Overview** lists the modules grouped by goal (Spend & owe less, Save & grow, Earn more), each with its headline finding for your numbers, the data it uses, whether it is ready or still needs something, its priority and the money at stake each month. You can search, sort, filter and regroup them (by goal, priority or status), and **Start here** shows the three that matter most for you right now.

| # | Module | What it gives you |
|---|------|-------------------|
| 1 | **Income Stream Map** | How dependent you are on one income, 7 income streams ranked for your capital, time and skills (difficulty, initial cost, time to income, risk, scalability, order), a 12-month roadmap and a resilience checklist. |
| 2 | **Debt Elimination Engine** | Snowball, avalanche and hybrid payoff simulated month by month: repayment order, monthly payment, total interest, debt-free date, pros and cons, a recommendation, a balance chart and a tracking table you can tick off (CSV export). |
| 3 | **Spending Leak Detector** | Expenses (typed, pasted, or imported from a PDF or CSV statement or a link to one) sorted into categories and checked against benchmarks for your income and household. Each leak is rated by potential savings, difficulty, quality-of-life impact and priority, with a 30-day plan that keeps a guilt-free fun budget. |
| 4 | **Salary Negotiation Script Generator** | Anchor, target and walk-away numbers; three scripts (raise, counteroffer, “no budget”) with exact phrases; objections and answers; alternatives (bonus, remote work, learning budget, leave, 90-day review); market data to research; a 1-hour practice routine. |
| 5 | **Automated Savings System** | A savings hierarchy (starter fund → 3–6 month emergency fund → goal → retirement), recommended automatic transfer and frequency, the right account for each goal for your country, rules for not touching the money, a step-up plan, and small/moderate/aggressive simulations. |
| 6 | **Side Hustle Validator** | Up to five ideas (it suggests ideas from your skills when you have fewer) scored on ease, speed to first income, demand, competition, margin, scalability, skills fit and risk. You can change any score. The best idea gets a 30-day plan to the first customer. |

Every module also builds the matching expert prompt with your numbers filled in. You can:

- **Run with Claude** in the page using your own Anthropic API key (streams the answer; Claude Opus 5.5 by default, with Sonnet 5.5 and Haiku 5.5 available in Settings);
- **Copy the prompt**, or **Open in Claude.ai** to use it in a normal chat, with no key needed.

## Statement import

**Your data** reads bank, card and expense-app statements (PDF or CSV; Axio/Walnut reports included), attached or by link. Every transaction then opens in an editable review: description, amount, money in or out, category, and whether it counts as spending, once-a-year spending, income, or is left out. The import checks for:

- **duplicates** (same time, amount, place and account), which start out left out;
- **card bill payments and transfers** between your own accounts (a debit matched by an equal credit on another account within 3 days), which are not spending;
- **large one-offs**, which you can mark "Once a year" so they do not inflate the monthly figure;
- **zero amounts**, rows read without column headings, and uncategorised spending.

Counted spending becomes monthly rows (one per merchant, small ones grouped by category) next to your own expenses, and income found in the statement can fill in the income field. Statements shorter than a month are counted as one month, so a monthly EMI is not multiplied. Password-protected PDFs ask for the password, which stays on the device. Scanned PDFs without a text layer cannot be read.

## Privacy

There is no backend that stores anything. Inputs, imported transactions, holdings, answers and settings live in the browser’s `localStorage`. Attached statements (bank, CAS, e-CAS) are read on the device with pdf.js. The app's **Privacy** page (`#/privacy`) lists everything that can leave the device; update it when a feature starts sending something new.

**App lock.** Settings can encrypt everything saved, keys included, with a passcode: AES-256-GCM, with the key from PBKDF2-HMAC-SHA256 at 600,000 iterations ([OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)). It locks after 5 minutes in the background or 15 untouched. A forgotten passcode can't be recovered. Backup files are not encrypted.

**Security headers.** The website sends a Content-Security-Policy that lets the page run only its own scripts and call only its own address and `api.anthropic.com` (`src/wealthily/page.js` in techswitch-website). A new outside service has to be added there. Fonts are served from `css/fonts/`.

The small Cloudflare Worker at `wealthily.techswitch.in/api/` (`techswitch-website/src/worker.js`) keeps nothing, and only does what a web page can't do by itself:

- **Statement links.** It fetches statement links for browsers: https only, PDF or CSV only, at most 20 MB.
- **Prices.** It serves AMFI NAVs and CoinDCX or WazirX prices.
- **Exchange relay.** It relays device-signed balance requests to the three exchanges' fixed endpoints.
- **Account Aggregator.** It runs the AA consent and data fetch, once that is switched on. The API key is stored only in this browser (or only for the session, if you untick “Remember”) and is sent only to `api.anthropic.com`, directly from the browser. Export, import and erase are in Settings.

Wealthily is for education and planning. It is not a SEBI-registered adviser, and nothing in it is investment, tax or legal advice.

## Run it locally

No build step: it is plain HTML, CSS and ES modules.

```bash
npm run dev
```

Then open http://localhost:8080.

```bash
npm test
```

The tests cover the calculation engines, the Markdown renderer and the prompts (Node’s built-in test runner, no dependencies).

## Layout

```
index.html            app shell
css/styles.css        styles: light, dark (follows the OS or techswitch.in's "mode" toggle) and dark cyan
js/boot.js            start: brings over old data, asks for the passcode, then loads app.js
js/store.js           what is saved, plain or encrypted (unit-tested)
js/vault.js           passcode encryption (unit-tested)
js/lock.js            the passcode screen, the App lock card, auto-lock
js/move.js            brings data over from techswitch.in/wealthily (unit-tested)
js/privacy.js         the Privacy page
js/app.js             routing, overview catalog, Your data, module pages, Claude panel, settings
js/profile.js         the shared money profile in the browser (saved, example, migration from old saves)
js/tools/*.js         one file per module: form, results, example data
js/engines/profile.js the profile, what can be worked out from it, and each module's view of it (unit-tested)
js/engines/insights.js  each module's headline finding, status, priority and money at stake (unit-tested)
js/engines/*.js       the calculations, pure functions with no DOM access (unit-tested)
js/prompts.js         the six expert prompts, filled in with the user's data
js/engines/statement.js  statement parsing, duplicate/transfer/anomaly checks, monthly rows (unit-tested)
js/importer.js        reads PDFs (pdf.js) and CSVs, fetches statement links
js/tools/statement-ui.js  import panel and the transaction review dialog
js/wealth/page.js     Wealth Ally: net worth, allocation, maturities, holdings and loans, editors
js/wealth/connectors.js  CAS / e-CAS import and review, price refresh, the connector cards
js/wealth/aa.js       Account Aggregator consent and fetch (talks to the techswitch.in gateway)
js/wealth/crypto.js   CoinDCX, CoinSwitch and WazirX: request signing on the device
js/wealth/kite.js     Zerodha Kite Connect: login, checksum on the device, holdings
js/wealth/loans.js    loan statements read by Claude, the review table, the suggestions panel
js/engines/loans.js   months left, interest, prepayment savings, rule-based suggestions, merging (unit-tested)
js/engines/banks.js   India's major banks and lenders for the pickers
js/engines/wealth.js  net worth, asset classes, projections for PPF/SSY/EPF/NPS/FD, checks, merging (unit-tested)
js/engines/holdings-import.js  reads CAMS/KFintech CAS and NSDL/CDSL e-CAS text into holdings (unit-tested)
js/ai.js              Claude call: streaming, adaptive thinking, refusal fallback, friendly errors
js/markdown.js        safe Markdown renderer for answers (escapes all HTML)
js/chart.js           SVG line chart with hover tooltip and table view
js/native.js          phone-app helpers: share sheet for downloads, external links, status bar
js/vendor/            the Anthropic TypeScript SDK bundled for the browser, and pdf.js
```

To update the bundled SDK or pdf.js, change the version in `package.json`, then:

```bash
npm install && npm run vendor
```

## Hosting on techswitch.in

techswitch.in is a Cloudflare Worker serving the static files of [`techswitch-website`](https://github.com/Mr-Saikiran/techswitch-website). Wealthily is copied into `public/wealthily/` there, the same way Workout Splits is copied into `public/splits/`. The Worker serves that folder at `wealthily.techswitch.in`. All paths in the app are relative, so it works under any sub-path.

In a `techswitch-website` checkout next to this repo:

```bash
npm run sync:wealthily
```

Then commit `public/wealthily` and push to `master`. The Deploy workflow publishes it.

## Phone apps

The Android and iOS apps are the same web app wrapped with [Capacitor](https://capacitorjs.com/) (app id `in.techswitch.wealthily`; versions before 2.0 were `in.techswitch.finadvizor`, so the new app installs alongside the old one). The app works offline. Downloads (backups, answers, CSV) open the share sheet, and links open in the system browser or the Claude app.

**Install.** Get the files from the [latest release](https://github.com/Mr-Saikiran/wealthily/releases/latest):

- **Android:** open `wealthily-<version>-android.apk` on the phone and allow installs from your browser or file manager. Android 7.0 or newer.
- **iPhone:** `wealthily-<version>-ios-unsigned.ipa` has no Apple signature yet. Install it with AltStore or Sideloadly, which sign it with your own Apple ID (a free Apple ID needs a re-sign every 7 days).

**Build.** The `Mobile apps` workflow (`.github/workflows/mobile.yml`) builds the APK on Ubuntu and the unsigned IPA on macOS for every change to `master`. To publish a release, raise `version` in `package.json` and push to `master`: when no release `v<version>` exists yet, the workflow creates the tag and the release with both files. Pushing a matching `v*` tag does the same, and running the workflow by hand with **publish** ticked replaces the files of the current version's release. The APK is debug-signed unless these repository secrets exist, in which case it is release-signed: `FA_KEYSTORE_BASE64` (the `.jks` file, base64), `FA_KEYSTORE_PASSWORD`, `FA_KEY_ALIAS` and `FA_KEY_PASSWORD`. Keep the same keystore for every release, or Android refuses to install updates over the old app. Without the secrets each build gets a new throwaway key, so a debug-signed release can't update an earlier one: people have to export a backup, uninstall, install and import. Steps to make the keystore are below.

**Make the signing key** (once, on your own computer; keep `wealthily.jks` and its password backed up, and never commit them):

```bash
keytool -genkeypair -keystore wealthily.jks -alias wealthily -keyalg RSA -keysize 4096 -validity 10000
```

```bash
base64 < wealthily.jks | tr -d '\n' > wealthily.jks.txt
```

In the repository's **Settings → Secrets and variables → Actions**, add `FA_KEYSTORE_BASE64` (the contents of `wealthily.jks.txt`), `FA_KEYSTORE_PASSWORD`, `FA_KEY_ALIAS` (`wealthily`) and `FA_KEY_PASSWORD` (the same password, unless you chose another). Then delete `wealthily.jks.txt`.

**Locally** (needs Android Studio or Xcode). The icon and splash sources in `assets/` come from `img/icon.svg`; rebuild them with `npm run icons` after changing the logo.

```bash
npm install
```

```bash
npx cap add android && npm run android
```

```bash
npx cap add ios && npm run ios
```
