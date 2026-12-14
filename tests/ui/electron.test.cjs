const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {_electron}=require('playwright');
const {origin,address,ceremony,verifyCeremony,authenticator}=require('./fixtures.cjs');
test('Electron guests, split, biometric vault, origin-bound autofill, will-download, file actions and WebAuthn work together',{timeout:100000},async t=>{
  const site=await origin();t.after(()=>site.close());const profile=await fs.mkdtemp(path.join(os.tmpdir(),'deepsearch-uitest-'));t.after(()=>fs.rm(profile,{recursive:true,force:true}));
  const args=[path.join(__dirname,'electron-fixture.cjs'),'--user-data-dir='+profile,'--disable-gpu'];
  if(process.env.DEEPSEARCH_TEST_CONTAINER==='1')args.push('--no-sandbox','--disable-dev-shm-usage');
  const app=await _electron.launch({executablePath:require('electron'),args,timeout:20000});
  t.after(()=>app.close());const p=await app.firstWindow();p.setDefaultTimeout(10000);
  await p.waitForSelector('.browser-shell');await address(p,site.url+'/fixture');
  async function guestID(){return app.evaluate(async({webContents},url)=>{
    for(let i=0;i<80;i++){
      const g=webContents.getAllWebContents().find(w=>w.getType()==='webview'&&w.getURL()===url&&!w.isLoading());
      if(g)return g.id;await new Promise(r=>setTimeout(r,60));
    }throw Error('Local WebView did not finish loading.');
  },site.url+'/fixture')}
  const id=await guestID();
  const result=await app.evaluate(async({webContents},{id,source,options,origin})=>{
    const guest=webContents.fromId(id);if(guest.getURL()!==origin+'/fixture')throw Error('Unexpected WebView origin');
    const debuggerAPI=guest.debugger;debuggerAPI.attach('1.3');
    try{
      await debuggerAPI.sendCommand('WebAuthn.enable');await debuggerAPI.sendCommand('WebAuthn.addVirtualAuthenticator',options);
      return await guest.executeJavaScript('('+source+')()',true);
    }finally{debuggerAPI.detach()}
  },{id,source:ceremony.toString(),options:authenticator,origin:site.url});
  verifyCeremony(assert,result,site.url);
  await p.getByRole('button',{name:'Open split view'}).click();const divider=p.getByRole('separator',{name:'Resize split view'});await divider.waitFor();
  assert.equal(await divider.getAttribute('aria-valuenow'),'50');await divider.focus();await divider.press('ArrowRight');
  assert.ok(Number(await divider.getAttribute('aria-valuenow'))>50);await divider.dblclick();assert.equal(await divider.getAttribute('aria-valuenow'),'50');
  const primary=await p.locator('.np-primary webview').evaluate(w=>w.getWebContentsId());
  const secondary=await p.locator('.np-secondary webview').evaluate(w=>w.getWebContentsId());
  assert.equal(primary,id);assert.notEqual(primary,secondary);
  // Split first duplicates the current page. Let that navigation commit before starting the next one.
  await p.waitForFunction(url=>{
    const guest=document.querySelector('.np-secondary webview');
    try{return guest?.getURL()===url && !guest.isLoading()}catch{return false}
  },site.url+'/fixture');
  await app.evaluate(async({webContents},{secondary,url})=>{await webContents.fromId(secondary).loadURL(url+'/next')},{secondary,url:site.url});
  assert.equal(await guestID(),id);
  await p.getByRole('button',{name:'Close split view'}).click();
  assert.equal(await p.locator('.np-primary webview').evaluate(w=>w.getWebContentsId()),id);
  await app.evaluate(async({webContents},id)=>webContents.fromId(id).executeJavaScript("document.querySelector('a[download]').click()",true),id);
  const rail=p.locator('.work-rail'),manage=name=>rail.getByRole('button',{name,exact:true}).click();
  await manage('Downloads');const files=p.getByRole('region',{name:'Downloads'});await files.getByText('deepsearch-test.txt',{exact:true}).waitFor();await files.getByRole('button',{name:'Completed',exact:true}).click();
  await files.getByRole('button',{name:'Show in Finder',exact:true}).click();await files.getByRole('button',{name:'Open',exact:true}).click();
  const actions=await app.evaluate(()=>global.testDevice);assert.equal(path.basename(actions.opened[0]),'deepsearch-test.txt');assert.deepEqual(actions.opened,actions.revealed);
  await files.getByRole('button',{name:'Clear List'}).click();await files.getByText('No downloads',{exact:true}).waitFor();assert.equal(await fs.readFile(path.join(profile,'deepsearch-test.txt'),'utf8'),'test');
  await manage('Passwords');const v=p.getByRole('region',{name:'Passwords'});await app.evaluate(()=>{global.testDevice.allow=false});
  await v.getByRole('button',{name:'Unlock Vault'}).click();await v.getByText('Verification cancelled.').waitFor();assert.ok(await v.getByText('Vault locked').isVisible());
  await app.evaluate(()=>{global.testDevice.allow=true});await v.getByRole('button',{name:'Unlock Vault'}).click();await v.getByRole('button',{name:'Add Password'}).click();
  await v.getByLabel('Website',{exact:true}).fill(site.url);await v.getByLabel('Username',{exact:true}).fill('sample-user');await v.getByLabel('Password',{exact:true}).fill('test-fixture-509');
  await v.getByRole('button',{name:'Save',exact:true}).click();await v.getByRole('button',{name:'Reveal password'}).click();await v.getByText('test-fixture-509',{exact:true}).waitFor();
  await v.getByRole('button',{name:'Copy password'}).click();await v.getByText('Password copied.').waitFor();
  await v.getByRole('button',{name:'Autofill login'}).click();await p.getByText('Login filled.',{exact:true}).filter({visible:true}).first().waitFor();
  const filledGuest=await p.locator('.np-primary webview').evaluate(w=>w.getWebContentsId());
  const fields=await app.evaluate(({webContents},id)=>webContents.fromId(id).executeJavaScript("[document.querySelector('#username').value,document.querySelector('#password').value,typeof window.nativeBrowser]"),filledGuest);
  assert.deepEqual(fields,['sample-user','test-fixture-509','undefined']);
  await p.getByRole('button',{name:'Quick autofill'}).click();await p.getByRole('dialog',{name:'Quick autofill'}).getByRole('button',{name:/sample-user/}).click();
  const prompts=await app.evaluate(()=>global.testDevice.prompts);
  for(const reason of ['unlock','save','reveal','copy','fill'])assert.ok(prompts.includes(reason),reason);
  assert.equal(prompts.filter(x=>x==='fill').length,2);
  await manage('Passwords');
  const lock=v.getByRole('button',{name:'Lock Vault',exact:true});
  await lock.waitFor();
  if(!await lock.isEnabled())await v.getByRole('button',{name:'Unlock Vault',exact:true}).click();
  await lock.click();await v.getByText('Vault locked').waitFor();
  await manage('History');await p.getByRole('region',{name:'History'}).getByText('Local sign-in',{exact:true}).first().waitFor();
  await manage('Settings');await p.getByRole('region',{name:'Settings'}).getByRole('button',{name:'Dark',exact:true}).click();
  assert.equal(await p.locator('.browser-shell').getAttribute('data-theme'),'obsidian');
});
