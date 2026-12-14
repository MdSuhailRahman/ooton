const {test}=require('node:test'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {origin}=require('./fixtures.cjs');
const {productivityHost}=require('./productivity-host.cjs');
const path=require('node:path');
const article=`<!doctype html><meta charset="utf-8"><title>Fraction lab</title><nav>Unrelated navigation</nav><main><article><h1>Equal parts</h1><p class="byline">A. Teacher</p><p>One half covers the same length as two quarters. Compare the two bars in this experiment.</p><h2>Compare the strips</h2><figure><img src="/picture.svg" alt="Two fraction strips" width="220"><figcaption>Two pieces cover one half.</figcaption></figure><a href="/chapter" id="chapter">Next chapter</a><video muted width="190" height="100" playsinline></video><button id="play">Play sample</button></article></main><footer>Unrelated footer</footer>`;
const chapter='<!doctype html><title>Study chapter</title><article><h1>Study chapter</h1><p>Equivalent fractions describe equal portions of one whole.</p><a href="/end">Read further</a></article>';

test('productivity pack uses the actual palette, physical shortcuts and Option-click, reader images, tab mute and live PiP frames', {timeout:90000},async t=>{
 const site=await origin();t.after(()=>site.close());const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE||undefined,args:process.env.DEEPSEARCH_TEST_SINGLE_PROCESS==='1'?['--single-process','--in-process-gpu','--disable-gpu']:[]});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1100,height:740}});page.setDefaultTimeout(8000);
 const host=await productivityHost(page,site);t.after(()=>host.dispose());
 let fetched=0;
 await page.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(u.hostname==='open.er-api.com'){fetched++;const now=Math.floor(Date.now()/1000);return route.fulfill({json:{result:'success',base_code:'USD',rates:{USD:1,EUR:.8,BDT:120},time_last_update_unix:now-100,time_next_update_unix:now+80000}});}
  if(u.origin!==site.url)return route.abort();
  if(u.pathname==='/lesson'||u.pathname==='/chapter'||u.pathname==='/end')return route.fulfill({contentType:'text/html',body:u.pathname==='/lesson'?article:u.pathname==='/chapter'?chapter:'<title>Further reading</title><p>Last page</p>'});
  if(u.pathname==='/picture.svg')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="220" height="70"><rect width="110" height="25" fill="green"/></svg>'});
  return route.continue();
 });
 // Capture actual browser keystrokes and relay them to the production Electron shortcut handler.
 await page.addInitScript(()=>{window.addEventListener('keydown',e=>{if((e.metaKey&&['k','r'].includes(e.key.toLowerCase()))||e.key==='Escape'){e.preventDefault();(window.top.keyToMain)({type:'keyDown',key:e.key,meta:e.metaKey,shift:e.shiftKey,alt:e.altKey,control:e.ctrlKey});}},true);});
 await page.goto(site.url);await page.waitForFunction(()=>!!window.shellCommand);const shell=page.locator('.np-primary webview');await shell.locator('iframe').waitFor();
 const guestFrame=()=>page.frames().find(f=>f.url()===site.url+'/lesson');await page.waitForFunction(()=>document.querySelector('.np-primary webview iframe')?.contentDocument?.title==='Fraction lab');const guest=guestFrame();
 const readerButton=page.getByRole('button',{name:'Reader Mode',exact:true});
 await readerButton.waitFor({state:'attached'});
 const chromeControls=await page.locator('.titlebar button,.work-rail button').count();assert.ok(chromeControls>10);
 await page.keyboard.press('Meta+k');const palette=page.getByRole('dialog',{name:'Command Palette'}),input=palette.getByRole('textbox',{name:'Search commands'});await input.fill('@tabs std chp');await palette.getByRole('option',{name:/Study chapter/}).waitFor();
 await input.fill('@history lib cat');await palette.getByRole('option',{name:/Library catalogue/}).waitFor();await input.fill('(12 + 8) × 3');await palette.getByText('60',{exact:true}).waitFor();
 if(process.env.DEEPSEARCH_TEST_SCREENSHOTS)await page.screenshot({path:path.join(process.env.DEEPSEARCH_TEST_SCREENSHOTS,'palette.png')});
 await input.fill('EUR to BDT');await palette.getByText(/BDT\s*150/).waitFor();assert.equal(fetched,1);await page.keyboard.press('Escape');await palette.waitFor({state:'detached'});
 await page.keyboard.press('Meta+Shift+r');const reader=page.getByRole('dialog',{name:'Reader Mode'});await reader.getByRole('heading',{name:'Equal parts'}).waitFor();assert.equal(await reader.getByText('Unrelated navigation').count(),0);assert.equal(await reader.getByText('Unrelated footer').count(),0);
 assert.equal(await reader.getByRole('img',{name:'Two fraction strips'}).getAttribute('src'),site.url+'/picture.svg');for(const paper of ['Dark','Light','Sepia']){await reader.getByLabel('Reader paper').selectOption(paper);assert.equal(await reader.locator('article').getAttribute('data-paper'),paper);}await reader.getByLabel('Increase font size').click();assert.equal(await reader.locator('article').evaluate(el=>getComputedStyle(el).fontSize),'22px');
 if(process.env.DEEPSEARCH_TEST_SCREENSHOTS)await page.screenshot({path:path.join(process.env.DEEPSEARCH_TEST_SCREENSHOTS,'reader.png')});
 await page.keyboard.press('Escape');await reader.waitFor({state:'detached'});
 await guest.locator('#chapter').click({modifiers:['Alt']});const peek=page.getByRole('dialog',{name:'Link preview'});await peek.waitFor();await page.keyboard.press('Escape');await peek.waitFor({state:'detached'});await guest.locator('#chapter').click({modifiers:['Alt']});await peek.waitFor();assert.equal(guest.url(),site.url+'/lesson');assert.equal(await page.locator('.spine-row').count(),1);
 await peek.locator('iframe').contentFrame().getByRole('link',{name:'Read further'}).click();await page.waitForFunction(()=>document.querySelector('.glance-page iframe')?.contentDocument?.title==='Further reading');await peek.getByRole('button',{name:'Open in tab'}).click();await peek.waitFor({state:'detached'});
 await page.waitForFunction(()=>document.querySelector('.np-primary webview iframe')?.contentDocument?.title==='Further reading');assert.equal(await page.locator('.spine-row').count(),2);
 await page.getByRole('button',{name:'Switch to Fraction lab'}).click();
 await guest.evaluate(()=>{const c=document.createElement('canvas');c.width=180;c.height=100;const ctx=c.getContext('2d');let n=0;const draw=()=>{ctx.fillStyle=n++%2?'#ef6144':'#167b76';ctx.fillRect(0,0,180,100)};draw();setInterval(draw,110);const v=document.querySelector('video');v.srcObject=c.captureStream(9);Object.defineProperty(document,'pictureInPictureEnabled',{get:()=>false});document.querySelector('#play').onclick=()=>v.play()});await guest.locator('#play').click();
 await page.getByRole('navigation',{name:'Open tabs'}).hover();
 const mute=page.getByRole('button',{name:'Mute tab',exact:true});await mute.waitFor();await mute.click();await page.getByRole('button',{name:'Unmute tab',exact:true}).waitFor();assert.equal(await shell.getAttribute('data-muted'),'true');
 await page.locator('[data-spine-id="lab"]').click({button:'right'});await mute.waitFor();assert.equal(await shell.getAttribute('data-muted'),'false');
 await page.getByRole('button',{name:'Switch to Further reading'}).click();await until(()=>host.metrics.frames>=2);assert.equal(host.metrics.windows[0].alwaysOnTop,true);assert.match(host.metrics.last,/^data:image\/jpeg;base64,/);assert.ok(host.metrics.last.length>300);
 await page.getByRole('button',{name:'Switch to Fraction lab'}).click();await until(()=>host.metrics.closed>0);await guest.evaluate(()=>document.querySelector('video').pause());await mute.waitFor({state:'detached'});
 await page.keyboard.press('Meta+k');await input.fill('@tabs std chp');await input.press('Enter');await palette.waitFor({state:'detached'});await page.waitForFunction(()=>document.querySelector('.np-primary')?.getAttribute('data-tab-id')==='study');
 await readerButton.waitFor({state:'attached'});
 assert.equal(await page.locator('.titlebar button,.work-rail button').count(),chromeControls);
 async function until(condition){for(let i=0;i<65;i++){if(condition())return;await new Promise(r=>setTimeout(r,85))}assert.ok(condition(),'Expected media lifecycle transition');}
});
