const {test} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {origin} = require('./fixtures.cjs');

test('the same glass capsule holds collapsed beads, expands and supports keyboard tab actions', async t => {
  const site = await origin();
  t.after(() => site.close());
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_EXECUTABLE || undefined});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1280,height:800}, serviceWorkers:'block'});
  await page.route('**/*', route => new URL(route.request().url()).origin === site.url ? route.continue() : route.abort());
  await page.addInitScript(()=>localStorage.setItem('ooton.tabLayout.Default','vertical'));
  await page.goto(site.url);
  const dock = page.getByRole('navigation',{name:'Open tabs'});
  const add = dock.getByRole('button',{name:'New tab',exact:true});
  const waitWidth = target => page.waitForFunction(width => document.querySelector('.tab-spine')?.getBoundingClientRect().width === width, target);
  await waitWidth(36);
  const capsule = await dock.elementHandle();
  const rows = dock.locator('.spine-row');
  const count = await rows.count();
  const bounds = await dock.boundingBox();
  const frame = await page.locator('.browser-shell').boundingBox();
  assert.equal(Math.round(frame.x+frame.width-bounds.x-bounds.width),12);
  assert.equal(Math.round(bounds.y+bounds.height/2),Math.round(frame.y+frame.height/2));
  assert.equal(await add.isVisible(),true);
  assert.equal(await dock.evaluate(el=>getComputedStyle(el).backdropFilter),await page.locator('.work-rail').evaluate(el=>getComputedStyle(el).backdropFilter));
  await page.mouse.move(bounds.x+bounds.width/2,bounds.y+2);
  await waitWidth(210);
  assert.equal(await capsule.evaluate(el=>el===document.querySelector('.tab-spine')),true);
  assert.equal(await dock.evaluate(el=>getComputedStyle(el).borderTopRightRadius),'22px');
  assert.equal(await rows.first().locator('.spine-logo').isVisible(),true);
  assert.equal(await rows.first().locator('.spine-name').isVisible(),true);
  await add.click();
  await page.waitForFunction(n=>document.querySelectorAll('.spine-row').length===n+1,count);
  const first = rows.first().locator('.spine-select');
  await first.click();
  assert.equal(await first.getAttribute('aria-current'),'page');
  await rows.last().locator('.spine-close').click();
  await page.waitForFunction(n=>document.querySelectorAll('.spine-row').length===n,count);
  await page.mouse.move(600,350);
  await waitWidth(36);
  await page.keyboard.press('Tab');
  await first.focus();
  await waitWidth(210);
  await first.press('End');
  assert.equal(await add.evaluate(el=>el===document.activeElement),true);
  await add.press('Escape');
  await waitWidth(36);
});

test('horizontal slivers expand individually and reveal controls without switching tabs', async t => {
  const site = await origin();
  t.after(() => site.close());
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_EXECUTABLE || undefined});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1152,height:800},serviceWorkers:'block'});
  await page.route('**/*', route => new URL(route.request().url()).origin === site.url ? route.continue() : route.abort());
  await page.addInitScript(()=>{
    const tabs = Array.from({length:7},(_,i)=>({
      id:'demo-'+i,workspace:'Work',url:i===0?'https://github.com/':'',title:i===0?'GitHub':'New Tab',
      group:i===0?{id:'study',name:'Study',color:'Rose',collapsed:false}:undefined,
    }));
    localStorage.setItem('untitled.session.v1',JSON.stringify({workspace:'Work',tabs,selected:{Work:tabs.at(-1).id},splits:{}}));
  });
  await page.goto(site.url);
  const dock = page.getByRole('navigation',{name:'Open tabs'});
  const rows = dock.locator('.spine-row');
  const current = dock.locator('.current .spine-select');
  const close = dock.getByRole('button',{name:'Close GitHub'});
  await rows.first().waitFor();
  const sliver = rows.first().locator('.spine-color');
  const size = await sliver.boundingBox();
  assert.deepEqual([size.width,size.height],[28,6]);
  assert.equal(await close.isVisible(),false);
  await dock.getByRole('button',{name:'Switch to GitHub'}).hover();
  await close.waitFor();
  assert.equal(await current.getAttribute('aria-label'),'Switch to New Tab');
  assert.equal(await dock.locator('.spine-name:visible').count(),2);
  assert.equal(await rows.first().locator('.spine-logo').isVisible(),true);
  await page.mouse.move(500,350);
  await close.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('.spine-row .spine-color').getBoundingClientRect().width===28);
  await page.emulateMedia({reducedMotion:'reduce'});
  await rows.first().hover();
  await close.click();
  await page.waitForFunction(()=>document.querySelectorAll('.spine-row').length===6);
  assert.equal(await current.getAttribute('aria-label'),'Switch to New Tab');
});
