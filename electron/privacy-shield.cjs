const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

function webOrigin(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.origin;
  } catch {}
  return null;
}

// Only denials persist. Grants always require the existing OS and per-document consent flow.
function createSiteShield(directory) {
  const file = directory && path.join(directory, 'blocked-site-devices.json');
  const pages = new WeakMap();
  const blocked = new Set();
  const revisions = new Map();
  if (file && fs.existsSync(file)) {
    try {
      const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(rows)) for (const key of rows) if (typeof key === 'string') blocked.add(key);
    } catch {
      // An unreadable preference file must not interrupt startup. Device access still requires consent.
      console.warn('OOton could not read the site permission preferences.');
    }
  }
  const keyFor = (origin, type) => origin + ' ' + type;
  function revision(origin, type) { return revisions.get(keyFor(origin,type)) || 0; }
  function denies(origin, type) { return blocked.has(keyFor(origin,type)); }

  function watch(page) {
    const state = {origin:null, count:0, rejected:0};
    pages.set(page,state);
    page.on('did-navigate', (_event, url, responseCode) => {
      state.origin = responseCode > 0 ? webOrigin(url) : null;
      state.count = 0; state.rejected = 0;
    });
    page.on('did-fail-load', (_event, code, _message, _url, isMainFrame) => {
      if (isMainFrame && code !== -3) { state.origin = null; state.count = 0; }
    });
  }
  function record(page) {
    const state = pages.get(page);
    if (state?.origin) state.count++;
  }
  function current(page, expectedURL) {
    if (!page || page.isDestroyed()) return null;
    const state = pages.get(page);
    if (!state?.origin || state.origin !== webOrigin(expectedURL) ||
        state.origin !== webOrigin(page.getURL()) || state.origin !== page.mainFrame.origin) return null;
    return state;
  }
  function setBlocked(page, expectedURL, type, value) {
    const state = current(page, expectedURL);
    if (!state || !['audio','video'].includes(type) || typeof value !== 'boolean') return false;
    const key = keyFor(state.origin,type);
    if (blocked.has(key) === value) return true;
    const next = new Set(blocked);
    if (value) next.add(key); else next.delete(key);
    if (file) {
      const tmp = file + '.' + randomUUID();
      try {
        fs.writeFileSync(tmp, JSON.stringify([...next]), {mode:0o600, flag:'wx'});
        fs.renameSync(tmp, file);
      } finally { fs.rmSync(tmp,{force:true}); }
    }
    if (value) blocked.add(key); else blocked.delete(key);
    revisions.set(key, revision(state.origin,type) + 1);
    return true;
  }
  return {watch, record, current, denies, revision, setBlocked};
}

module.exports = {createSiteShield};
