const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const feedURL = 'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard/tif.mini-onlydomains.txt';
const maxBytes = 12 * 1024 * 1024;
const refreshAfter = 24 * 60 * 60 * 1000;

function parseList(text) {
  if (Buffer.byteLength(text) > maxBytes) throw Error('Oversized threat list');
  const hosts = new Set();
  let skipped = 0;
  for (const line of text.split('\n')) {
    const host = line.trim().toLowerCase();
    if (!host || host.startsWith('#') || host.startsWith('!')) continue;
    if (host.length > 253 || !host.includes('.') ||
        !host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
    {
      skipped++;
      continue;
    }
    hosts.add(host);
  }
  if (hosts.size < 1000 || skipped > hosts.size / 50) throw Error('Incomplete threat list');
  return hosts;
}

async function downloadList(fetchURL) {
  const response = await fetchURL(feedURL, {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes)
    throw Error('Threat list unavailable');
  let length = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > maxBytes) throw Error('Oversized threat list');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return {text, hosts: parseList(text)};
}

function createList({cache, seed, fetchURL}) {
  let hosts = new Set(), nextUpdate = 0, pending;
  async function initialize() {
    for (const file of [cache, seed].filter(Boolean)) {
      try {
        const stat = await fs.stat(file);
        if (!stat.isFile() || stat.size > maxBytes) continue;
        hosts = parseList(await fs.readFile(file, 'utf8'));
        if (file === cache) nextUpdate = Math.min(Date.now(), stat.mtimeMs) + refreshAfter;
        break;
      } catch { /* Try the packaged snapshot if the local cache is unreadable. */ }
    }
    return hosts.size > 0;
  }
  function refresh() {
    if (pending) return pending;
    if (Date.now() < nextUpdate) return Promise.resolve();
    pending = (async () => {
      try {
        const updated = await downloadList(fetchURL);
        hosts = updated.hosts;
        nextUpdate = Date.now() + refreshAfter;
        if (cache) {
          const tmp = cache + '.' + randomUUID() + '.tmp';
          try {
            await fs.mkdir(path.dirname(cache), {recursive: true});
            await fs.writeFile(tmp, updated.text, {flag: 'wx', mode: 0o600});
            await fs.rename(tmp, cache);
          } finally { await fs.rm(tmp, {force: true}); }
        }
      } catch {
        nextUpdate = Date.now() + 15 * 60 * 1000;
      } finally { pending = undefined; }
    })();
    return pending;
  }
  function flagged(raw) {
    const url = new URL(raw);
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) return null;
    const host = url.hostname.replace(/\.$/, '');
    let suffix = host;
    while (suffix.includes('.')) {
      if (hosts.has(suffix)) return host;
      suffix = suffix.slice(suffix.indexOf('.') + 1);
    }
    return null;
  }
  return {initialize, refresh, flagged};
}

function warning(host) {
  return {
    type: 'warning', title: 'OOton · Website warning', message: 'This website may be dangerous',
    detail: host + ' is on a list of dangerous sites. Attackers might try to steal your passwords or payment details. Are you sure you want to continue?',
    buttons: ['Go back', 'Continue anyway'], defaultId: 0, cancelId: 0, noLink: true
  };
}

// A decision resolves only the held request. There is no per-site or window-wide exception.
function createGuard({list, windowFor, ask}) {
  const open = new WeakSet();
  return async function check(page, url) {
    const host = list.flagged(url);
    if (!host) return {cancel: false};
    if (!page || page.isDestroyed()) return {cancel: true};
    const win = windowFor(page);
    if (!win || win.isDestroyed() || open.has(win)) return {cancel: true};
    open.add(win);
    try {
      const answer = await ask(win, warning(host));
      return {cancel: answer.response !== 1 || page.isDestroyed() || win.isDestroyed() || windowFor(page) !== win};
    } finally { open.delete(win); }
  };
}
module.exports = {createList, createGuard, downloadList, parseList};
