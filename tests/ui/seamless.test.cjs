const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs/promises'), os=require('node:os'), path=require('node:path');
const {_electron}=require('playwright');
const {origin,address}=require('./fixtures.cjs');

test('field autofill, scoped address results and closed-tab native history', {timeout:60000}, async t=>{
  const server=await origin();t.after(()=>server.close());
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'deepsearch-uitest-'));
  t.after(()=>fs.rm(profile,{recursive:true,force:true}));
  const app=await _electron.launch({executablePath:require('electron'),args:[path.join(__dirname,'electron-fixture.cjs'),'--user-data-dir='+profile]});
  t.after(()=>app.close());
  const page=await app.firstWindow();page.setDefaultTimeout(7000);
  await page.waitForSelector('.address-form');
  await page.evaluate(async origin=>window.nativeBrowser.passwords.save({origin,username:'demo',password:'test-only'}),server.url);
  await address(page,server.url+'/fixture');
  const guest=page.locator('.np-primary webview');
  await page.waitForFunction(()=>document.querySelector('.np-primary webview')?.getTitle()==='Local sign-in');
  await guest.evaluate(el=>el.executeJavaScript("document.getElementById('username').focus()"));
  const option=page.getByRole('option',{name:/demo/});
  await option.waitFor();
  assert.ok((await option.boundingBox()).width>50);
  await option.click();
  await page.waitForFunction(async()=>await document.querySelector('.np-primary webview').executeJavaScript("document.querySelector('#password').value==='test-only'"));
  assert.ok((await app.evaluate(()=>global.testDevice.prompts)).includes('fill'));
  await guest.evaluate(el=>el.executeJavaScript("document.querySelector('a[href=\"/next\"]').click()"));
  await page.waitForFunction(()=>document.querySelector('.np-primary webview')?.getURL().endsWith('/next'));
  async function chord(key,shift=false){
    await app.evaluate(({BrowserWindow},{key,shift})=>{
      const host=BrowserWindow.getAllWindows()[0].webContents;
      host.sendInputEvent({type:'keyDown',keyCode:key,modifiers:[process.platform==='darwin'?'meta':'control',...(shift?['shift']:[])]});
      host.sendInputEvent({type:'keyUp',keyCode:key});
    },{key,shift});
  }
  await chord('W');await page.getByRole('combobox',{name:'Search Google'}).waitFor();
  await chord('T',true);await page.waitForFunction(()=>{try{return document.querySelector('.np-primary webview')?.getURL().endsWith('/next')&&document.querySelector('.np-primary webview').canGoBack()}catch{return false}});
  await page.getByRole('button',{name:'Go back',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.np-primary webview')?.getURL().endsWith('/fixture'));
  await chord('L');
  const addressBar=page.getByRole('textbox',{name:'Search or enter address'});
  await addressBar.fill('@tabs Local sign');const results=page.getByRole('listbox',{name:'Command results'});
  await results.getByRole('option').first().waitFor();
  assert.ok((await results.locator('em').allTextContents()).every(value=>value==='Tab'));
  await addressBar.press('Enter');
  assert.ok((await guest.evaluate(el=>el.getURL())).endsWith('/fixture'));
});
