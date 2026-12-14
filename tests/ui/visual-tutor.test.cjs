const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {EventEmitter,once}=require('node:events');
const {chromium}=require('playwright');
const {lessonGuest}=require('./visual-guest-fixture.cjs');
const {installVisualTutor}=require('../../electron/visual-tutor.cjs');
const {installVisualPage}=require('../../electron/visual-page.cjs');

test('offline tutor reads a real viewport, draws in the guest, tracks scrolling and split widths, and clears', {timeout:40000}, async t=>{
  const browser=await chromium.launch({args:process.env.DEEPSEARCH_TEST_SINGLE_PROCESS==='1'?['--single-process','--in-process-gpu','--disable-gpu']:[]});
  t.after(()=>browser.close());
  const {page,guest,ui,click,evaluate}=await lessonGuest(browser);
  const handlers=new Map(), sender=Object.assign(new EventEmitter(),{id:3,isDestroyed:()=>false,send:(...args)=>sender.emit(...args)});
  const token='visual-fixture-a',event={sender};
  installVisualTutor({bind:(name,fn)=>handlers.set(name,fn),kit:async()=>null,findOllama:async()=>null,ownedGuest:()=>guest,isTutorGuest:()=>true,
    readScreenshot:async bytes=>{assert.equal(bytes.subarray(1,4).toString(),'PNG');return {observation:'Fraction strips, pale paper and green shading.'};}});
  const status=await handlers.get('visual-status')();assert.equal(status.source,'offline');
  const result=await handlers.get('visual-start')(event,guest.id,token,guest.getURL(),'Why are the fractions equal?');
  assert.equal(result.source,'offline');assert.equal(result.count,4);assert.equal(guest.captures,1);
  const count=()=>ui('return root.querySelector(".count").textContent');
  assert.equal(await count(),'Step 1/4');
  assert.equal(await ui('return getComputedStyle(root.querySelector(".pen")).animationName'),'ink');
  assert.equal(await ui('return getComputedStyle(root.querySelector("svg")).pointerEvents'),'none');
  await page.locator('#check').click();assert.equal(await page.locator('#check').textContent(),'Checked');
  await click('Next step');assert.equal(await count(),'Step 2/4');
  const current=guest.steps[1];
  const pathBefore=await ui('return root.querySelector(".pen").getAttribute("d")');
  await page.evaluate(()=>window.scrollBy(0,35));await page.waitForTimeout(100);
  assert.notEqual(await ui('return root.querySelector(".pen").getAttribute("d")'),pathBefore);
  await page.setViewportSize({width:490,height:650});await page.waitForTimeout(160);
  const badge=await ui('const r=root.querySelector(".badge").getBoundingClientRect();return {x:r.x,right:r.right}');
  assert.ok(badge.x>=0 && badge.right<=491);
  await click('Previous step');assert.equal(await count(),'Step 1/4');
  const dismissed=once(sender,'qwen-visual-ended');
  await page.keyboard.press('Escape');
  assert.deepEqual(await dismissed,[token]);
  assert.equal(await page.locator('[data-deepsearch-ink]').count(),0);
  assert.ok(current.bounds.width>0);
  await handlers.get('visual-clear')(event,token);
  // A stale, slow result cannot attach to a different or cleared document.
  assert.equal(await evaluate('globalThis.__deepsearchVisualTutor.show("old", [], "Old")'),false);
  const css=fs.readFileSync(path.join(__dirname,'../../electron/visual-ink.css'),'utf8');
  const compile='('+installVisualPage.toString()+')('+JSON.stringify(css)+')';
  const sampled=await evaluate(compile+'.collect("again","fractions")');
  const anchor=sampled.targets[0], next=sampled.targets[1];
  const types=['circle','underline','highlight','arrow','callout'];
  const all=types.map((drawType,i)=>({target:(i%2?next:anchor).id,from:(i%2?anchor:next).id,bounds:anchor.bounds,drawType,color:'#087E77',label:'Fraction',explanation:'Compare the equal lengths.'}));
  await evaluate(compile+'.show("again",'+JSON.stringify(all)+',"Offline")');
  for(const [i,type] of types.entries()){
    assert.equal(await ui('return root.querySelector(".stage").classList.contains('+JSON.stringify(type)+')'),true);
    assert.ok((await ui('return root.querySelector(".pen").getAttribute("d")')).startsWith('M '));
    if(type==='arrow') assert.match(await ui('return root.querySelector(".tip").getAttribute("d")'),/ L /);
    if(i<4) await click('Next step');
  }
  await click('Clear visual explanation');
  assert.equal(await page.locator('[data-deepsearch-ink]').count(),0);
});
