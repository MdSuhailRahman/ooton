const { randomUUID } = require('node:crypto');
const { existsSync, lstatSync } = require('node:fs');
const path = require('node:path');

// Offer direct opening for ordinary document/media types. Unknown types, installers,
// aliases, executable files and links can still be located with Show in Finder.
function canOpenFile(file) {
  if (!path.isAbsolute(file) || !/\.(?:txt|pdf|png|jpe?g|gif|webp|avif|heic|mp[34]|m4[av]|mov|wav|webm|html?|xhtml)$/i.test(file)) return false;
  try {
    const stat = lstatSync(file);
    return stat.isFile() && (process.platform === 'win32' || !(stat.mode & 0o111));
  } catch { return false; }
}

// File paths stay in the main process. A window can reveal only its own transfers.
function createDownloads({ notify, showFile, showFolder, openFile }) {
  const owners = new Map();
  function list(owner) {
    const session = owners.get(owner);
    return { revision: session?.revision ?? 0, items: session?.rows.map(row => ({ ...row.info })) ?? [] };
  }
  function track(owner, item) {
    let session = owners.get(owner);
    if (!session) {
      session = { revision: 0, rows: [] };
      owners.set(owner, session);
    }
    let domain = ''; try { domain = new URL(item.getURL()).hostname; } catch { /* Local download. */ }
    const row = { path: '', info: {
      domain, id: randomUUID(), filename: path.basename(item.getFilename()), received: 0, total: 0, speed: 0,
      state: 'progressing', done: false, canReveal: false, finishedAt: 0,
    } };
    session.rows.unshift(row);
    function update(state, done = false) {
      if (owners.get(owner) !== session) return;
      row.path = item.getSavePath() || row.path;
      Object.assign(row.info, {
        received: Math.max(0, item.getReceivedBytes()), total: Math.max(0, item.getTotalBytes()),
        speed: done || item.isPaused() ? 0 : Math.max(0, item.getCurrentBytesPerSecond()),
        state: !done && state === 'progressing' && item.isPaused() ? 'paused' : state,
        canOpen: done && state === 'completed' && canOpenFile(row.path),
        done, canReveal: Boolean(row.path) && (!done || state === 'completed'), finishedAt: done ? Date.now() : 0,
      });
      if (done) {
        let finished = 0;
        session.rows = session.rows.filter(entry => !entry.info.done || ++finished <= 30);
      }
      session.revision++;
      notify(owner, list(owner));
    }
    item.on('updated', (_event, state) => update(state));
    item.once('done', (_event, state) => update(state, true));
    update(item.getState());
  }
  async function reveal(owner, id) {
    const row = owners.get(owner)?.rows.find(entry => entry.info.id === id);
    if (!row?.info.canReveal || !path.isAbsolute(row.path)) return false;
    if (row.info.done) {
      if (!existsSync(row.path)) return false;
      showFile(row.path);
    } else if (existsSync(row.path + '.crdownload')) {
      showFile(row.path + '.crdownload');
    } else {
      return (await showFolder(path.dirname(row.path))) === '';
    }
    return true;
  }
  async function open(owner,id) {
    const row=owners.get(owner)?.rows.find(entry=>entry.info.id===id);
    return !!(row?.info.done && row.info.state==='completed' && canOpenFile(row.path) && await openFile(row.path,owner)==='');
  }
  function clear(owner) {
    const session=owners.get(owner);
    if (!session) return;
    session.rows=session.rows.filter(row=>!row.info.done);
    session.revision++;
    notify(owner,list(owner));
  }
  return { list, track, reveal, open, clear, detach: owner => owners.delete(owner) };
}
module.exports = { createDownloads };
