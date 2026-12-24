// Reads a statement file or link into transactions. PDFs are read in the browser with pdf.js
// (loaded only when needed); nothing is uploaded. Links are fetched by the phone app itself, by the
// browser when the host allows it, or else through techswitch.in's statement fetcher (PDF/CSV only,
// nothing kept), because report hosts such as Axio's do not let other websites read their files.
import { rowsFromPages, rowsFromText, toTransactions, toLines } from './engines/statement.js';
import { isNative } from './native.js';

let pdfjsPromise;
async function pdfjs() {
  pdfjsPromise ??= import('./vendor/pdf.js').then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.js', import.meta.url).href;
    return lib;
  });
  return pdfjsPromise;
}

const isPdfBytes = (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

async function readPdf(bytes, askPassword) {
  const lib = await pdfjs();
  let password;
  for (let attempt = 0; ; attempt++) {
    try {
      const task = lib.getDocument({ data: bytes.slice(), password, isEvalSupported: false });
      const doc = await task.promise;
      const pages = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const content = await (await doc.getPage(i)).getTextContent();
        pages.push(content.items.filter((t) => t.str && t.str.trim()).map((t) => ({ str: t.str, x: t.transform[4], y: t.transform[5], w: t.width, h: t.height })));
      }
      task.destroy();
      return pages;
    } catch (e) {
      if (e?.name !== 'PasswordException') throw e;
      password = await askPassword(attempt > 0);
      if (password == null) throw new Error('This PDF is password-protected. Bank statements often use your date of birth or customer ID; a CAMS statement uses the password you set when requesting it; NSDL and CDSL statements use your PAN.');
    }
  }
}

/** bytes (Uint8Array) of a PDF, CSV or text statement → { txns, period, layout } */
export async function readStatement(bytes, { name = 'statement', source = 's', askPassword = async () => null } = {}) {
  let parsed;
  if (isPdfBytes(bytes)) {
    const pages = await readPdf(bytes, askPassword);
    if (!pages.some((p) => p.length)) throw new Error('This PDF has no text in it (it is probably a scan or photo), so the transactions cannot be read. Download the statement again as a PDF or CSV from the bank or app.');
    parsed = rowsFromPages(pages);
  } else {
    const text = new TextDecoder().decode(bytes);
    if (/<html|<!doctype/i.test(text.slice(0, 500))) throw new Error('That is a web page, not a statement file. Use the link to the PDF or CSV itself.');
    parsed = rowsFromText(text);
  }
  const txns = toTransactions(parsed.rows, { order: parsed.order, source });
  if (!txns.length) throw new Error(`No transactions found in ${name}. Wealthily reads statements with a date and an amount on each row.`);
  return { txns, period: parsed.period, layout: parsed.layout };
}

/** A PDF's text, one string per printed line (for holdings statements such as CAS). */
export async function pdfLines(bytes, askPassword = async () => null) {
  if (!isPdfBytes(bytes)) throw new Error('That file is not a PDF. Use the CAS PDF from your email.');
  const pages = await readPdf(bytes, askPassword);
  if (!pages.some((p) => p.length)) throw new Error('This PDF has no text in it (it is probably a scan), so it cannot be read.');
  return pages.flatMap((items) => toLines(items, 2.5).map((l) => l.items.map((i) => i.str).join('  ').replace(/[ \t]{3,}/g, '  ').trim()).filter(Boolean));
}

export async function readFile(file, opts) {
  return readStatement(new Uint8Array(await file.arrayBuffer()), { name: file.name, ...opts });
}

const fromBase64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** Downloads a statement link. Returns its bytes. */
export async function fetchLink(raw) {
  let url;
  try { url = new URL(String(raw).trim()); } catch { throw new Error('That does not look like a link. Paste the whole address, starting with https://'); }
  if (url.protocol !== 'https:') throw new Error('Only https links can be fetched.');

  // Phone apps: the native HTTP client has no CORS limits.
  if (isNative() && (window.Capacitor.PluginHeaders || []).some((h) => h.name === 'CapacitorHttp')) {
    try {
      const res = await window.Capacitor.nativePromise('CapacitorHttp', 'request', { url: url.href, method: 'GET', responseType: 'arraybuffer', headers: {} });
      if (res.status >= 200 && res.status < 300 && typeof res.data === 'string') return fromBase64(res.data);
      if (res.status === 403 || res.status === 410) throw new Error('The link was refused. Links to reports often expire after a day; get a fresh one.');
    } catch (e) {
      if (/refused/.test(e.message)) throw e;
    }
  }
  // Browsers: the host may allow it directly.
  try {
    const res = await fetch(url.href, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) });
    if (res.ok) return new Uint8Array(await res.arrayBuffer());
  } catch { /* blocked by CORS; use the fetcher */ }
  const base = isNative() ? 'https://techswitch.in/wealthily/' : new URL('./', location.href).href;
  let res;
  try {
    res = await fetch(new URL(`api/fetch?url=${encodeURIComponent(url.href)}`, base), { credentials: 'omit', signal: AbortSignal.timeout(60000) });
  } catch (e) {
    throw new Error(e?.name === 'TimeoutError' ? 'The link took too long to download. Try again, or download the file and attach it instead.' : 'Could not download that link. Check your connection, or download the file and attach it instead.');
  }
  if (!res.ok) {
    const msg = (await res.text().catch(() => '')).trim();
    throw new Error(res.status === 404 && !msg.includes(' ') ? 'Fetching links needs the techswitch.in site; download the file and attach it instead.' : msg || `The link could not be fetched (${res.status}).`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

export const linkName = (raw) => { try { return decodeURIComponent(new URL(raw).pathname.split('/').pop()) || 'linked statement'; } catch { return 'linked statement'; } };
