const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {origin,address,authenticator,ceremony,verifyCeremony}=require('./fixtures.cjs');
let browser,site;
before(async()=>{site=await origin();try{browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE||undefined,args:['--disable-dev-shm-usage']})}catch(e){site.close();throw e}});
after(async()=>{await browser?.close();site?.close()});
test('Appearance replays the chosen opening animation and offers a still preview with Reduce Motion', async t=>{
  const context=await browser.newContext({reducedMotion:'no-preference'});
  t.after(()=>context.close());
  const page=await context.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(site.url);
  await address(page,'ooton://settings');
  const settings=page.getByRole('region',{name:'Settings',exact:true});
  await settings.getByRole('button',{name:'Obsidian Studio',exact:true}).click();
  await settings.getByRole('button',{name:'Dynamic',exact:true}).click();
  const replay=settings.getByRole('button',{name:'Replay opening animation'});
  const reveal=page.locator('.launch-reveal[data-backdrop="Obsidian Studio"]');
  await Promise.all([page.waitForFunction(()=>{
    const layer=document.querySelector('.launch-reveal[data-ready][data-backdrop="Obsidian Studio"]');
    return layer && layer.getAnimations({subtree:true}).length>0;
  }),replay.click()]);
  await reveal.waitFor({state:'detached'});
  await page.emulateMedia({reducedMotion:'reduce'});
  await settings.getByText('Reduce Motion is on. The preview shows a still logo.').waitFor();
  await replay.press('Enter');
  await reveal.locator('.launch-signature').waitFor();
  assert.equal(await reveal.evaluate(el=>el.getAnimations({subtree:true}).length),0);
  await reveal.waitFor({state:'detached'});
  assert.ok(await replay.evaluate(el=>document.activeElement===el));
});
test('internal pages fill the viewport, switch at 768px, preserve preferences, and mobile tabs use two columns',async t=>{
  const ctx=await browser.newContext({viewport:{width:1280,height:800}});t.after(()=>ctx.close());const p=await ctx.newPage();
  await p.goto(site.url);await address(p,'deepsearch://history');const page=p.getByRole('region',{name:'History',exact:true});
  await page.waitFor();const nav=page.getByRole('navigation');assert.equal(Math.round((await nav.boundingBox()).width),220);
  assert.equal(Math.round((await page.locator('.ip-head').boundingBox()).height),52);
  for(const width of [768,767,390]){
    await p.setViewportSize({width,height:844});assert.equal(await p.locator('.phone-controls').isVisible(),width<768);
    assert.ok(await page.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(width===768)assert.equal(Math.round((await nav.boundingBox()).width),220);
  }
  await p.getByRole('button',{name:'New tab',exact:true}).click();await p.getByRole('button',{name:/Tab overview,/}).click();
  assert.equal(await p.locator('.phone-cards').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
  await p.getByRole('button',{name:'Settings',exact:true}).click();
  const settings=p.getByRole('region',{name:'Settings',exact:true});
  await settings.getByRole('button',{name:'Dark',exact:true}).click();assert.equal(await p.locator('.browser-shell').getAttribute('data-theme'),'obsidian');
  await settings.getByRole('button',{name:'New Tab & Discover',exact:true}).click();
  const toggle=settings.getByRole('switch',{name:'Show news'});await toggle.click();
  await p.reload();await settings.getByRole('button',{name:'New Tab & Discover',exact:true}).click();assert.equal(await toggle.getAttribute('aria-checked'),'false');
  await toggle.click();await p.getByRole('button',{name:'New tab',exact:true}).click();await p.locator('.news-grid:visible').first().waitFor();
  assert.equal(await p.locator('.news-grid:visible').first().evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
  for(const route of ['Downloads','Passwords','History']){
    await p.getByRole('button',{name:/Tab overview,/}).click();await p.locator('dialog').getByRole('button',{name:route,exact:true}).click();
    const section=p.getByRole('region',{name:route,exact:true});await section.waitFor();assert.ok(await section.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  await p.evaluate(()=>navigator.serviceWorker.ready);await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await ctx.setOffline(true);await p.reload();await p.getByRole('region',{name:'History',exact:true}).waitFor();
});
test('encrypted phone vault locks, protects disclosures, persists, and uses a real WebAuthn PRF when available',async t=>{
  const ctx=await browser.newContext({viewport:{width:390,height:844},permissions:['clipboard-read','clipboard-write']});t.after(()=>ctx.close());const p=await ctx.newPage();
  const cdp=await ctx.newCDPSession(p);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',authenticator);
  await p.goto(site.url);await address(p,'deepsearch://passwords');const section=p.getByRole('region',{name:'Passwords',exact:true});
  async function phrase(button,value='local test passphrase 3849'){const d=p.locator('.vault-prompt');await d.locator('input').fill(value);await d.getByRole('button',{name:button,exact:true}).click()}
  await section.getByRole('button',{name:'Create Vault',exact:true}).click();await phrase('Create vault');
  await section.getByRole('button',{name:'Add Password'}).click();await section.getByLabel('Website',{exact:true}).fill('example.test');
  await section.getByLabel('Username',{exact:true}).fill('test user');await section.getByLabel('Password',{exact:true}).fill('fixture-secret-71');
  await section.getByRole('button',{name:'Save',exact:true}).click();await phrase('Verify');
  const show=section.getByRole('button',{name:'Reveal password'});await show.waitFor();await show.click();await p.locator('.vault-prompt').getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(await section.getByText('fixture-secret-71',{exact:true}).count(),0);
  await show.click();await phrase('Verify');await section.getByText('fixture-secret-71',{exact:true}).waitFor();
  await section.getByRole('button',{name:'Copy password'}).click();await phrase('Verify');await section.getByText('Password copied.').waitFor();
  assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),'fixture-secret-71');
  const encrypted=await p.evaluate(()=>localStorage.getItem('deepsearch.web-vault.v1'));assert.ok(!encrypted.includes('test user')&&!encrypted.includes('fixture-secret-71'));
  await section.getByRole('button',{name:'Lock Vault',exact:true}).click();await section.getByText('Vault locked',{exact:true}).waitFor();
  await section.getByRole('button',{name:'Unlock Vault',exact:true}).click();await phrase('Verify','wrong input');await section.getByText('Incorrect vault passphrase.').waitFor();
  await section.getByRole('button',{name:'Unlock Vault',exact:true}).click();await phrase('Verify');await section.getByRole('button',{name:'Set up device passkey'}).click();
  await phrase('Verify');await section.getByText('Device passkey enabled.').waitFor({timeout:20000});
  await p.reload();await section.getByRole('button',{name:'Unlock Vault',exact:true}).click();await section.getByRole('button',{name:'Add Password'}).waitFor();
  await section.getByRole('button',{name:'Passkeys',exact:true}).click();await section.getByRole('button',{name:/Deepsearch vault/}).click();await section.getByText('Relying party',{exact:true}).waitFor();
  await section.getByRole('button',{name:'Lock Vault',exact:true}).click();await section.getByText('Vault locked',{exact:true}).waitFor();
});
test('local website registers a platform passkey and returns a verifiable user-verified assertion',async t=>{
  const ctx=await browser.newContext();t.after(()=>ctx.close());const p=await ctx.newPage();await p.goto(site.url+'/fixture');
  const cdp=await ctx.newCDPSession(p);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',authenticator);
  verifyCeremony(assert,await p.evaluate(ceremony),site.url);
});

test('History migrates existing visits, ranks repeat visits, and clears only the chosen period',async t=>{
  const ctx=await browser.newContext({viewport:{width:1120,height:740}});t.after(()=>ctx.close());const p=await ctx.newPage();await p.goto(site.url);
  await p.evaluate(()=>{
    const now=new Date(), yesterday=new Date(now);yesterday.setHours(0,1,0,0);yesterday.setDate(yesterday.getDate()-1);
    const old=yesterday.getTime()-12*86400000;
    localStorage.setItem('untitled.visits.v1',JSON.stringify([{url:'https://example.test/a',title:'Repeated',time:now.getTime(),times:[now.getTime(),yesterday.getTime(),old]},{url:'https://example.test/b',title:'Legacy',time:old}]));
  });await p.reload();await address(p,'deepsearch://history');const h=p.getByRole('region',{name:'History'});
  await h.getByRole('button',{name:'Most Visited',exact:true}).click();await h.getByText('3 visits',{exact:true}).waitFor();
  await h.getByRole('button',{name:'Yesterday',exact:true}).click();assert.equal(await h.locator('.ip-history-row').count(),1);
  await h.getByRole('button',{name:'Clear History…',exact:true}).click();await h.getByRole('button',{name:'Clear History',exact:true}).click();
  await h.getByText('No visits in this period').waitFor();await h.getByRole('button',{name:'All History',exact:true}).click();assert.equal(await h.locator('.ip-history-row').count(),3);
  await h.getByRole('searchbox').fill('Legacy');await h.getByRole('button',{name:'Remove Legacy',exact:true}).click();
  await h.getByText('No matching visits').waitFor();await p.reload();await h.getByRole('button',{name:'Most Visited',exact:true}).click();await h.getByText('2 visits',{exact:true}).waitFor();
});
