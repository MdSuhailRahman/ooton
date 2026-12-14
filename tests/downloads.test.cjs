const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDownloads } = require('../electron/downloads.cjs');

function transfer(file, total = 100) {
  const item = new EventEmitter();
  return Object.assign(item, {
    received: 0, paused: false, getFilename: () => path.basename(file),
    getSavePath: () => file, getState: () => 'progressing', isPaused: () => item.paused,
    getTotalBytes: () => total, getReceivedBytes: () => item.received, getCurrentBytesPerSecond: () => 1600,
  });
}

test('download snapshots track concurrent, paused and unknown-size transfers and isolate windows', () => {
  const updates = [];
  const downloads = createDownloads({ notify: (id, data) => updates.push([id, data]) });
  const a = transfer('/tmp/a'), b = transfer('/tmp/b', 0), c = transfer('/tmp/c');
  downloads.track(1, a); downloads.track(1, b); downloads.track(2, c);
  a.received = 25; a.emit('updated', {}, 'progressing');
  const previous = downloads.list(1);
  assert.deepEqual(previous.items.map(x => [x.filename, x.total, x.received, x.speed]), [['b',0,0,1600],['a',100,25,1600]]);
  assert.deepEqual(downloads.list(2).items.map(x => x.filename), ['c']);
  a.paused = true; a.emit('updated', {}, 'progressing');
  assert.equal(downloads.list(1).items[1].state, 'paused');
  assert.equal(downloads.list(1).items[1].speed, 0);
  assert.equal(previous.items[1].state, 'progressing');
  b.emit('updated', {}, 'interrupted');
  assert.equal(downloads.list(1).items[0].done, false);
  b.emit('done', {}, 'cancelled');
  assert.equal(downloads.list(1).items[0].canReveal, false);
  assert.ok(downloads.list(1).revision > previous.revision);
  assert.ok(updates.length >= 7);
  downloads.detach(1);
  a.emit('done', {}, 'completed');
  assert.deepEqual(downloads.list(1), {revision:0, items:[]});
});

test('Finder actions accept only a transfer belonging to this window and its recorded path', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'deepsearch-download-'));
  t.after(() => rmSync(dir, { recursive:true, force:true }));
  const shown = [];
  const downloads = createDownloads({notify(){}, showFile: p => shown.push(p), showFolder: p => {shown.push(p);return '';}});
  const file = path.join(dir,'finished.txt'), item = transfer(file);
  downloads.track(1, item);
  const {id} = downloads.list(1).items[0];
  assert.equal(await downloads.reveal(2,id),false);
  assert.equal(await downloads.reveal(1,file),false);
  assert.equal(await downloads.reveal(1,id),true);
  writeFileSync(file+'.crdownload','pending');
  assert.equal(await downloads.reveal(1,id),true);
  item.received=100; item.emit('done',{},'completed');
  assert.equal(await downloads.reveal(1,id),false);
  writeFileSync(file,'finished');
  assert.equal(await downloads.reveal(1,id),true);
  assert.deepEqual(shown,[dir,file+'.crdownload',file]);
  assert.equal(downloads.list(1).items[0].speed,0);
  assert.ok(!JSON.stringify(downloads.list(1)).includes(dir));
});
