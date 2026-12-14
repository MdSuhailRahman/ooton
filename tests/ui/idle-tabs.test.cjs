const {test} = require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs/promises'), os=require('node:os'), path=require('node:path');
const {_electron}=require('playwright');
const {origin,address}=require('./fixtures.cjs');

test('returning after two idle minutes keeps the same Electron guest, document, draft and scroll position', {timeout:80000}, async t=>{
  const server=await origin();t.after(()=>server.close());
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'deepsearch-uitest-'));
  t.after(()=>fs.rm(profile,{recursive:true,force:true}));
  const args=[path.join(__dirname,'electron-fixture.cjs'),'--user-data-dir='+profile,'--disable-gpu'];
  if(process.env.DEEPSEARCH_TEST_CONTAINER==='1')args.push('--no-sandbox','--disable-dev-shm-usage');
  const app=await _electron.launch({executablePath:require('electron'),args,timeout:20000}); t.after(()=>app.close());
  const page=await app.firstWindow();await page.locator('.browser-shell').waitFor();await page.clock.install();
  await address(page,server.url+'/fixture');
  const view=page.locator('.np-primary webview');
  await page.waitForFunction(()=>{try{return document.querySelector('.np-primary webview')?.getTitle()==='Local sign-in'}catch{return false}});
  const id=await view.evaluate(w=>w.getWebContentsId());
  const before=await app.evaluate(async({webContents},id)=>webContents.fromId(id).executeJavaScript(
    "document.body.dataset.documentId=crypto.randomUUID();document.querySelector('#username').value='unfinished draft';window.scrollTo(0,440);[document.body.dataset.documentId,scrollY]"),id);
  assert.ok(before[1]>0);
  const tab=await page.locator('.np-primary').getAttribute('data-tab-id');
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.send('shell-command','new-tab'));
  await page.locator('.np-primary .start-page').waitFor();
  await page.clock.fastForward(120000);
  assert.equal(await page.locator('.np-background webview').count(),1);
  await page.locator('.tab-spine').hover();await page.locator('[data-spine-id="'+tab+'"] .spine-select').click();
  assert.equal(await view.evaluate(w=>w.getWebContentsId()),id);
  const after=await app.evaluate(async({webContents},id)=>webContents.fromId(id).executeJavaScript(
    "[document.body.dataset.documentId,scrollY,document.querySelector('#username').value]"),id);
  assert.deepEqual(after,[...before,'unfinished draft']);
});
