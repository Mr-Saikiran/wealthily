// Reads holdings out of the statements Indian investors get by email:
//  - the CAMS / KFintech Consolidated Account Statement (mutual funds across every AMC), and
//  - the NSDL / CDSL e-CAS (shares, ETFs, bonds and mutual fund units in demat, plus MF folios).
// Input is the text of the PDF as lines (pdf.js text, joined by row); output is a list of holdings for
// Wealth Ally to review before saving. Pure functions, unit-tested.

const NUM = /-?\(?[\d,]*\.?\d+\)?/g;
const ISIN = /\b(IN[A-Z0-9]{9}\d)\b/;
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

export const num = (s) => {
  if (s == null) return 0;
  const t = String(s).replace(/,/g, '').trim();
  const neg = /^\(.*\)$/.test(t) || t.startsWith('-');
  const v = parseFloat(t.replace(/[()-]/g, ''));
  return Number.isFinite(v) ? (neg ? -v : v) : 0;
};

/** "23-Dec-2026", "23-12-2026", "23/12/2026" or "2026-12-23" → "2026-12-23" */
export function isoDate(s) {
  let m = /(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ,]+(\d{4})/.exec(s);
  if (m && MONTHS[m[2].toLowerCase()] !== undefined) return fmt(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  m = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return fmt(+m[1], +m[2] - 1, +m[3]);
  m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s);
  if (m) return fmt(+m[3], +m[2] - 1, +m[1]);
  return null;
}
const fmt = (y, mo, d) => `${y}-${String(mo + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const clean = (s) => s.replace(/\s+/g, ' ').replace(/^[\s\-–:|]+|[\s\-–:|]+$/g, '').trim();

/** Which statement this is. */
export function detect(text) {
  const t = text.slice(0, 6000);
  // Markers as used by casparser: CAMS and KFintech print a statement code; the depositories name themselves.
  if (/CAMSCASWS|KFINCASWS/.test(text)) return 'mf';
  if (/NSDL Consolidated Account Statement|About NSDL/i.test(text)) return 'nsdl';
  if (/Central Depository Services \(India\) Limited/i.test(text)) return 'cdsl';
  if (/NSDL/i.test(t) && /Consolidated Account Statement|\bCAS\b/i.test(t)) return 'nsdl';
  if (/CDSL/i.test(t) && /Consolidated Account Statement|\bCAS\b/i.test(t)) return 'cdsl';
  if (/Consolidated Account Statement/i.test(t) && /(CAMS|KFIN|Karvy|MF Central|Computer Age)/i.test(text)) return 'mf';
  if (/Consolidated Account Statement/i.test(t)) return 'mf';
  if (ISIN.test(text)) return 'holdings';
  return null;
}

/** The statement's "as on" date: the end of its period, or the last NAV / valuation date. */
function asOfDate(text) {
  const D = '(\\d{1,2}[-/ ](?:[A-Za-z]{3}|\\d{1,2})[-/ ]\\d{4})';
  const period = new RegExp(`${D}\\s*(?:to|To|TO|-)\\s*${D}`).exec(text);
  if (period) return isoDate(period[2]);
  const asOn = /(?:as on|As on|AS ON|Valuation on|Market Value on)\s*:?\s*(\d{1,2}[-/ ][A-Za-z0-9]{2,3}[-/ ]\d{4})/.exec(text);
  return asOn ? isoDate(asOn[1]) : null;
}

/**
 * CAMS / KFintech "detailed" CAS: for every scheme a header line ("<code>-<scheme name> - ISIN: INF… (Advisor: …)"),
 * its folio above it and, after the transactions, "Closing Unit Balance: x  NAV on <date>: INR y
 * Total Cost Value: z  Market Value on <date>: INR v".
 */
export function parseMfCas(lines) {
  const out = [];
  let amc = '';
  let folio = '';
  let scheme = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const amcM = /^([A-Z][A-Za-z0-9&.'() -]+?\s+(?:Mutual\s*Fund|MF|Fund\s*House))\s*$/.exec(line) || /^([A-Z][A-Za-z0-9&.'() -]+? Mutual Fund)\b/.exec(line);
    if (amcM && !ISIN.test(line) && !/Folio/i.test(line)) amc = clean(amcM[1]);
    const folioM = /Folio\s+No\s*:\s*(\d+(?:\s*\/\s*\d+)?)/i.exec(line) || /Folio\s*No\s*[.:]?\s*:?\s*([\w/ -]+?)(?=\s{2,}|\s+(?:KYC|PAN|Nominee|$))/i.exec(line) || /Folio\s*No\s*[.:]?\s*:?\s*(\S+)/i.exec(line);
    if (folioM) folio = clean(folioM[1]);
    const isinM = /ISIN\s*:?\s*(IN[A-Z0-9]{9}\d)/.exec(line);
    if (isinM && !/Closing\s+Unit/i.test(line)) {
      // The name is what comes before "- ISIN" / "ISIN:", minus a leading product code ("B123-", "128EGGPG-").
      const before = line.slice(0, line.search(/[-–(]?\s*ISIN/i));
      const name = clean(before.replace(/^[A-Z0-9]{2,12}\s*[-–]\s*/, '').replace(/\(\s*(?:Non-Demat|Demat)\s*\)/i, '').replace(/\(?\s*Advisor\s*:.*$/i, ''));
      scheme = { name: name || clean(lines[i - 1] || ''), isin: isinM[1], amc, folio };
      continue;
    }
    if (/Closing\s+Unit\s+Balance/i.test(line)) {
      const block = [line, lines[i + 1] || '', lines[i + 2] || ''].join('  ');
      const units = num(/Closing\s+Unit\s+Balance\s*:?\s*([\d,.]+)/i.exec(block)?.[1]);
      const navM = /NAV\s+on\s+([\w-]+)\s*:?\s*(?:INR|Rs\.?|₹)?\s*([\d,.]+)/i.exec(block);
      const cost = num(/(?:Total\s+)?Cost\s+Value\s*:?\s*(?:INR|Rs\.?|₹)?\s*([\d,.]+)/i.exec(block)?.[1]);
      const mvM = /(?:Market\s+Value|Valuation)\s+on\s+([\w-]+)\s*:?\s*(?:INR|Rs\.?|₹)?\s*([\d,.]+)/i.exec(block);
      const price = num(navM?.[2]);
      const value = mvM ? num(mvM[2]) : units * price;
      const asOf = isoDate(mvM?.[1] || navM?.[1] || '');
      if (scheme && units > 0.0005) {
        out.push({ type: 'mf', name: scheme.name, isin: scheme.isin, units, price, value: Math.round(value * 100) / 100, invested: cost || 0, asOf, institution: scheme.amc, account: scheme.folio });
      }
      scheme = null;
    }
  }
  return out;
}

/**
 * Any statement whose holdings sit one per row with an ISIN (NSDL/CDSL e-CAS, the CAS summary, broker
 * holding statements). On each row the quantity × price = value triple is found among the numbers.
 */
export function parseIsinRows(lines) {
  const out = [];
  const seen = new Set();
  let account = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const acc = /(?:DP\s*Id|Client\s*Id|BO\s*Id|DP\s*ID\s*:?\s*[\w]+\s*Client\s*ID)\s*:?\s*([A-Z0-9]{8,16})/i.exec(line);
    if (acc) account = acc[1];
    const m = ISIN.exec(line);
    if (!m) continue;
    // Numbers after the ISIN (the name may itself hold digits, so it is cut at the first number-only cell).
    let rest = line.slice(m.index + m[1].length);
    const lead = line.slice(0, m.index);
    // Wrapped rows: when the row has fewer than two numbers, the next line usually carries them.
    if ((rest.match(NUM) || []).filter((x) => /\d/.test(x)).length < 2 && lines[i + 1] && !ISIN.test(lines[i + 1])) rest += `  ${lines[i + 1]}`;
    const cells = rest.split(/\s{2,}|\s(?=-?\(?[\d,]*\.?\d+\)?(?:\s|$))/).map((c) => c.trim()).filter(Boolean);
    const nameParts = [];
    const nums = [];
    for (const c of cells) {
      if (/^-?\(?[\d,]*\.?\d+\)?$/.test(c)) nums.push(num(c));
      else if (!nums.length) nameParts.push(c);
    }
    let name = clean(nameParts.join(' ').replace(/#|\*/g, '')) || clean(lead.replace(/^\d+\s+/, ''));
    name = name.replace(/\s+(?:EQ|EQUITY SHARES?|FV|FACE VALUE).*$/i, (x) => (name.length > 40 ? '' : x)).trim();
    const triple = findTriple(nums);
    if (!triple) continue;
    const isin = m[1];
    const key = `${isin}|${triple.units}|${account}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ type: typeOf(isin, name), name: name || isin, isin, units: triple.units, price: triple.price, value: triple.value, invested: 0, account });
  }
  return out;
}

/** Among a row's numbers, the quantity, price and value with quantity × price ≈ value (within 1%). */
export function findTriple(nums) {
  const n = nums.filter((x) => x > 0);
  let best = null;
  for (let k = n.length - 1; k >= 2; k--) {
    for (let i = 0; i < k; i++) {
      for (let j = i + 1; j < k; j++) {
        const [a, b, v] = [n[i], n[j], n[k]];
        if (v <= 0 || Math.abs(a * b - v) / v > 0.01) continue;
        // The quantity is usually the first; when both orders fit, the larger "price" is the price for shares.
        const cand = { units: a, price: b, value: v };
        if (!best || v > best.value) best = cand;
      }
    }
    if (best) return best;
  }
  return null;
}

/** INF… is a mutual fund, INE… a company (or an ETF), IN0…–IN9… government securities and SGBs. */
export function typeOf(isin, name = '') {
  if (isin.startsWith('INF')) return /\b(ETF|BEES|EXCHANGE TRADED)\b/i.test(name) ? 'stock' : 'mf';
  if (/^IN\d/.test(isin)) return 'bond';
  if (/\b(NCD|BOND|DEBENTURE|SGB)\b/i.test(name)) return 'bond';
  return 'stock';
}

/** Lines of text → { kind, asOf, holdings } */
export function parseHoldings(lines) {
  const text = lines.join('\n');
  const kind = detect(text);
  if (!kind) return { kind: null, asOf: null, holdings: [] };
  const asOf = asOfDate(text);
  let holdings = kind === 'mf' ? parseMfCas(lines) : [];
  if (!holdings.length) holdings = parseIsinRows(lines);
  const institution = kind === 'nsdl' ? 'NSDL' : kind === 'cdsl' ? 'CDSL' : '';
  holdings = holdings.map((h) => ({ ...h, asOf: h.asOf || asOf, institution: h.institution || institution }));
  // Depository statements can carry NPS too: "PRAN ID : …" and "Portfolio Value … 1,23,456.78".
  if (kind === 'nsdl' || kind === 'cdsl') {
    const pran = /PRAN\s*(?:ID|No\.?)?\s*:\s*([A-Z0-9]{8,14})/i.exec(text);
    const valueM = /Portfolio\s+Value[^\d\n]*([\d,]+\.\d+)/i.exec(text.slice(pran ? pran.index : 0));
    if (pran && valueM) holdings.push({ type: 'nps', name: 'NPS', account: pran[1], value: num(valueM[1]), invested: 0, asOf, institution: 'NPS (via ' + institution + ')' });
  }
  return { kind, asOf, holdings };
}

export const KIND_LABEL = { mf: 'CAMS / KFintech mutual fund statement', nsdl: 'NSDL e-CAS', cdsl: 'CDSL e-CAS', holdings: 'holdings statement' };
