const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {serveLocalHTML} = require('../electron/local-html.cjs');
const {createDownloads} = require('../electron/downloads.cjs');
const {configureUpdates, publisherFeed} = require('../electron/mac-updates.cjs');

async function temp(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'ooton-hardening-'));
  t.after(() => fs.rm(dir,{recursive:true,force:true}));
  return dir;
}

test('local HTML stays in an opaque origin and local links cannot read neighboring files', async t => {
  const dir = await temp(t), file = path.join(dir,'example.html'), link = path.join(dir,'link.html');
  await fs.writeFile(file,'<p>Preview</p>');
  await fs.symlink(file,link);
  const request = (file,method='GET') => new Request(pathToFileURL(file),{method});
  const response = await serveLocalHTML(request(file));
  assert.equal(response.status,200);
  assert.equal(await response.text(),'<p>Preview</p>');
  const policy = response.headers.get('content-security-policy');
  assert.match(policy,/sandbox allow-scripts;/);
  assert.match(policy,/default-src 'none'/);
  assert.doesNotMatch(policy,/allow-same-origin/);
  assert.equal((await serveLocalHTML(request(link))).ok,false);
  assert.equal((await serveLocalHTML(request(path.join(dir,'notes.txt')))).ok,false);
  assert.equal((await serveLocalHTML(request(file,'POST'))).ok,false);
});

test('downloads recheck the actual saved file type and execute bits when opened', async t => {
  const dir = await temp(t), regular = path.join(dir,'notes.txt');
  await fs.writeFile(regular,'example');
  const opened = [], service = createDownloads({notify(){},openFile:async file=>{opened.push(file);return ''}});
  function complete(file) {
    const item = Object.assign(new EventEmitter(),{getURL:()=> 'https://example.test/download',getFilename:()=> 'notes.txt',
      getReceivedBytes:()=>1,getTotalBytes:()=>1,getCurrentBytesPerSecond:()=>0,getSavePath:()=>file,getState:()=> 'progressing',isPaused:()=>false});
    service.track(1,item);item.emit('done',{},'completed');return service.list(1).items[0];
  }
  const good = complete(regular);
  assert.equal(good.canOpen,true);
  assert.equal(await service.open(1,good.id),true);
  for (const name of ['installer.pkg','run.command','app.exe','unknown','link.txt']) {
    const file = path.join(dir,name);
    if(name === 'link.txt') await fs.symlink(regular,file); else await fs.writeFile(file,'sample');
    const row = complete(file);
    assert.equal(row.canOpen,false);assert.equal(row.canReveal,true);assert.equal(await service.open(1,row.id),false);
  }
  if (process.platform !== 'win32') { await fs.chmod(regular,0o755); assert.equal(await service.open(1,good.id),false); }
  assert.deepEqual(opened,[regular]);
});

test('manual local builds never contact an update server and signed releases use the packaged feed', async () => {
  const app = new EventEmitter(), updater = new EventEmitter(), notices = [];
  let checks=0, installs=0;
  const notify=async info=>{notices.push(info.message);return {response:0}};
  updater.setFeedURL=opts=>assert.deepEqual(opts,{url:'https://updates.example.test/releases.json',serverType:'json'});
  updater.checkForUpdates=()=>{checks++};updater.quitAndInstall=()=>{installs++};
  configureUpdates({app,updater,notify})();
  assert.equal(checks,0);assert.match(notices.pop(),/manual/);
  for(const url of ['file:///tmp/feed','http://example.test/feed','https://name:pw@example.test/feed']) assert.throws(()=>publisherFeed(url));
  const manual=configureUpdates({app,updater,notify,feed:'https://updates.example.test/releases.json'});
  assert.equal(checks,1);manual();assert.equal(checks,1);
  updater.emit('error',new Error('offline'));assert.match(notices.pop(),/could not check/);
  manual();assert.equal(checks,2);updater.emit('update-not-available');assert.match(notices.pop(),/latest published/);
  updater.emit('update-downloaded');await Promise.resolve();assert.equal(installs,0);
  app.emit('will-quit');
});
