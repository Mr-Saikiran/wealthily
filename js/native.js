// Helpers for the Android and iOS apps. The site has no bundler, so plugins are
// called through the bridge Capacitor injects: Capacitor.nativePromise(plugin, method, options).
// On the website every check here is false and the browser paths are used.

const cap = () => window.Capacitor;
export const isNative = () => !!(cap()?.isNativePlatform?.() && cap().nativePromise);
const hasPlugin = (name) => isNative() && (cap().PluginHeaders || []).some((h) => h.name === name);
const call = (plugin, method, options = {}) => cap().nativePromise(plugin, method, options);

const toBase64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

// Writes the file to the app's cache and opens the share sheet, so it can be saved to Files,
// Drive or sent on. Returns false when the native path is not available.
export async function shareFile(filename, text) {
  if (!hasPlugin('Filesystem') || !hasPlugin('Share')) return false;
  const written = await call('Filesystem', 'writeFile', { path: filename, data: toBase64(text), directory: 'CACHE', recursive: true });
  try { await call('Share', 'share', { title: filename, files: [written.uri] }); } catch { /* share sheet closed */ }
  return true;
}

// Opens https links in the system browser (or the app that owns the link, such as Claude),
// instead of inside the app's web view.
export function openExternal(url) {
  if (hasPlugin('AppLauncher')) return call('AppLauncher', 'openUrl', { url }).then(() => true, () => false);
  return Promise.resolve(false);
}

// Light or dark status bar icons to match the theme.
export function setBarStyle(dark) {
  if (hasPlugin('SystemBars')) call('SystemBars', 'setStyle', { style: dark ? 'DARK' : 'LIGHT' }).catch(() => {});
}

export function initNative() {
  if (!isNative()) return;
  document.documentElement.classList.add('native');
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="http"]');
    if (!a || e.defaultPrevented) return;
    if (new URL(a.href).origin === location.origin) return;
    e.preventDefault();
    openExternal(a.href).then((ok) => { if (!ok) window.open(a.href, '_blank'); });
  });
}

// Requests made by the phone itself, which other sites' CORS rules don't limit.
export const canFetch = () => hasPlugin('CapacitorHttp');
export async function nativeFetch({ url, method = 'GET', headers = {}, data }) {
  const res = await call('CapacitorHttp', 'request', { url, method, headers, data, responseType: 'json', disableRedirects: true });
  let body = res.data;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  return { status: res.status, data: body, message: body?.message || body?.error };
}
