const {test} = require('node:test');
const assert = require('node:assert/strict');
const {mkdtemp,rm,writeFile,unlink} = require('node:fs/promises');
const path = require('node:path');
const {tmpdir} = require('node:os');
const {canOpenZoom,createZoomLauncher} = require('../electron/zoom-links.cjs');
const {verifyPhrase} = require('../electron/windows-vault.cjs');
const page='https://us02web.zoom.us/j/123', link='zoommtg://zoom.us/join?action=join&confno=123';
test('Zoom join accepts official meeting origins and blocks unrelated protocols, hosts and actions',()=>{
  assert.ok(canOpenZoom(page,link));
  for(const url of ['https://zoom.us.bad.test','http://zoom.us','https://evil.test'])assert.equal(canOpenZoom(url,link),false);
  for(const url of ['file:///tmp/a','zoommtg://zoom.us@elsewhere.test/join','zoommtg://zoom.us:42/join','zoommtg://zoom.us/unrelated'])assert.equal(canOpenZoom(page,url),false);
});
test('Zoom handoff deduplicates requests, respects cancellation and checks the page again after confirmation',async()=>{
  const guest={isDestroyed:()=>false, mainFrame:{},getURL:()=>page}, win={isDestroyed:()=>false};
  let accept, launches=0, notices=0, prompts=0;
  const open=createZoomLauncher({confirm:()=>{prompts++;return new Promise(r=>accept=r)},launch:async()=>{launches++;throw Error()},failed:()=>{notices++}});
  const start=()=>open(guest,win,link,page);
  const first=start();await start();accept(false);await first;assert.equal(prompts,1);assert.equal(launches,0);
  const stale=start();guest.mainFrame={};accept(true);await stale;assert.equal(launches,0);
  const last=start();accept(true);await last;assert.equal(launches,1);assert.equal(notices,1);
});
test('Windows vault verification supports initial setup, rejects wrong passphrases and prevents reenrollment over saved passwords',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'deepsearch-verification-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const phrase='only a test passphrase';
  await verifyPhrase(dir,create=>{assert.ok(create);return phrase});
  await verifyPhrase(dir,create=>{assert.equal(create,false);return phrase});
  await assert.rejects(verifyPhrase(dir,()=> 'wrong phrase'),/Incorrect/);
  await unlink(path.join(dir,'vault-verifier.v1.json'));
  await writeFile(path.join(dir,'passwords.v1.enc'),'fixture');
  await assert.rejects(verifyPhrase(dir,()=>assert.fail()),/missing/);
});
