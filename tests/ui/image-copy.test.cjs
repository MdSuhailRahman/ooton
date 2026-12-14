const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {_electron}=require('playwright');
const {address}=require('./fixtures.cjs');

test('moving to the shell Copy Image button keeps it clickable and leaves picture links working',{timeout:50000},async t=>{
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'deepsearch-uitest-'));
  t.after(()=>fs.rm(profile,{recursive:true,force:true}));
  const file=path.join(profile,'photo.html');
  await fs.writeFile(file,`<!doctype html><title>Picture fixture</title>
    <a href="#opened"><img width="380" height="220" style="position:absolute;top:150px;left:120px"
      src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='380' height='220'%3E%3Crect width='380' height='220' fill='blue'/%3E%3C/svg%3E"></a>`);
  const app=await _electron.launch({executablePath:require('electron'),timeout:15000,
    args:[path.join(__dirname,'electron-fixture.cjs'),'--user-data-dir='+profile,'--disable-gpu']});
  t.after(()=>app.close());
  const page=await app.firstWindow();
  page.setDefaultTimeout(10000);
  await page.waitForSelector('.browser-shell');
  await address(page,pathToFileURL(file).href);
  await page.waitForFunction(()=>{try{return document.querySelector('.np-primary webview')?.getTitle()==='Picture fixture'}catch{return false}});
  const view=page.locator('.np-primary webview');
  const id=await view.evaluate(w=>w.getWebContentsId());
  // Exercise the complete click path without editing the user's clipboard.
  await app.evaluate(({webContents},id)=>{
    global.pictureCopies=[];
    webContents.fromId(id).copyImageAt=(x,y)=>global.pictureCopies.push([x,y]);
  },id);
  const bounds=await view.boundingBox();
  const x=bounds.x+250,y=bounds.y+250;
  await page.mouse.move(x,y);
  const button=page.getByRole('button',{name:'Copy Image',exact:true});
  await button.hover();
  await page.waitForTimeout(320);
  assert.equal(await button.isVisible(),true);
  assert.deepEqual(await app.evaluate(()=>global.pictureCopies),[]);
  await button.click();
  await page.getByRole('button',{name:'Copied',exact:true}).waitFor();
  const points=await app.evaluate(()=>global.pictureCopies);
  assert.equal(points.length,1);
  assert.ok(points[0][0]>=120&&points[0][0]<500&&points[0][1]>=150&&points[0][1]<370);
  assert.equal(await view.evaluate(w=>w.getURL().includes('#opened')),false);
  await page.mouse.click(x,y);
  await page.waitForFunction(()=>document.querySelector('.np-primary webview').getURL().endsWith('#opened'));
  assert.equal((await app.evaluate(()=>global.pictureCopies)).length,1);
});
