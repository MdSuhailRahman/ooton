const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {origin}=require('./fixtures.cjs');

test('Ask Qwen, Co-Pilot, keyboard actions and Privacy & AI share the visual tutor', {timeout:65000}, async t=>{
  const site=await origin();t.after(()=>site.close());
  const browser=await chromium.launch({args:process.env.DEEPSEARCH_TEST_SINGLE_PROCESS==='1'?['--single-process','--in-process-gpu','--disable-gpu']:[]});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1100,height:740}});
  page.setDefaultTimeout(12000);
  await page.addInitScript(()=>{
    const requests=[];
    const create=document.createElement.bind(document);
    // Only the Electron webview and preload are substituted in this renderer test.
    document.createElement=(tag,...args)=>{
      const el=create(tag,...args);
      if(tag==='webview') Object.assign(el,{getWebContentsId:()=>el.getAttribute('src')?.endsWith('/next')?54:53,getURL:()=>el.getAttribute('src'),executeJavaScript:async()=>'',setAudioMuted:()=>{}});
      return el;
    };
    window.visualRequests=requests;
    window.clearedLessons=[];
    window.nativeBrowser={isElectron:true,activePageChanged(){},setTheme:async()=>{},setPrivacy:async()=>{},
      onCommand:fn=>{window.testShellCommand=fn;return ()=>{};},fullscreen:async()=>false,onFullscreen:()=>()=>{},
      suggest:async()=>[],news:{cached:async()=>({stories:[]}),refresh:async()=>({stories:[]}),image:async()=>null},
      screenQwen:{status:async()=>({ready:false}),visualStatus:async()=>({source:'offline',label:'Offline page analysis'}),
        onVisualEnded:fn=>{window.endGuestLesson=fn;return ()=>{delete window.endGuestLesson;};},
        clearVisual:async token=>{window.clearedLessons.push(token);},visualExplain:async(id,token,url,question)=>{requests.push({id,token,url,question});return {source:'offline',count:4};}}};
  });
  await page.route('**/*',route=>new URL(route.request().url()).hostname==='localhost'?route.continue():route.abort());
  await page.goto(site.url);
  await page.waitForFunction(()=>typeof window.testShellCommand==='function');
  const ask=page.getByRole('group',{name:'Browser actions'}).getByRole('button',{name:'Ask Qwen',exact:true});
  const tutor=page.getByRole('dialog',{name:'Qwen Visual Tutor'});
  await ask.click();
  await tutor.waitFor();
  await tutor.getByRole('button',{name:'Close visual tutor'}).click();
  assert.equal(await ask.getAttribute('aria-pressed'),'false');
  await page.evaluate(url=>window.testShellCommand({type:'open-url',url}),site.url+'/fixture');
  const rail=page.getByRole('button',{name:'AI Co-Pilot',exact:true});
  await rail.click();
  await page.getByText('Offline page analysis',{exact:true}).waitFor();
  await page.getByRole('button',{name:/Visual Explain/}).click();
  await page.waitForFunction(()=>window.visualRequests.length===1);
  await rail.click();
  await page.getByRole('button',{name:'Qwen',exact:true}).click();
  const question='Visually explain these fractions';
  await page.getByRole('textbox',{name:'Ask Qwen'}).fill(question);
  await page.getByRole('button',{name:'Send to Qwen'}).click();
  await page.waitForFunction(()=>window.visualRequests.length===2);
  await page.evaluate(()=>window.testShellCommand('visual-explain'));
  await page.waitForFunction(()=>window.visualRequests.length===3);
  const calls=await page.evaluate(()=>window.visualRequests);
  assert.ok(calls.every(x=>x.id===53 && x.url===site.url+'/fixture'));
  assert.equal(calls[1].question,question);
  assert.equal(new Set(calls.map(x=>x.token)).size,3);
  assert.equal(await page.getByRole('button',{name:/Visual Explain/}).count(),0);
  assert.equal(await ask.getAttribute('aria-pressed'),'true');
  await ask.click();
  assert.equal(await ask.getAttribute('aria-pressed'),'false');
  assert.ok(await page.evaluate(token=>window.clearedLessons.includes(token),calls[2].token));

  await page.evaluate(url=>window.testShellCommand({type:'open-url',url}),site.url+'/next');
  await page.getByRole('button',{name:'Open split view'}).click();
  await page.locator('.np-secondary').focus();
  await ask.click();
  await page.waitForFunction(()=>window.visualRequests.length===4);
  const right=await page.evaluate(()=>window.visualRequests.at(-1));
  assert.equal(right.url,site.url+'/fixture');
  assert.equal(right.id,53);
  assert.equal(await ask.getAttribute('aria-pressed'),'true');
  await page.locator('.np-primary').focus();
  await page.waitForFunction(token=>window.clearedLessons.includes(token),right.token);
  assert.equal(await ask.getAttribute('aria-pressed'),'false');
  await ask.click();
  await page.waitForFunction(()=>window.visualRequests.length===5);
  const left=await page.evaluate(()=>window.visualRequests.at(-1));
  assert.equal(left.url,site.url+'/next');
  assert.equal(left.id,54);
  await page.evaluate(token=>window.endGuestLesson(token),right.token);
  assert.equal(await ask.getAttribute('aria-pressed'),'true');
  await page.evaluate(token=>window.endGuestLesson(token),left.token);
  await page.getByRole('button',{name:'Ask Qwen',exact:true,pressed:false}).waitFor();
  await page.getByRole('button',{name:'Settings',exact:true}).first().click();
  await page.getByRole('button',{name:'Privacy & AI',exact:true}).click();
  await page.getByText('Offline page analysis',{exact:true}).waitFor();
});
