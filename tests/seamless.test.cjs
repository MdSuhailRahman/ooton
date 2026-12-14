const test=require('node:test'), assert=require('node:assert/strict'), os=require('node:os'), path=require('node:path'), fs=require('node:fs/promises');
const {EventEmitter}=require('node:events');
const {createVault,loginOrigin}=require('../electron/vault.cjs');
const {installInlineLogins}=require('../electron/inline-logins.cjs');
const {bindKeyboard}=require('../electron/shortcuts.cjs');
test('inline offers isolate guest origins, require a verified save and honor Never across restarts',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ds-inline-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const keyStore={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>'test',encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
  const file=path.join(dir,'test');const vault=createVault(file,keyStore);
  const handlers={}, guest=Object.assign(new EventEmitter(),{id:1,getURL:()=>guest.mainFrame.origin+'/form',isDestroyed:()=>false,mainFrame:{origin:'https://example.org'}});
  const shell={sender:{id:2}},source={sender:guest,senderFrame:guest.mainFrame};let offer,verified=false;
  const watch=installInlineLogins({ipcMain:{handle:(k,v)=>handlers[k]=v,on:(k,v)=>handlers[k]=v},
    webContents:{fromId:()=>({isDestroyed:()=>false,send:(_,v)=>offer=v})},guestOwners:new Map([[1,2]]),
    normalGuest:()=>true,ownedGuest:(e,id)=>e===shell&&id===1?guest:null,vault:()=>vault,
    gate:{authorize:async()=>{if(!verified)throw Error('cancelled');return ()=>{}}},method:()=> 'Touch ID',loginOrigin,randomUUID:require('node:crypto').randomUUID});
  watch(guest);t.after(()=>guest.emit('destroyed'));
  const submit=password=>handlers['inline-submitted'](source,{username:'demo',password});
  const decide=action=>handlers['inline-decision'](shell,1,offer.token,action);
  await submit('first');assert.equal(offer.mode,'save');assert.ok(!JSON.stringify(offer).includes('first'));
  await assert.rejects(()=>decide('save'),/cancelled/);assert.deepEqual(await vault.list(),[]);
  verified=true;await decide('save');
  const matches=await handlers['inline-matches'](shell,1,guest.mainFrame.origin);
  assert.equal(matches.rows[0].username,'demo');assert.equal(matches.rows[0].password,undefined);
  assert.equal(await handlers['inline-matches'](shell,1,'https://other.example'),null);
  offer=null;await submit('first');assert.equal(offer,null);
  await submit('second');assert.equal(offer.mode,'update');await decide('save');
  assert.equal((await vault.get(matches.rows[0].id)).password,'second');
  await submit('third');await decide('never');
  assert.equal(await createVault(file,keyStore).offerMode(guest.mainFrame.origin,'demo','fourth'),null);
  assert.equal((await vault.list()).length,1);
});
test('reopen shortcut fires once and keeps ordinary New Tab separate',()=>{
 const wc=new EventEmitter(),commands=[];bindKeyboard(wc,v=>commands.push(v),true);
 for(const [shift,repeat] of [[true,false],[true,true],[false,false]])wc.emit('before-input-event',{preventDefault(){}},{type:'keyDown',key:'T',meta:true,shift,isAutoRepeat:repeat});
 assert.deepEqual(commands,['reopen-tab','new-tab']);
});
