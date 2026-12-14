const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {_electron}=require('playwright');
const {origin,address}=require('./fixtures.cjs');

test('HTML popup selects a new spine tab and a local HTML file renders in a guest',async t=>{
  const server=await origin();t.after(()=>server.close());
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'deepsearch-uitest-'));
  t.after(()=>fs.rm(profile,{recursive:true,force:true}));
  const app=await _electron.launch({executablePath:require('electron'),args:[path.join(__dirname,'electron-fixture.cjs'),'--user-data-dir='+profile,'--disable-gpu']});
  t.after(()=>app.close());
  const page=await app.firstWindow();
  await address(page,server.url+'/fixture');
  const guest=page.locator('.np-primary webview');
  await page.waitForFunction(()=>{try{return document.querySelector('.np-primary webview')?.getTitle()==='Local sign-in'}catch{return false}});
  const source=await guest.evaluate(w=>w.getWebContentsId());
  const oldTab=await page.locator('.np-primary').getAttribute('data-tab-id');
  await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript("void window.open('/next?attachment=test.html','_blank')",true),source);
  await page.waitForFunction(()=>{try{return document.querySelector('.np-primary webview')?.getURL().includes('/next?attachment=test.html')}catch{return false}});
  assert.notEqual(await page.locator('.np-primary').getAttribute('data-tab-id'),oldTab);
  assert.equal(await guest.evaluate(w=>w.executeJavaScript('document.querySelector("p").textContent')),'Local test page');
  const file=path.join(profile,'test.html');await fs.writeFile(file,'<title>Local attachment</title><p>local file rendered</p>');
  await address(page,pathToFileURL(file).href);
  await page.waitForFunction(()=>{try{return document.querySelector('.np-primary webview')?.getTitle()==='Local attachment'}catch{return false}});
  assert.equal(await guest.evaluate(w=>w.executeJavaScript('document.querySelector("p").textContent')),'local file rendered');
  // Exercise a real opener-written document and a blob that belongs to the opener.
  for(const [script,title] of [
    ["const child=window.open('about:blank');child.document.write('<title>Written preview</title><p>body</p>');child.document.close()", 'Written preview'],
    ["window.open(URL.createObjectURL(new Blob(['<title>Blob preview</title><p>body</p>'],{type:'text/html'})))",'Blob preview']
  ]){
    await app.evaluate(({webContents},{id,script})=>webContents.fromId(id).executeJavaScript('(()=>{'+script+'})()',true),{id:source,script});
    await page.locator('.np-primary [aria-label="Attachment preview"]').waitFor();
    await assert.doesNotReject(async()=>{
      const deadline=Date.now()+5000;
      while(Date.now()<deadline){
        const text=await app.evaluate(async({webContents},title)=>{
          const preview=webContents.getAllWebContents().find(w=>w.getTitle()===title);
          return preview?.executeJavaScript("document.querySelector('p')?.textContent");
        },title);
        if(text==='body')return;
        await new Promise(resolve=>setTimeout(resolve,80));
      }
      throw Error('Missing rendered '+title);
    });
  }
});
