// Encryption for the app lock: a passcode becomes an AES-256-GCM key with PBKDF2-HMAC-SHA256.
// 600,000 iterations is OWASP's minimum for PBKDF2-SHA256. Pure functions, no storage, no DOM.
export const ITERATIONS = 600000;

const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export const available = () => !!globalThis.crypto?.subtle;

/** The key for a passcode: { key, salt, iterations }. Leave out `salt` to start a new vault. */
export async function deriveKey(passcode, salt = b64(crypto.getRandomValues(new Uint8Array(16))), iterations = ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passcode.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { key, salt, iterations };
}

/** Encrypts a value. A fresh random IV every time, as AES-GCM requires. */
export async function seal({ key, salt, iterations }, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value)));
  return { v: 1, salt, iterations, iv: b64(iv), data: b64(new Uint8Array(data)) };
}

/** Decrypts a box with a passcode. Returns { value, vault } or throws when the passcode is wrong. */
export async function unseal(box, passcode) {
  const vault = await deriveKey(passcode, box.salt, box.iterations);
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, vault.key, unb64(box.data));
  } catch {
    throw new Error('That passcode is not right.');
  }
  return { value: JSON.parse(new TextDecoder().decode(plain)), vault };
}
