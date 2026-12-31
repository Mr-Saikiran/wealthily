// The saved data: app lock, keys, and the move from the old address.
import test from 'node:test';
import assert from 'node:assert/strict';

class Area { #m = new Map(); getItem(k) { return this.#m.has(k) ? this.#m.get(k) : null; } setItem(k, v) { this.#m.set(k, String(v)); } removeItem(k) { this.#m.delete(k); } keys() { return [...this.#m.keys()]; } }
const local = new Area();
const session = new Area();
Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true });
Object.defineProperty(globalThis, 'sessionStorage', { value: session, configurable: true });
const store = await import('../js/store.js');
const { deriveKey, seal, unseal, ITERATIONS } = await import('../js/vault.js');
const { plan } = await import('../js/move.js');

test('vault: opens with its passcode only, and never repeats an IV', async () => {
  assert.ok(ITERATIONS >= 600000);
  const v = await deriveKey('blue kettle train', undefined, 1000);
  const a = await seal(v, { x: '₹' });
  const b = await seal(v, { x: '₹' });
  assert.notEqual(a.iv, b.iv);
  assert.deepEqual((await unseal(a, 'blue kettle train')).value, { x: '₹' });
  await assert.rejects(unseal(a, 'blue kettle'), /not right/);
  await assert.rejects(unseal({ ...a, data: b.data }, 'blue kettle train'), /not right/);
});

test('app lock: encrypts data and keys, survives a restart, and comes off cleanly', async () => {
  store.saveWealth({ holdings: [{ id: '1', name: 'Secret FD', value: 5 }], debts: [], connections: {} });
  store.setApiKey('sk-ant-test', true);
  store.setConnectorKey('coindcx', { key: 'k', secret: 'topsecret' }, true);
  await store.setPasscode('correct horse');
  assert.deepEqual(local.keys(), ['wealthily:vault']);
  assert.doesNotMatch(local.getItem('wealthily:vault'), /Secret FD|sk-ant|topsecret/);

  store.saveWealth({ ...store.getWealth(), debts: [{ id: 'd' }] });
  await store.flush();
  store.load(); // as after a reload
  assert.ok(store.isLocked());
  assert.equal(store.apiKey(), '');
  assert.equal(store.getWealth().holdings.length, 0);
  const before = local.getItem('wealthily:vault');
  store.saveProfile({ wipe: true }); // nothing may be saved over a locked vault
  await store.flush();
  assert.equal(local.getItem('wealthily:vault'), before);
  await assert.rejects(store.unlock('wrong horse'), /not right/);

  store.load();
  await store.unlock('correct horse');
  assert.equal(store.getWealth().debts[0].id, 'd');
  assert.equal(store.apiKey(), 'sk-ant-test');
  assert.equal(store.connectorKeys().coindcx.secret, 'topsecret');

  await assert.rejects(store.removePasscode('nope nope'), /not right/);
  assert.ok(store.hasLock());
  await store.removePasscode('correct horse');
  assert.equal(local.getItem('wealthily:vault'), null);
  store.load();
  assert.equal(store.getWealth().holdings[0].name, 'Secret FD');
  assert.equal(store.apiKey(), 'sk-ant-test');
});

test('keys not to be remembered stay in this tab when another connector changes', () => {
  store.eraseAll();
  store.setConnectorKey('kite', { apiSecret: 's' }, false);
  store.setConnectorKey('wazirx', { key: 'w' }, true);
  store.setConnectorKey('kite', { apiSecret: 's', accessToken: 't' }); // no choice given: stays where it was
  assert.doesNotMatch(local.getItem('wealthily:connectors'), /apiSecret/);
  assert.equal(store.connectorKeys().kite.accessToken, 't');
  store.setConnectorKey('wazirx', null);
  assert.equal(local.getItem('wealthily:connectors'), null);
  assert.equal(store.connectorKeys().kite.apiSecret, 's');
});

test('move from the old address: fills what is missing and never overwrites silently', () => {
  const data = JSON.stringify({ wealth: { holdings: [1] } });
  const none = {};
  assert.deepEqual(plan({ 'finadvizor:v1': data, 'wealthily:apikey': 'k', mode: 'dark', other: 'x' }, none), { write: { 'wealthily:apikey': 'k', mode: 'dark', 'wealthily:v1': data }, conflict: false, data });
  // only settings here: the older data wins
  assert.equal(plan({ 'wealthily:v1': data }, { 'wealthily:v1': '{"settings":{}}' }).write['wealthily:v1'], data);
  // data on both sides: ask
  const both = plan({ 'wealthily:v1': data, 'wealthily:apikey': 'old' }, { 'wealthily:v1': '{"profile":{}}', 'wealthily:apikey': 'new' });
  assert.equal(both.conflict, true);
  assert.deepEqual(both.write, {});
  // locked here: nothing goes beside the vault in plain form
  assert.deepEqual(plan({ 'wealthily:v1': data, 'wealthily:apikey': 'k' }, { 'wealthily:vault': '{}' }).write, {});
});
