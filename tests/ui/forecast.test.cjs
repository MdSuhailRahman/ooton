const {test} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {origin, address} = require('./fixtures.cjs');
const {weatherResponse} = require('../forecast-fixture.cjs');

test('forecast overlay fits desktop and phone, preserves layout, supports keyboard and retains settings and offline data', async t => {
  const server=await origin(); t.after(()=>server.close());
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE||undefined});
  t.after(()=>browser.close());
  const ctx=await browser.newContext({viewport:{width:1200,height:800},serviceWorkers:'block'}); t.after(()=>ctx.close());
  let weatherRequests=0;
  await ctx.route('https://get.geojs.io/**',r=>r.fulfill({json:{city:'Dhaka',country:'Bangladesh',latitude:'23.71',longitude:'90.41'}}));
  await ctx.route('https://api.open-meteo.com/**',r=>{weatherRequests++;return r.fulfill({json:weatherResponse()})});
  const p=await ctx.newPage();await p.goto(server.url);
  const pill=p.locator('.forecast-pill').first(),panel=p.locator('.forecast-overlay').first();
  await pill.getByText('24°C',{exact:true}).waitFor();
  await p.locator('.start-signature').first().waitFor();
  const focus=p.locator('.start-search').first();
  for(const width of [1200,768,767,390,320]){
    await p.setViewportSize({width,height:width===320?568:800});
    await p.mouse.move(0,0);
    const before=await focus.boundingBox(), button=await pill.boundingBox();
    assert.equal(button.height,34);
    await pill.hover();await panel.waitFor();
    for(const element of [pill,panel]) {
      const box=await element.boundingBox();
      assert.ok(box.x>=0 && box.x+box.width<=width+1);
    }
    assert.deepEqual(await focus.boundingBox(),before);
    assert.equal(await panel.locator('li').count(),5);
    if(width<768){
      const dock=await p.locator('.titlebar').boundingBox(), pop=await panel.boundingBox(),mark=await p.locator('.start-signature .lens-mark').first().boundingBox();
      assert.ok(pop.y+pop.height<dock.y);
      assert.ok(button.y+button.height<=mark.y || button.x>=mark.x+mark.width);
    }
    await p.mouse.move(0,0);await panel.waitFor({state:'hidden'});
  }
  await pill.focus();await pill.press('Enter');await panel.waitFor();await pill.press('Escape');
  await panel.waitFor({state:'hidden'});assert.ok(await pill.evaluate(e=>e===document.activeElement));
  await address(p,'deepsearch://settings');await p.getByRole('button',{name:'New Tab & Discover',exact:true}).click();
  await p.getByRole('button',{name:'Fahrenheit',exact:true}).click();
  const visible=p.getByRole('switch',{name:'Show time and weather'});
  await visible.click();await p.reload();await p.getByRole('button',{name:'New Tab & Discover',exact:true}).click();
  assert.equal(await visible.getAttribute('aria-checked'),'false');
  assert.equal(await p.getByRole('button',{name:'Fahrenheit'}).getAttribute('aria-pressed'),'true');
  await p.getByRole('button',{name:'New tab',exact:true}).click();assert.equal(await pill.count(),0);
  await address(p,'deepsearch://settings');await p.getByRole('button',{name:'New Tab & Discover',exact:true}).click();await visible.click();
  await ctx.setOffline(true);
  await p.getByRole('button',{name:'New tab',exact:true}).click();await pill.getByText('75°F',{exact:true}).waitFor();
  await pill.click();await panel.getByText(/^Saved /).waitFor();assert.equal(await panel.locator('li').count(),5);
  assert.equal(weatherRequests,1);
});
