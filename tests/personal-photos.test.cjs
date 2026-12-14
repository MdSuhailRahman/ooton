const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {EventEmitter} = require('node:events');
const {createCipheriv, createDecipheriv, randomBytes} = require('node:crypto');
const {photoCodec, wallpaperStore} = require('../electron/personal-photos.cjs');
const {repository} = require('../electron/profiles.cjs');
const {startProfiles} = require('../electron/profile-runtime.cjs');

const image = 'data:image/webp;base64,' + fs.readFileSync(path.join(__dirname,'../public/art/optical-crown.webp')).toString('base64');
const preview = 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
const sample = {image,preview};
const appearance = {name:'Travel', icon:'globe', accent:'blue'};
function scratch(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'ooton-photos-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return root;
}
function testKeychain() {
  const key = randomBytes(32);
  return {
    locked:false,
    isAsyncEncryptionAvailable() {return Promise.resolve(!this.locked)},
    getSelectedStorageBackend:()=> 'test',
    async encryptStringAsync(value) {
      const iv = randomBytes(12);
      const encoder = createCipheriv('aes-256-gcm',key,iv);
      const data = Buffer.concat([encoder.update(value,'utf8'),encoder.final()]);
      return Buffer.concat([iv,encoder.getAuthTag(),data]);
    },
    async decryptStringAsync(data) {
      const decoder = createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
      decoder.setAuthTag(data.subarray(12,28));
      const value = Buffer.concat([decoder.update(data.subarray(28)),decoder.final()]);
      return {result:value.toString('utf8')};
    },
  };
}

test('a wallpaper collection persists privately, serializes windows and falls back after removal',async t=>{
  const root = scratch(t);
  const codec = photoCodec(testKeychain());
  const open = ()=>wallpaperStore(root,'Default',codec);
  const first = open();
  const [a,b] = await Promise.all([first('add',[sample]),first('add',[{image:preview,preview}])]);
  assert.equal(b.items.length,2);
  assert.equal(b.photo,preview);
  assert.equal((await first('select',a.active)).photo,image);
  const next = open();
  assert.equal((await next('read')).active,a.active);
  const folder = path.join(root,'Wallpapers');
  for (const name of fs.readdirSync(folder)) {
    const file = path.join(folder,name);
    const bytes = fs.readFileSync(file);
    assert.ok(!bytes.includes('data:image') && !bytes.includes('RIFF') && !bytes.includes('UklGRiI'));
    if (process.platform!=='win32') assert.equal(fs.statSync(file).mode & 0o077,0);
  }
  await assert.rejects(wallpaperStore(root,'Different',codec)('read'));
  await assert.rejects(next('select','../Default'));
  await assert.rejects(next('add',Array(11).fill(sample)));
  assert.equal((await next('remove',a.active)).active,b.active);
  assert.equal(fs.existsSync(path.join(folder,a.active+'.enc')),false);
  assert.equal((await next('select',null)).photo,null);
  assert.equal((await open()('read')).items.length,1);
  assert.equal((await next('remove',b.active)).photo,null);
});

test('locked storage, invalid files and interrupted imports keep the prior collection intact',async t=>{
  const root = scratch(t), storage = testKeychain(), codec = photoCodec(storage);
  const run = wallpaperStore(root,'Default',codec);
  const state = await run('add',[sample]);
  const folder = path.join(root,'Wallpapers');
  const files = fs.readdirSync(folder);
  storage.locked = true;
  await assert.rejects(run('add',[sample]));
  await assert.rejects(run('remove',state.active));
  await assert.rejects(codec.savePortrait('Default',image));
  storage.locked = false;
  await assert.rejects(run('add',[sample,{preview,image:'file:///wrong'}]));
  await assert.rejects(codec.savePortrait('Default','data:image/svg+xml;base64,AAAA'));
  await assert.rejects(codec.savePortrait('Default','data:image/webp;base64,AAAA'));
  const failCommit = {...codec,seal:(scope,value)=>{
    if (scope.endsWith('/index')) throw Error('disk full');
    return codec.seal(scope,value);
  }};
  await assert.rejects(wallpaperStore(root,'Default',failCommit)('add',[sample]),/disk full/);
  assert.deepEqual(fs.readdirSync(folder),files);
  assert.equal((await run('read')).photo,image);
  fs.writeFileSync(path.join(folder,state.active+'.enc'),'unreadable');
  assert.equal((await run('read')).unavailable,true);
  await run('remove',state.active);
  assert.equal((await run('read')).items.length,0);
});

test('trusted shell restores a portrait after restart, keeps other profiles and Guest separate, and supports removal',async t=>{
  const root = scratch(t), storage = testKeychain();
  const repo = repository(path.join(root,'Ooton'));
  repo.create(appearance,'Default');
  const other = repo.create(appearance);
  const sender = {};
  function launch(id,guest=false) {
    const app = new EventEmitter();
    const args = {'user-data-dir':root,'ooton-profile':id};
    app.commandLine = {getSwitchValue:name=>args[name]||'',hasSwitch:name=>guest&&name==='ooton-guest'};
    app.setName = app.setPath = ()=>{};
    app.requestSingleInstanceLock = ()=>true;
    const context = startProfiles(app,{});
    const handlers = {};
    context.install({safeStorage:storage,ipcMain:{handle:(name,fn)=>handlers[name]=fn},
      BrowserWindow:{getAllWindows:()=>[]},trustedShell:e=>e.sender===sender});
    t.after(()=>app.emit('quit'));
    return {metadata:context.current(),run:(...args)=>handlers['profile-action']({sender},...args),
      photos:(...args)=>handlers['personal-wallpapers']({sender},...args),handlers};
  }
  const first = launch('Default');
  assert.equal((await first.run('edit',{...appearance,photo:image})).photo,image);
  const background = await first.photos('add',[sample]);
  assert.ok(background.active);
  const restarted = launch('Default');
  assert.equal('photo' in restarted.metadata,false);
  assert.equal((await restarted.run('current')).photo,image);
  assert.equal((await restarted.photos('read')).photo,image);
  assert.ok(!fs.readFileSync(path.join(repo.directory('Default'),'profile.json'),'utf8').includes(image));
  await assert.rejects(first.handlers['personal-wallpapers']({sender:{}},'read'));
  await assert.rejects(first.handlers['profile-action']({sender:{}},'current'));
  const second = launch(other.id);
  assert.ok((await second.run('list')).every(p=>!p.photo));
  assert.equal((await second.photos('read')).items.length,0);
  const guest = launch('Default',true);
  await assert.rejects(guest.photos('read'));
  await assert.rejects(guest.run('edit',{...appearance,photo:image}));
  assert.ok((await guest.run('list')).every(p=>!p.photo));
  storage.locked = true;
  assert.equal((await restarted.run('current')).photoLocked,true);
  await restarted.run('edit',{...appearance,name:'Renamed'});
  storage.locked = false;
  assert.equal((await restarted.run('current')).photo,image);
  await restarted.run('edit',{...appearance,photo:null});
  assert.equal((await launch('Default').run('current')).photo,undefined);
  assert.equal(repo.portrait('Default'),undefined);
});

test('photo intake bounds checks local JPEG, PNG and WebP, then crops the portrait and discards source metadata',async()=>{
  const vm = require('node:vm');
  const ts = require('typescript');
  const source = fs.readFileSync(path.join(__dirname,'../src/personalPhotos.ts'),'utf8');
  const {outputText} = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  const moduleExports = {}, draws = [], types = [];
  let closed = 0;
  const globals = {
    exports:moduleExports,
    createImageBitmap:async blob=>{
      types.push(blob.type);
      return {width:4000,height:3000,close(){closed++}};
    },
    document:{createElement:()=>({
      getContext:()=>({drawImage(_image,...bounds){draws.push(bounds)}}),
      toBlob(done,type){done(new Blob(['processed pixels'],{type}))},
    })},
    FileReader:class {
      async readAsDataURL(blob) {
        this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');
        this.onload();
      }
    }
  };
  vm.runInNewContext(outputText,globals);
  const file = name=>new File([fs.readFileSync(path.join(__dirname,'../public',name))],'private-name.jpg',{type:'image/jpeg'});
  const portrait = await moduleExports.preparePortrait(file('wallpapers/meadow.jpg'));
  const wallpaper = await moduleExports.prepareWallpaper(file('art/ooton-glass.png'));
  await moduleExports.preparePortrait(file('art/optical-crown.webp'));
  assert.deepEqual(types,['image/jpeg','image/png','image/webp']);
  assert.deepEqual(draws[0],[500,0,3000,3000,0,0,320,320]);
  assert.deepEqual(draws[1].slice(-2),[240,180]);
  assert.deepEqual(draws[2].slice(-2),[3200,2400]);
  assert.equal(closed,3);
  assert.equal(portrait,wallpaper.image);
  assert.equal(Buffer.from(portrait.split(',')[1],'base64').toString(),'processed pixels');
  const bad = new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'],'fake.png',{type:'image/png'});
  await assert.rejects(moduleExports.prepareWallpaper(bad),/Choose a JPEG/);
  const oversized = Buffer.from(fs.readFileSync(path.join(__dirname,'../public/art/ooton-glass.png')).subarray(0,32));
  oversized.writeUInt32BE(16000,16);oversized.writeUInt32BE(10000,20);
  await assert.rejects(moduleExports.preparePortrait(new File([oversized],'large.png')),/50 megapixels/);
  assert.equal(types.length,3);
});

function temporaryKeys() {
  const keys = new Map();
  return async (id,create)=>{
    if (!keys.has(id) && create) keys.set(id,randomBytes(32));
    if (!keys.has(id)) throw -25300;
    return Buffer.from(keys.get(id));
  };
}

test('Mac profile photo and wallpaper save and reopen even when Chromium encryption fails',async t=>{
  const root=scratch(t), key=temporaryKeys(), repo=repository(path.join(root,'Ooton'));
  repo.create(appearance,'Default');
  const storage=testKeychain();
  storage.encryptStringAsync=async()=>{throw Error('Chromium storage unavailable');};
  await assert.rejects(photoCodec(storage).savePortrait('Default',image));
  function launch(){
    const app=new EventEmitter(),handlers={};
    app.commandLine={getSwitchValue:k=>k==='user-data-dir'?root:'',hasSwitch:()=>false};
    app.setName=app.setPath=()=>{};
    app.requestSingleInstanceLock=()=>true;
    startProfiles(app,{}).install({photoKey:key,safeStorage:storage,ipcMain:{handle:(n,fn)=>handlers[n]=fn},
      BrowserWindow:{getAllWindows:()=>[]},trustedShell:()=>true});
    return {profile:(...args)=>handlers['profile-action']({},...args),
      wallpaper:(...args)=>handlers['personal-wallpapers']({},...args)};
  }
  const first=launch();
  await Promise.all([first.profile('edit',{...appearance,photo:image}),first.wallpaper('add',[sample])]);
  const second=launch();
  assert.equal((await second.profile('current')).photo,image);
  assert.equal((await second.wallpaper('read')).photo,image);
  const folder=path.join(repo.directory('Default'),'Wallpapers');
  for (const name of fs.readdirSync(folder)) {
    const bytes=fs.readFileSync(path.join(folder,name));
    assert.ok(!bytes.includes('data:image')&&!bytes.includes('RIFF'));
    assert.equal(bytes.subarray(0,12).toString(),'OOtonPhoto01');
  }
  assert.ok(!repo.portrait('Default').includes(image.slice(23,90)));
});

test('Mac photo records authenticate their profile, purpose and contents, and keep legacy photos readable',async t=>{
  const storage=testKeychain(),keys=temporaryKeys(),legacy=photoCodec(storage),next=photoCodec(storage,keys);
  const encoded=await legacy.savePortrait('Default',image);
  assert.equal((await next.withPortrait({id:'Default'},encoded)).photo,image);
  const folder=scratch(t);
  const old=await wallpaperStore(folder,'Default',legacy)('add',[sample]);
  const collection=wallpaperStore(folder,'Default',next);
  assert.equal((await collection('read')).photo,image);
  await collection('add',[{image:preview,preview}]);
  assert.equal((await collection('select',old.active)).photo,image);
  const data=await next.seal('Default/portrait',image);
  assert.notDeepEqual(data,await next.seal('Default/portrait',image));
  const sameKey=await keys('Default',false);
  const other=photoCodec(storage,async()=>Buffer.from(sameKey));
  await assert.rejects(other.open('Default/wallpapers/index',data),{photoCode:'DAMAGED'});
  await assert.rejects(other.open('c8530cf1-1234-4444-bbbb-111111111111/portrait',data),{photoCode:'DAMAGED'});
  data[data.length-1]^=1;
  await assert.rejects(next.open('Default/portrait',data),{photoCode:'DAMAGED'});
});

test('denied Keychain access does not write plaintext, replace keys or destroy earlier files',async t=>{
  const root=scratch(t), storage=testKeychain(), keys=temporaryKeys();
  const codec=photoCodec(storage,keys);
  const encoded=await codec.savePortrait('Default',image);
  const first=await wallpaperStore(root,'Default',codec)('add',[sample]);
  const blocked=photoCodec(storage,async()=>{throw -25293;});
  assert.equal((await blocked.withPortrait({id:'Default'},encoded)).photoLocked,true);
  await assert.rejects(blocked.savePortrait('Default',image),{photoCode:'KEYCHAIN'});
  await assert.rejects(wallpaperStore(root,'Default',blocked)('add',[sample]),{photoCode:'KEYCHAIN'});
  const empty=scratch(t);
  await assert.rejects(wallpaperStore(empty,'Default',blocked)('add',[sample]),{photoCode:'KEYCHAIN'});
  assert.deepEqual(fs.readdirSync(path.join(empty,'Wallpapers')),[]);
  assert.equal((await wallpaperStore(root,'Default',codec)('read')).active,first.active);
  const missing=photoCodec(storage,temporaryKeys());
  await assert.rejects(missing.open('Default/portrait',Buffer.from(encoded,'base64')),{photoCode:'MISSING_KEY'});
});

test('photo save messages separate Keychain, storage and permission errors without exposing paths',()=>{
  const {publicPhotoError}=require('../electron/personal-photos.cjs');
  const ts=require('typescript'),vm=require('node:vm'),exports={};
  const source=fs.readFileSync(path.join(__dirname,'../src/personalPhotos.ts'),'utf8');
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports});
  for(const [fields,match] of [[{code:'ENOSPC'},/disk space/i],[{code:'EPERM'},/permissions/i],
    [{photoCode:'KEYCHAIN'},/keychain/i],[{photoCode:'MISSING_KEY'},/missing/i],[{photoCode:'DAMAGED'},/verified/i]]){
    const error=publicPhotoError(Object.assign(Error('/private/path/photos'),fields));
    const message=exports.photoError({message:"Error invoking remote method 'profile-action': "+error},'generic');
    assert.match(message,match);
    assert.doesNotMatch(message,/private|path|remote method/);
  }
});

test('Mac key binding serializes concurrent creation, reopens keys and handles access denial',
  {skip:process.platform!=='darwin'},async t=>{
    const root=scratch(t), target=path.join(root,'photo-key-test.node');
    const headers=path.resolve(path.dirname(process.execPath),'../include/node');
    require('node:child_process').execFileSync('xcrun',['clang','-Os','-fobjc-arc','-bundle','-undefined','dynamic_lookup',
      '-DNAPI_VERSION=8','-I',headers,'-framework','Foundation','-framework','Security',
      path.join(__dirname,'photo-key-fixture.m'),'-o',target]);
    const key=require(target);
    await assert.rejects(key('Default',false),e=>e===-25300);
    const [a,b]=await Promise.all([key('Default',true),key('Default',true)]);
    assert.equal(a.length,32);
    assert.ok(a.some(v=>v!==0));
    assert.deepEqual(a,b);
    assert.deepEqual(a,await key('Default',false));
    assert.notDeepEqual(a,await key('c8530cf1-1234-4444-bbbb-111111111111',true));
    await assert.rejects(key('Blocked',true),e=>e===-25293);
    const codec=photoCodec({},key);
    const portrait=await codec.savePortrait('Default',image);
    const save=await wallpaperStore(root,'Default',codec)('add',[sample]);
    const fresh=photoCodec({},key);
    assert.equal((await fresh.withPortrait({id:'Default'},portrait)).photo,image);
    assert.equal((await wallpaperStore(root,'Default',fresh)('read')).photo,save.photo);
  });
