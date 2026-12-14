const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {chromium, _electron} = require('playwright');
const {origin, address} = require('./fixtures.cjs');

async function geometry(page) {
  return page.evaluate(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
    const frame = rect('.browser-shell'), stage = rect('.web-stage');
    const nav = rect('.navigation'), field = rect('.address-form'), actions = rect('.title-actions');
    const dock = rect('.work-rail');
    // The old full-width toolbar and full-height sidebar covered these two points.
    const gap = {x:(nav.right + field.left) / 2, y:nav.top + nav.height / 2};
    const side = {x:dock.left + dock.width / 2, y:(nav.bottom + dock.top) / 2};
    const hits = [gap, side].map(({x,y}) => !!document.elementFromPoint(x,y)?.closest('.np-primary'));
    return {frame,stage,nav,field,actions,dock,gap,side,hits};
  });
}

function assertFullBleed({frame,stage}) {
  for (const edge of ['left','top','right','bottom']) {
    assert.ok(Math.abs(frame[edge] - stage[edge]) <= 1, 'page reaches '+edge);
  }
}

test('desktop islands float over New Tab at wide and compact widths and follow appearance', async t => {
  const site = await origin();
  t.after(() => site.close());
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_EXECUTABLE || undefined});
  t.after(() => browser.close());
  const context = await browser.newContext({viewport:{width:1280,height:800}, serviceWorkers:'block'});
  t.after(() => context.close());
  await context.route('**/*', route => new URL(route.request().url()).origin === site.url ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(site.url);
  await page.getByRole('group',{name:'OOton ring shortcuts'}).waitFor();
  assert.equal(await page.locator('.work-rail').getByRole('button',{name:'Go to New Tab',exact:true}).count(),1);

  for (const width of [1366,1024,768]) {
    await page.setViewportSize({width,height:800});
    const boxes = await geometry(page);
    const {frame,nav,field,actions,dock,hits} = boxes;
    assertFullBleed(boxes);
    assert.equal(Math.round(dock.width),44);
    assert.ok(Math.abs((dock.top + dock.bottom - frame.top - frame.bottom) / 2) <= 1,'dock centered');
    for (const capsule of [nav,field,actions]) assert.equal(Math.round(capsule.height),36);
    assert.ok(nav.right < field.left && field.right < actions.left && actions.right <= frame.right,'separate capsules');
    assert.ok(Math.abs((field.left + field.right - frame.left - frame.right) / 2) <= 1,'centered address');
    assert.deepEqual(hits,[true,true],'New Tab receives pointer input between both sets of islands');
    const mark = page.getByRole('group',{name:'OOton ring shortcuts'});
    assert.equal(await mark.getByRole('button').count(),3);
    assert.equal(Math.round((await page.locator('.start-search').boundingBox()).height),52);
  }

  const rail = page.locator('.work-rail');
  const search = page.locator('.start-search');
  const home = rail.getByRole('button',{name:'Go to New Tab',exact:true});
  const before = {dock:await rail.boundingBox(), search:await search.boundingBox()};
  await home.hover();
  await page.waitForFunction(() => {
    const tip = document.querySelector('.clover-anchor .rail-tip');
    return tip && Number(getComputedStyle(tip).opacity) > .95;
  });
  const tip = await home.locator('.rail-tip').boundingBox();
  assert.ok(tip.x >= before.dock.x + before.dock.width,'tooltip floats outside the island');
  assert.deepEqual({dock:await rail.boundingBox(), search:await search.boundingBox()},before);
  const fills = [];
  for(const theme of ['Light','Dark']) {
    await rail.getByRole('button',{name:'Settings',exact:true}).click();
    await page.getByRole('region',{name:'Settings',exact:true}).getByRole('button',{name:theme,exact:true}).click();
    await rail.getByRole('button',{name:'Go to New Tab',exact:true}).click();
    const colors = await page.evaluate(() =>
      ['.titlebar .navigation','.titlebar .address-form','.titlebar .title-actions','.work-rail'].map(s =>
        getComputedStyle(document.querySelector(s)).backgroundColor));
    assert.ok(colors.every(color => color === colors[0] && color !== 'rgba(0, 0, 0, 0)'));
    fills.push(colors[0]);
  }
  assert.notEqual(fills[0],fills[1],'glass follows appearance');
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'New tab',exact:true}).waitFor();
  assert.equal(await rail.isVisible(),false,'phone keeps its bottom dock');
});

test('live guest receives clicks through desktop gaps and stays mounted across split resizing', {timeout:55000}, async t => {
  const site = await origin();
  t.after(() => site.close());
  const profile = await fs.mkdtemp(path.join(os.tmpdir(),'deepsearch-uitest-'));
  t.after(() => fs.rm(profile,{recursive:true,force:true}));
  const app = await _electron.launch({executablePath:require('electron'), args:[
    path.join(__dirname,'electron-fixture.cjs'),'--user-data-dir='+profile,'--disable-gpu'
  ]});
  t.after(() => app.close());
  const page = await app.firstWindow();
  await address(page,site.url+'/fixture');
  const guest = page.locator('.np-primary webview');
  await page.waitForFunction(() => {
    try { return document.querySelector('.np-primary webview')?.getTitle() === 'Local sign-in'; } catch { return false; }
  });
  const originalId = await guest.evaluate(el => el.getWebContentsId());
  const boxes = await geometry(page);
  assertFullBleed(boxes);
  await guest.evaluate(el => el.executeJavaScript(`window.testClicks = [];
    document.addEventListener('pointerdown', event => window.testClicks.push([event.clientX,event.clientY]));`));
  const bounds = await guest.boundingBox();
  for (const point of [boxes.gap,boxes.side]) await page.mouse.click(point.x,point.y);
  await page.waitForFunction(async () =>
    (await document.querySelector('.np-primary webview').executeJavaScript('window.testClicks.length')) >= 2);
  const clicks = await guest.evaluate(el => el.executeJavaScript('window.testClicks'));
  [boxes.gap,boxes.side].forEach(({x,y},i) => {
    assert.ok(Math.abs(clicks[i][0] - (x - bounds.x)) <= 1 && Math.abs(clicks[i][1] - (y - bounds.y)) <= 1,
      'guest coordinates match the visible webpage');
  });
  const split = page.getByRole('button',{name:'Open split view'});
  await split.click();
  const divider = page.getByRole('separator',{name:'Resize split view'});
  await divider.waitFor();
  assert.equal(await divider.getAttribute('aria-valuenow'),'50');
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(960,620));
  await page.waitForFunction(() => Math.abs(innerWidth - 960) <= 1);
  const left = await guest.boundingBox();
  const right = await page.locator('.np-secondary webview').boundingBox();
  assert.ok(Math.abs(left.width - right.width) <= 1 && Math.abs(left.y - right.y) <= 1);
  await page.getByRole('button',{name:'Close split view'}).click();
  assert.equal(await guest.evaluate(el => el.getWebContentsId()),originalId,'guest lifecycle survived chrome and split changes');
  assertFullBleed(await geometry(page));
});
