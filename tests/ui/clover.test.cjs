const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {_electron} = require('playwright');
const {origin, address} = require('./fixtures.cjs');

test('clover actions and workspace anchor preserve live pages and reflect active downloads', {timeout:90000}, async t => {
  const site = await origin();
  t.after(()=>site.close());
  const profile = await fs.mkdtemp(path.join(os.tmpdir(),'deepsearch-uitest-'));
  t.after(()=>fs.rm(profile,{recursive:true,force:true}));
  const app = await _electron.launch({executablePath:require('electron'),args:[
    path.join(__dirname,'electron-fixture.cjs'),'--user-data-dir='+profile,'--disable-gpu'
  ]});
  t.after(()=>app.close());
  const page = await app.firstWindow();
  page.setDefaultTimeout(8000);
  const mark = page.getByRole('group',{name:'OOton ring shortcuts'}), rings = mark.getByRole('button');
  const anchor = page.getByRole('button',{name:'Go to New Tab',exact:true});
  const news = mark.getByRole('button',{name:'Toggle Discover news'});
  const spinelist = page.getByRole('navigation',{name:'Open tabs'});

  await mark.waitFor();
  assert.deepEqual(await rings.evaluateAll(items=>items.map(el=>el.getAttribute('aria-label'))),
    ['Focus search','Launch Qwen Visual Tutor','Toggle Discover news']);
  // Check points on the actual artwork, including the lower wordmark.
  const hitNames = await mark.evaluate(el=>{
    const b=el.getBoundingClientRect();
    return [[.25,.30],[.75,.30],[.50,.90]].map(([x,y])=>
      document.elementFromPoint(b.left+b.width*x,b.top+b.height*y)?.closest('button')?.getAttribute('aria-label'));
  });
  assert.deepEqual(hitNames,await rings.evaluateAll(items=>items.map(el=>el.getAttribute('aria-label'))));
  const search = page.getByRole('combobox',{name:'Search Google'});
  await rings.first().focus();await rings.first().press('Enter');
  assert.ok(await search.evaluate(el=>el===document.activeElement));
  await search.fill('lens');
  await page.waitForFunction(()=>document.querySelector('.clover-lens')?.dataset.typing==='true');
  await search.fill('');
  await page.waitForFunction(()=>document.querySelector('.clover-lens')?.dataset.typing==='false');

  const feed = page.getByRole('region',{name:'Discover news'});
  const initiallyOn = await news.getAttribute('aria-pressed')==='true';
  for(const visible of [!initiallyOn, initiallyOn]) {
    await news.focus();await news.press('Space');
    await feed.waitFor({state:visible?'visible':'hidden'});
    assert.equal(await news.getAttribute('aria-pressed'),String(visible));
  }
  // Supply a deterministic main-process event over the same channel as will-download.
  async function download(done) {
    await app.evaluate(({BrowserWindow},done)=>{
      BrowserWindow.getAllWindows()[0].webContents.send('downloads-changed',{
        revision:done?102:101,items:[{id:'clover-test',filename:'test.txt',received:done?8:4,
          total:8,speed:4,done,state:done?'completed':'progressing',canReveal:false,finishedAt:done?Date.now():0}]
      });
    },done);
    await page.waitForFunction(busy=>document.querySelector('.clover-lens')?.dataset.busy===String(busy),!done);
  }
  await download(false);
  const pulse=mark.locator('.clover-pulse').first();
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await pulse.evaluate(el=>getComputedStyle(el).animationName),'none');
  await download(true);

  const picker = page.getByRole('dialog',{name:'Workspaces'});
  await news.click({button:'right'});
  await picker.getByRole('button',{name:'Study',exact:true}).click();
  await page.getByRole('region',{name:'Study new tab'}).waitFor();
  await news.press('Shift+F10');
  await picker.getByRole('button',{name:'Work',exact:true}).click();
  await page.getByRole('region',{name:'Work new tab'}).waitFor();

  await page.getByRole('complementary',{name:'Workspaces and tools'}).getByRole('button',{name:'Passwords',exact:true}).click();
  await page.getByRole('region',{name:'Passwords'}).getByText('Vault locked').waitFor();
  await anchor.click();await mark.waitFor();
  await mark.getByRole('button',{name:'Launch Qwen Visual Tutor'}).click();
  await page.getByRole('dialog',{name:'Qwen Visual Tutor'}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog',{name:'Qwen Visual Tutor'}).waitFor({state:'hidden'});

  await address(page,site.url+'/fixture');
  const guest=page.locator('.np-primary webview');
  await page.waitForFunction(()=>{try{return document.querySelector('.np-primary webview')?.getTitle()==='Local sign-in'}catch{return false}});
  const guestId=await guest.evaluate(el=>el.getWebContentsId());
  await guest.evaluate(el=>el.executeJavaScript("document.querySelector('#username').value='unfinished draft'"));
  await anchor.click();await mark.waitFor();
  const numTabs=await spinelist.getByRole('button',{name:/^Switch to /}).count();
  await anchor.click();
  assert.equal(await spinelist.getByRole('button',{name:/^Switch to /}).count(),numTabs);
  const menu=page.getByRole('menu',{name:'Switch workspace'});
  await anchor.click({button:'right'});
  assert.equal(await menu.getByRole('menuitemradio',{name:'Work'}).getAttribute('aria-checked'),'true');
  await menu.getByRole('menuitemradio',{name:'Study'}).click();
  await page.getByRole('region',{name:'Study new tab'}).waitFor();
  await anchor.focus();await anchor.press('Shift+F10');
  await menu.getByRole('menuitemradio',{name:'Work'}).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('region',{name:'Work new tab'}).waitFor();
  await spinelist.getByRole('button',{name:'Switch to Local sign-in'}).click();
  await guest.waitFor();
  assert.equal(await guest.evaluate(el=>el.getWebContentsId()),guestId);
  assert.equal(await guest.evaluate(el=>el.executeJavaScript("document.querySelector('#username').value")),'unfinished draft');

  // Keep New Tab visible alongside the webpage so the lens can reflect a pending tutor request.
  await anchor.click();
  await page.getByRole('button',{name:'Open split view'}).click();
  await page.locator('.np-secondary webview').waitFor();
  await app.evaluate(({ipcMain})=>{
    ipcMain.removeHandler('qwen-visual-start');
    ipcMain.handle('qwen-visual-start',(_event,id,_token,url)=>new Promise(resolve=>{
      global.cloverTutorRequest={id,url};
      global.finishCloverTutor=()=>resolve({source:'offline',count:0});
    }));
  });
  await mark.getByRole('button',{name:'Launch Qwen Visual Tutor'}).click();
  await page.getByRole('dialog',{name:'Qwen Visual Tutor'}).getByRole('button',{name:/Local sign-in/}).click();
  await page.waitForFunction(()=>document.querySelector('.clover-lens')?.dataset.busy==='true');
  assert.deepEqual(await app.evaluate(()=>global.cloverTutorRequest),{id:guestId,url:site.url+'/fixture'});
  await app.evaluate(()=>global.finishCloverTutor());
  await page.waitForFunction(()=>document.querySelector('.clover-lens')?.dataset.busy==='false');
});
