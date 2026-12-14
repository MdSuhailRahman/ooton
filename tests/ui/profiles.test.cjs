const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {_electron}=require('playwright');
const {repository,partition}=require('../../electron/profiles.cjs');
const {origin,address}=require('./fixtures.cjs');

test('profiles isolate real webview cookies, show the right badge and persist Skip and Start Browsing', {timeout:120000},async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'deepsearch-uitest-')),site=await origin();
  t.after(async()=>{site.close();await fs.rm(root,{recursive:true,force:true})});
  const store=repository(path.join(root,'Ooton')),form={name:'Sample',accent:'slate',icon:'initial'};
  const primary=store.create({...form,name:'Default'},'Default');store.complete(primary.id);
  const study=store.create({...form,name:'Study',icon:'study'});let instance;
  t.after(async()=>{if(instance)await instance.close()});
  async function open(id,guest=false){
    if(instance)await instance.close();
    instance=await _electron.launch({executablePath:require('electron'),args:[path.join(__dirname,'electron-fixture.cjs'),'--user-data-dir='+root,...(guest?['--ooton-guest']:['--ooton-profile='+id])]});
    const page=await instance.firstWindow();page.setDefaultTimeout(9000);await page.locator('.profile-badge').waitFor();return page;
  }
  let page=await open(study.id);
  const welcome=page.getByRole('region',{name:'Welcome to OOton'});
  await welcome.waitFor();
  const clover=welcome.getByRole('group',{name:'Draggable OO ring shortcuts'});
  await clover.getByRole('button',{name:'Qwen'}).click();
  await welcome.getByText('Launch Qwen Visual Tutor (⌘ ⇧ E).',{exact:true}).waitFor();
  const before=await clover.boundingBox();
  const x=before.x+before.width/2,y=before.y+before.height/2;
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x+20,y+12,{steps:4});await page.mouse.up();
  const after=await clover.boundingBox();
  assert.ok(after.x-before.x>10);
  await clover.focus();await page.keyboard.press('Home');
  assert.ok(Math.abs((await clover.boundingBox()).x-before.x)<1);

  const liveContext=await page.evaluate(()=>{const canvas=document.querySelector('.welcome-stage canvas');window.testWelcomeGL=canvas?.getContext('webgl2');return !!window.testWelcomeGL});
  assert.equal(await page.locator('.profile-badge').getAttribute('aria-label'),'Profiles: Study');
  await welcome.getByRole('button',{name:'Skip',exact:true}).click();await welcome.waitFor({state:'detached'});
  if(liveContext)await page.waitForFunction(()=>window.testWelcomeGL.isContextLost(),{},{timeout:5000});
  assert.ok(store.get(study.id).hasCompletedOnboarding);
  await address(page,'ooton://settings');await page.getByRole('button',{name:'Profiles',exact:true}).click();
  await page.getByRole('button',{name:'Replay Welcome Setup'}).click();
  await welcome.getByRole('button',{name:'Dark',exact:true}).click();
  assert.equal(await page.locator('.browser-shell').getAttribute('data-theme'),'obsidian');
  const next=welcome.getByRole('button',{name:'Continue'});
  await next.click();await welcome.getByRole('button',{name:'Coding & 3D'}).click();
  await next.click();await welcome.getByRole('button',{name:'Show Waterfront'}).click();
  await welcome.getByRole('button',{name:'Split View',exact:true}).click();
  assert.equal(await welcome.locator('.setup-demo .demo-photo').count(),2);
  await next.click();await welcome.getByRole('img',{name:'Qwen circles the radius of a circle'}).waitFor();
  await welcome.getByRole('button',{name:'Start Browsing'}).click();await welcome.waitFor({state:'detached'});
  async function cookies(page,expected,write){
    await address(page,site.url+'/fixture');await page.waitForFunction(url=>{
      try{return document.querySelector('.np-primary webview')?.getURL()===url}catch{return false}
    },site.url+'/fixture');
    return instance.evaluate(async({webContents},args)=>{
      const g=webContents.getAllWebContents().find(w=>w.getType()==='webview'&&w.getURL()===args.url+'/fixture');
      if(g.session.storagePath!==null && args.guest)throw Error('Guest session has disk storage');
      if(args.write)await g.session.cookies.set({url:args.url,name:'profile-marker',value:args.write,expirationDate:Date.now()/1000+600});
      await g.session.cookies.flushStore();
      return (await g.session.cookies.get({url:args.url,name:'profile-marker'})).map(c=>c.value);
    },{url:site.url,write,guest:expected==='guest'});
  }
  assert.deepEqual(await cookies(page,study.id,'study'),['study']);
  assert.equal(await page.locator('.np-primary webview').getAttribute('partition'),partition(study.id));
  page=await open(primary.id);assert.equal(await page.getByRole('region',{name:'Welcome to OOton'}).count(),0);
  assert.equal(await page.locator('.profile-badge').getAttribute('aria-label'),'Profiles: Default');
  assert.deepEqual(await cookies(page,primary.id),[]);
  page=await open(study.id);assert.deepEqual(await cookies(page,study.id),['study']);
  page=await open('',true);assert.equal(await page.locator('.profile-badge').getAttribute('aria-label'),'Profiles: Guest');
  assert.equal(await page.getByRole('region',{name:'Welcome to OOton'}).count(),0);
  assert.deepEqual(await cookies(page,'guest','temporary'),['temporary']);page=await open('',true);assert.deepEqual(await cookies(page,'guest'),[]);
});

test('switching to another running profile focuses its existing badge and document', {timeout:60000},async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'deepsearch-uitest-'));
  const instances=[];t.after(async()=>{for(const instance of instances)await instance.close().catch(()=>{});await fs.rm(root,{recursive:true,force:true})});
  const store=repository(path.join(root,'Ooton'));
  for(const [id,p] of [['Default',{name:'Default',icon:'initial',accent:'slate'}],[undefined,{name:'Work desk',icon:'work',accent:'sage'}]]){
    const entry=store.create(p,id);store.complete(entry.id);
    instances.push(await _electron.launch({executablePath:require('electron'),args:[path.join(__dirname,'electron-fixture.cjs'),'--user-data-dir='+root,'--ooton-profile='+entry.id]}));
  }
  const [from,to]=await Promise.all(instances.map(instance=>instance.firstWindow()));
  await address(to,'ooton://history');
  await from.getByRole('button',{name:'Profiles: Default',exact:true}).click();
  const menu=from.getByRole('dialog',{name:'Browser profiles'});
  const closed=from.waitForEvent('close',{timeout:25000});
  await menu.getByRole('button',{name:'Work desk',exact:true}).click();
  await closed;
  await to.getByRole('button',{name:'Profiles: Work desk',exact:true}).waitFor();
  await to.getByRole('region',{name:'History',exact:true}).waitFor();
});
