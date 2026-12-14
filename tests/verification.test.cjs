const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createGate}=require('../electron/verification.cjs');
const {createDeviceVerifier}=require('../electron/device-auth.cjs');
const {installAccountChooser,webAuthnGroup}=require('../electron/passkeys.cjs');
const {createDownloads}=require('../electron/downloads.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');

test('vault is locked on startup, sensitive actions reauthenticate, and locks revoke pending grants',async()=>{
  let accept;const seen=[];
  const gate=createGate({verify:async action=>{seen.push(action);if(action==='copy')await new Promise(r=>accept=r)}});
  await assert.rejects(gate.authorize(7,'list',false),/Unlock/);
  const grant=await gate.authorize(7,'unlock',true);
  (await gate.authorize(7,'list',false))();
  (await gate.authorize(7,'reveal',true))();
  const pending=gate.authorize(7,'copy',true);
  await assert.rejects(gate.authorize(7,'fill',true),/current verification/);
  await assert.rejects(gate.authorize(8,'list',false),/Unlock/);
  gate.lock(7);accept();await assert.rejects(pending,/locked/);assert.throws(grant,/locked/);
  assert.deepEqual(seen,['unlock','reveal','copy']);
});
test('vault expires even while open and cancelled Touch ID never falls through to device password',async()=>{
  let fallback=0;
  const dev=createDeviceVerifier({platform:'darwin',preferences:{canPromptTouchID:()=>true,promptTouchID:async()=>{throw Error('cancel')}},exists:()=>true,helper:()=>'/fixture',run:async()=>{fallback++}});
  await assert.rejects(dev.verify('fill'),/cancelled/);assert.equal(fallback,0);
  const fallbackDev=createDeviceVerifier({platform:'darwin',preferences:{canPromptTouchID:()=>false},exists:()=>true,helper:()=>'/fixture',run:async(f,r)=>{assert.equal(f,'/fixture');assert.match(r,/unlock/);fallback++}});
  const gate=createGate({verify:fallbackDev.verify,ttl:15});
  await gate.authorize(1,'unlock',true);await new Promise(r=>setTimeout(r,30));assert.equal(gate.active(1),false);assert.equal(fallback,1);
});
test('passkey chooser respects RP, owner and cancellation, and records only a public reference',async()=>{
  assert.equal(webAuthnGroup('AB12345678'),'AB12345678.local.deepsearch.browser.webauthn');
  assert.throws(()=>webAuthnGroup('bad'));
  let index=0,owner=9;const refs=[],profile=new EventEmitter();
  installAccountChooser(profile,{ownerFor:()=>owner,choose:async()=>index,remember:r=>refs.push(r)});
  const frame={origin:'https://login.example.com'}, d={frame,relyingPartyId:'example.com',accounts:[{name:'demo',credentialId:'public-id'}]};
  const emit=()=>new Promise(resolve=>profile.emit('select-webauthn-account',{preventDefault(){}},d,resolve));
  assert.equal(await emit(),'public-id');assert.equal(refs.length,1);assert.match(refs[0].id,/^pk-[a-f0-9]{64}$/);assert.equal(refs[0].credentialId,undefined);
  index=-1;assert.equal(await emit(),undefined);index=0;frame.origin='https://other.example.org';assert.equal(await emit(),undefined);
  frame.origin='https://login.example.com';owner=0;assert.equal(await emit(),undefined);assert.equal(refs.length,1);
});
test('Downloads opens completed files for their owner and Clear List retains active transfers and actual files',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ds-files-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'fixture.txt');fs.writeFileSync(file,'data');const opened=[];
  const service=createDownloads({notify(){},openFile:async f=>{opened.push(f);return ''}});
  const item=()=>Object.assign(new EventEmitter(),{getSavePath:()=>file,getURL:()=>'https://files.example.test/a',getFilename:()=> 'fixture.txt',isPaused:()=>false,getTotalBytes:()=>4,getReceivedBytes:()=>4,getCurrentBytesPerSecond:()=>30,getState:()=>'progressing'});
  const a=item();service.track(1,a);const id=service.list(1).items[0].id;assert.equal(await service.open(1,id),false);
  a.emit('done',{},'completed');service.track(1,item());assert.equal(await service.open(2,id),false);assert.equal(await service.open(1,id),true);
  assert.deepEqual(opened,[file]);service.clear(1);assert.equal(service.list(1).items.length,1);assert.equal(service.list(1).items[0].domain,'files.example.test');assert.ok(fs.existsSync(file));assert.equal(await service.open(1,id),false);
});
