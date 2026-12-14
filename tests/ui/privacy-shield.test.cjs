const {test} = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {chromium} = require('playwright');
const {origin} = require('./fixtures.cjs');
const {productivityHost} = require('./productivity-host.cjs');
const {createSiteShield} = require('../../electron/privacy-shield.cjs');
const {installSiteMedia} = require('../../electron/site-media.cjs');

test('Privacy Shield anchors to the address field, updates counts and permissions, and restores focus', {timeout:45000}, async t=>{
  const site=await origin();t.after(()=>site.close());
  const browser=await chromium.launch({args:process.env.DEEPSEARCH_TEST_SINGLE_PROCESS==='1'?['--single-process','--in-process-gpu','--disable-gpu']:[]});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1150,height:740}});
  page.setDefaultTimeout(7000);
  const host=await productivityHost(page,site);t.after(()=>host.dispose());
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==site.url)return route.abort();
    if(url.pathname==='/lesson')return route.fulfill({contentType:'text/html',body:'<title>Privacy fixture</title><p>Local document.</p>'});
    return route.continue();
  });
  await page.goto(site.url);
  await page.waitForFunction(()=>document.querySelector('.np-primary webview iframe')?.contentDocument?.title==='Privacy fixture');
  const guestId=await page.locator('.np-primary webview').evaluate(view=>view.getWebContentsId());
  const url=site.url+'/lesson';
  // Fixture replaces Electron transport and the OS device prompt. Counters, site blocks,
  // the loaded shell, the anchored popover, and the embedded page run their production code.
  const guest=Object.assign(new EventEmitter(),{mainFrame:{origin:site.url},getURL:()=>url,isDestroyed:()=>false});
  const shield=createSiteShield();
  shield.watch(guest);guest.emit('did-navigate',{},url,200);
  const nativeSession={setPermissionCheckHandler(){},setPermissionRequestHandler(){},setDisplayMediaRequestHandler(){}};
  const devices=installSiteMedia(nativeSession,{siteShield:shield,normal:true,owner:()=>({})});
  await page.exposeFunction('readShieldFixture',(id,expected)=>{
    const document=id===guestId && shield.current(guest,expected);
    return document?{origin:document.origin,blocked:document.count,editable:devices.canRequest(expected),
      camera:devices.status(guest,expected,'video'),microphone:devices.status(guest,expected,'audio'),location:'blocked'}:null;
  });
  await page.exposeFunction('blockShieldFixture',(id,expected,type,value)=>
    id===guestId && shield.setBlocked(guest,expected,type,value));
  await page.evaluate(()=>{window.nativeBrowser.siteShield={read:window.readShieldFixture,block:window.blockShieldFixture};});

  const anchor=page.getByRole('button',{name:'Privacy Shield',exact:true});
  const panel=page.getByRole('dialog',{name:'Privacy Shield'});
  await anchor.focus();await anchor.press('Enter');
  await panel.getByText('Unencrypted HTTP connection').waitFor();
  assert.equal(await anchor.getAttribute('aria-expanded'),'true');
  const [buttonBounds,panelBounds]=await Promise.all([anchor.boundingBox(),panel.boundingBox()]);
  assert.ok(Math.abs(panelBounds.x-buttonBounds.x)<2 && panelBounds.y>=buttonBounds.y+buttonBounds.height);
  const count=panel.locator('.shield-summary');
  assert.match(await count.textContent(),/No blocks or cookie rejections recorded/);
  shield.record(guest);shield.record(guest);
  await count.filter({hasText:/blocked 2 ad or tracker requests/}).waitFor();
  const camera=panel.getByLabel('Camera permission');
  await camera.selectOption('blocked');
  await page.waitForFunction(()=>document.querySelector('select[aria-label="Camera permission"]')?.value==='blocked');
  assert.equal(shield.denies(site.url,'video'),true);
  assert.equal(await panel.getByLabel('Microphone permission').inputValue(),'ask');
  assert.match(await panel.locator('.shield-row').filter({hasText:'Location'}).innerText(),/Blocked/);
  await camera.selectOption('ask');await page.waitForFunction(()=>document.querySelector('select[aria-label="Camera permission"]')?.value==='ask');
  assert.equal(shield.denies(site.url,'video'),false);

  await panel.getByRole('button',{name:'Close Privacy Shield'}).focus();
  await page.keyboard.press('Shift+Tab');
  assert.ok(await panel.getByLabel('Microphone permission').evaluate(el=>document.activeElement===el));
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'detached'});
  assert.ok(await anchor.evaluate(el=>document.activeElement===el));
  guest.emit('did-fail-load',{},-106,'Offline',url,true);
  await anchor.click();await panel.getByText('Connection details unavailable').waitFor();
  assert.equal(await panel.getByLabel('Microphone permission').count(),0);
  await page.keyboard.press('Escape');await panel.waitFor({state:'detached'});
  await page.evaluate(()=>window.shellCommand('new-tab'));
  await page.getByRole('combobox',{name:'Search Google'}).waitFor();
  await anchor.click();
  await panel.getByText('Built-in OOton page').waitFor();
  assert.equal(await panel.getByLabel('Camera permission').count(),0);
  assert.equal(await panel.locator('.shield-summary').count(),0);
});
