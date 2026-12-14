const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {generateKeyPairSync,sign}=require('node:crypto');
const release=require('../electron/local-release.cjs');
const {configureLocal,locations,restart}=require('../electron/local-updates.cjs');

function directory(t){
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ooton-updates-')));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
const row={format:1,version:'1.2.10',bundle:release.bundle,platform:'darwin-arm64',size:4,
  sha256:'a'.repeat(64),cdhash:'b'.repeat(40)};
function keys(){
  const pair=generateKeyPairSync('ed25519');
  return {key:pair.publicKey.export({format:'pem',type:'spki'}),signed(value){
    const payload=JSON.stringify(value);
    return JSON.stringify({payload,signature:sign(null,Buffer.from(payload),pair.privateKey).toString('base64')});
  }};
}
test('only newer numeric releases, trusted channel signatures and Mac arm64 records qualify',()=>{
  assert.ok(release.newer('1.2.10','1.2.9'));
  assert.equal(release.newer('1.2.5','1.2.5'),false);
  assert.equal(release.newer('1.2.99','1.3.0'),false);
  for(const v of ['1.2','1.2.3-beta','4.03.2','4.5.1.2'])assert.throws(()=>release.newer(v,'1.0.0'));
  const a=keys(),b=keys(),manifest=a.signed(row);
  assert.deepEqual(release.readManifest(manifest,a.key),row);
  assert.throws(()=>release.readManifest(manifest.replace('1.2.10','9.9.9'),a.key));
  assert.throws(()=>release.readManifest(manifest,b.key));
  for(const bad of [{platform:'win32'},{bundle:'other.app'},{cdhash:'fake'},{size:0},{version:'1.2'}])
    assert.throws(()=>release.readManifest(a.signed({...row,...bad}),a.key));
});
test('truncated, changed and symlinked archive inputs are rejected before extraction and cleaned up',async t=>{
  const dir=directory(t), cache=path.join(dir,'cache'), file=path.join(dir,release.archiveName);
  fs.writeFileSync(file,'bad');
  await assert.rejects(release.stageUpdate(dir,cache,row,'ignored'),/size/);
  fs.writeFileSync(file,'bad!');
  await assert.rejects(release.stageUpdate(dir,cache,row,'ignored'),/signature/);
  fs.renameSync(file,file+'.other');
  fs.symlinkSync(file+'.other',file);
  await assert.rejects(release.stageUpdate(dir,cache,row,'ignored'));
  assert.deepEqual(fs.readdirSync(cache),[]);
  fs.symlinkSync(file+'.other',path.join(dir,release.manifestName));
  await assert.rejects(release.latest(dir,'ignored'));
});
test('only Applications installs can update and the source must stay relative to home',()=>{
  assert.equal(locations('/Users/test','project','/Volumes/OOton/OOton.app/Contents/MacOS/OOton').target,null);
  assert.equal(locations('/Users/test','project','/Applications/OOton.app/Contents/MacOS/OOton').target,'/Applications/OOton.app');
  for(const folder of ['/tmp','../tmp','project/../../tmp'])assert.throws(()=>locations('/Users/test',folder,'/Applications/OOton.app'));
});
function controller(t){
  const root=directory(t),app=new EventEmitter(),target=path.join(root,'Applications/OOton.app');
  fs.mkdirSync(target,{recursive:true});
  const model={latest:row,notices:[],transfers:false,other:false,response:0,quits:0,stages:0,checks:0,swaps:0,launches:0};
  Object.assign(app,{getVersion:()=> '1.2.5',getPath:()=>root,
    quit(){model.quits++;app.emit('will-quit',{preventDefault(){}});},
    relaunch(opts){model.launches++;assert.equal(opts.execPath,path.join(target,'Contents/MacOS/OOton'));}});
  const api=configureLocal({app,config:{folder:'release',publicKey:'key'},exe:path.join(target,'Contents/MacOS/OOton'),
    native:{anotherProfile:()=>model.other,exchange:()=>model.swaps++},
    notify:async info=>{model.notices.push(info);return {response:model.response};},
    broadcast:()=>{},restore:()=>{},hasTransfers:()=>model.transfers,
    services:{latest:async()=>{model.checks++;return model.latest;},stageUpdate:async()=>{
      model.stages++;
      const dir=fs.mkdtempSync(path.join(root,'stage-'));
      fs.mkdirSync(path.join(dir,'OOton.app'));
      return {dir,app:path.join(dir,'OOton.app')};
    }},
    interval(fn,ms){model.tick=fn;assert.equal(ms,900000);return {unref(){}};}
  });
  return {api,model,root};
}
test('local update requires consent, waits for downloads and other profiles, then restarts once',async t=>{
  const {api,model}=controller(t);
  await api.menu();
  assert.equal(model.notices[0].buttons[0],'Later');
  assert.equal(model.stages,0);
  assert.equal((await api.action('state')).phase,'available');
  model.response=1;model.transfers=true;
  await api.action('install');
  assert.equal(model.quits,0);
  model.transfers=false;model.other=true;
  await api.menu();assert.equal(model.stages,0);
  model.other=false;
  await Promise.all([api.menu(),api.menu()]);
  assert.equal(model.stages,1);
  assert.equal(model.swaps,1);
  assert.equal(model.launches,1);
  assert.equal(model.quits,1);
});
test('automatic checks can be disabled, later reminders are deduplicated, and older releases never install',async t=>{
  const {api,model,root}=controller(t);
  await api.action('automatic',false);
  assert.equal(fs.existsSync(path.join(root,'automatic-updates-off')),true);
  await api.start();model.tick();assert.equal(model.checks,0);
  await api.action('automatic',true);
  await new Promise(r=>setImmediate(r));model.tick();
  await new Promise(r=>setImmediate(r));
  assert.equal(model.notices.length,1);
  assert.equal(model.stages,0);
  model.latest={...row,version:'1.2.3'};
  assert.equal((await api.action('check')).phase,'current');
  await assert.rejects(api.action('install-from-path','/tmp/other.app'));
  assert.equal(model.stages,0);
});
test('a vetoed quit leaves the installed app untouched and failed relaunch reverses the swap',()=>{
  for(const veto of [true,false]){
    const app=new EventEmitter();
    let exchanges=0,disposed=0,failures=0,prevented=false;
    app.quit=()=>app.emit('will-quit',{defaultPrevented:veto,preventDefault:()=>prevented=true});
    app.relaunch=()=>{throw Error('failure')};
    restart({app,native:{exchange:()=>exchanges++},staged:{app:'new'},target:'original',blocked:()=>false,
      failed:()=>failures++,dispose:()=>disposed++});
    assert.equal(exchanges,veto?0:2);
    assert.equal(prevented,!veto);
    assert.equal(disposed,1);assert.equal(failures,1);
    assert.equal(app.listenerCount('will-quit'),0);
  }
});
test('native Apple silicon updater exchanges only real bundles and can roll back',
  {skip:process.platform!=='darwin'},t=>{
    const root=directory(t), moduleFile=path.join(root,'swap.node');
    require('node:child_process').execFileSync('xcrun',['clang','-Os','-fobjc-arc','-bundle','-undefined','dynamic_lookup',
      '-DNAPI_VERSION=8','-I',path.resolve(path.dirname(process.execPath),'../include/node'),
      '-framework','AppKit',path.join(__dirname,'../electron/update-swap.m'),'-o',moduleFile]);
    const {exchange}=require(moduleFile);
    const a=path.join(root,'a.app'),b=path.join(root,'b.app'),alias=path.join(root,'alias');
    for(const name of [a,b]){fs.mkdirSync(name);fs.writeFileSync(path.join(name,'version'),name);}
    fs.symlinkSync(b,alias);
    assert.throws(()=>exchange(a,alias));
    exchange(a,b);
    assert.equal(fs.readFileSync(path.join(a,'version'),'utf8'),b);
    exchange(a,b);
    assert.equal(fs.readFileSync(path.join(a,'version'),'utf8'),a);
  });

test('a Finder replacement made while OOton is running stays in place',async t=>{
  const {api,model,root}=controller(t);
  const target=path.join(root,'Applications/OOton.app');
  await api.action('check');
  fs.renameSync(target,target+'.previous');
  fs.mkdirSync(target);
  model.response=1;
  const state=await api.action('install');
  assert.equal(state.phase,'error');
  assert.match(state.message,/installed app changed/);
  assert.equal(model.swaps,0);
  assert.equal(model.quits,0);
});

test('Software Update renders current version, update availability, progress and automatic check preference',()=>{
  const ts=require('typescript'),React=require('react'),vm=require('node:vm');
  const {renderToStaticMarkup}=require('react-dom/server');
  const source=fs.readFileSync(path.join(__dirname,'../src/SoftwareUpdate.tsx'),'utf8');
  const out=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,
    target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}});
  const exports={};
  vm.runInNewContext(out.outputText,{exports,require:k=>k==='./Icons'?{default:()=>null}:require(k)});
  const draw=(phase,automatic=true)=>renderToStaticMarkup(React.createElement(exports.UpdateView,{
    state:{phase,current:'1.2.5',automatic,message:'Local build status',checked:0},run:()=>{}}));
  const current=draw('current');
  assert.match(current,/OOton 1.2.5/);
  assert.match(current,/Check for Updates/);
  assert.doesNotMatch(current,/Restart and Update/);
  assert.match(draw('available'),/Restart and Update/);
  assert.match(draw('checking'),/Checking…/);
  assert.match(draw('installing'),/disabled/);
  assert.match(draw('error',false),/aria-checked="false"/);
});
