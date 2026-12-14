const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright'),{origin,address}=require('./fixtures.cjs');

async function setup(t){
  const site=await origin();t.after(()=>site.close());
  const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE||undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  page.setDefaultTimeout(6000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===site.url?r.continue():r.abort());
  return {page,site};
}
test('privacy controls persist, and a saved shortcut opens a real split or can be removed',async t=>{
  const {page,site}=await setup(t);
  await page.goto(site.url);
  const anchor=page.getByRole('button',{name:'Privacy Shield',exact:true});
  await anchor.click();
  const panel=page.getByRole('dialog',{name:'Privacy Shield'});
  const toggle=panel.getByRole('switch',{name:/Fingerprint protection/});
  assert.equal(await toggle.getAttribute('aria-checked'),'true');await toggle.click();
  assert.equal(await toggle.getAttribute('aria-checked'),'false');
  await page.keyboard.press('Escape');
  await address(page,'ooton://settings');
  const settings=page.getByRole('region',{name:'Settings',exact:true});
  await settings.getByRole('button',{name:'Privacy & Biometrics',exact:true}).click();
  await page.reload();
  await page.getByRole('button',{name:'Privacy & Biometrics',exact:true}).click();
  assert.equal(await settings.getByRole('switch',{name:'Fingerprint protection',exact:true}).getAttribute('aria-checked'),'false');
  await page.getByRole('button',{name:'Go to New Tab',exact:true}).click();
  const tile=page.getByRole('button',{name:'Open GitHub',exact:true});
  await tile.click({button:'right'});
  const menu=page.getByRole('menu',{name:'GitHub actions'});
  await menu.getByRole('menuitem',{name:'Edit Shortcut'}).click();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await tile.click({button:'right'}); await menu.getByRole('menuitem',{name:'Open in Split View'}).click();
  await page.locator('.np-split .np-secondary').waitFor();
  await page.getByRole('button',{name:'Close split view',exact:true}).click();
  await tile.click({button:'right'});await menu.getByRole('menuitem',{name:'Remove'}).click();
  assert.equal(await tile.count(),0);
});
test('guest protections return stable canvas pixels per seed and reject only a recognized consent button',async t=>{
  const {page,site}=await setup(t);
  const preload=fs.readFileSync(path.join(__dirname,'../../electron/privacy-preload.cjs'),'utf8');
  // The fixture substitutes the Electron transport. All page hooks execute in Chromium.
  await page.addInitScript({content:`{
    const process={isMainFrame:true};
    const transport={sendSync:()=>({fingerprint:true,rejectCookies:true,seed:Number(location.search.slice(1))||1}),send:()=>window.rejectedCount=(window.rejectedCount||0)+1,on(){}};
    const require=()=>({ipcRenderer:transport,contextBridge:{executeInMainWorld:({func,args})=>func(...args)}});
    ${preload}
  }`});
  await page.goto(site.url+'/fixture?123');
  const sample=()=>page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=100;canvas.height=40;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#808080';ctx.fillRect(0,0,100,40);
    const pixels=ctx.getImageData(0,0,100,40).data;
    return {png:canvas.toDataURL(),varied:pixels.some((v,i)=>i%4!==3&&v!==128)};
  });
  const a=await sample();assert.ok(a.varied);assert.deepEqual(a,await sample());
  await page.evaluate(()=>{document.body.insertAdjacentHTML('beforeend','<button id="plain">Reject</button><div id="onetrust-banner-sdk"><button id="onetrust-reject-all-handler">Reject all</button></div>');
    document.querySelector('#plain').onclick=()=>window.wrong=true;
    document.querySelector('#onetrust-reject-all-handler').onclick=e=>{e.target.closest('div').remove()};});
  await page.waitForFunction(()=>window.rejectedCount===1);
  assert.equal(await page.evaluate(()=>!!window.wrong),false);
  await page.goto(site.url+'/fixture?456');assert.notEqual((await sample()).png,a.png);
});
