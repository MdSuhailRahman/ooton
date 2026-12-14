const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {createGuard, createList} = require('../electron/dangerous-sites.cjs');
const rows = Array.from({length: 1000}, (_, i) => 'fixture' + i + '.test').join('\n');
async function fixture(t, fetchURL = () => { throw Error('offline'); }) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ooton-warning-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const cache = path.join(dir, 'cache.txt'), seed = path.join(dir, 'seed.txt');
  await fs.writeFile(seed, '# local test data\n' + rows + '\nflagged.test\n');
  const list = createList({cache, seed, fetchURL});
  await list.initialize();
  return {list, cache, seed};
}
test('matches the destination and its subdomains without leaking URL contents or matching lookalikes', async t => {
  const {list} = await fixture(t);
  assert.equal(list.flagged('https://u:p@Login.Flagged.Test./a?private=1'), 'login.flagged.test');
  for (const url of ['https://unflagged.test/', 'https://flagged.test.safe.test/', 'https://flagged.test@safe.test/', 'file:///flagged.test'])
    assert.equal(list.flagged(url), null);
});
test('downloads only a fixed feed, shares refreshes and restores the cached list offline', async t => {
  let calls = 0;
  const {list,cache,seed} = await fixture(t, async (url, options) => {
    calls++;
    assert.equal(new URL(url).hostname, 'cdn.jsdelivr.net');
    assert.equal(options.credentials, 'omit');
    return new Response(rows + '\nupdated.test\n');
  });
  await Promise.all([list.refresh(), list.refresh()]);
  assert.equal(calls, 1);
  const restored = createList({cache,seed,fetchURL: () => {throw Error('offline')}});
  await restored.initialize();
  assert.equal(restored.flagged('https://updated.test/'), 'updated.test');
  assert.equal(restored.flagged('https://flagged.test/'), null);
});
test('invalid updates and corrupted cache preserve the working bundled protection', async t => {
  const {list,cache,seed} = await fixture(t, () => new Response('<html>Unavailable</html>'));
  await list.refresh();
  assert.equal(list.flagged('https://flagged.test/'), 'flagged.test');
  await fs.writeFile(cache, 'truncated');
  const restored = createList({cache,seed,fetchURL: () => {throw Error('offline')}});
  await restored.initialize();
  assert.equal(restored.flagged('http://flagged.test/'), 'flagged.test');
});
test('only explicit Continue releases one request, Go back and dismissal cancel, clean pages pass silently', async t => {
  const {list} = await fixture(t);
  const win = {isDestroyed: () => false}, page = {isDestroyed: () => false};
  let calls = 0, response = 0;
  const check = createGuard({list,windowFor: () => win, ask: async (owner, options) => {
    calls++;
    assert.equal(owner, win);
    assert.equal(options.cancelId, 0);
    assert.equal(options.defaultId, 0);
    assert.deepEqual(options.buttons, ['Go back','Continue anyway']);
    assert.match(options.detail, /flagged\.test/);
    assert.doesNotMatch(options.detail, /private/);
    return {response};
  }});
  const url = 'https://flagged.test/?private=yes';
  assert.equal((await check(page, 'https://safe.test/')).cancel, false);
  assert.equal((await check(page, url)).cancel, true);
  response = 1;
  assert.equal((await check(page, url)).cancel, false);
  response = -1;
  assert.equal((await check(page, url)).cancel, true);
  assert.equal(calls, 3);
});
test('no warning storm, cross-tab approval, or approval after tab closure', async t => {
  const {list} = await fixture(t);
  let resolve, closed = false;
  const win = {isDestroyed: () => false}, page = {isDestroyed: () => closed};
  const check = createGuard({list,windowFor: () => win,ask: () => new Promise(r => {resolve = r;})});
  const url = 'https://flagged.test/';
  const first = check(page, url);
  assert.equal((await check({isDestroyed: () => false}, url)).cancel, true);
  closed = true;
  resolve({response: 1});
  assert.equal((await first).cancel, true);
  assert.equal((await check(null, url)).cancel, true);
});
