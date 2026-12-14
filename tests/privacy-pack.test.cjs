const test=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {transportDecision,cleanURL}=require('../electron/private-navigation.cjs');
const {iconCache,iconSources}=require('../electron/favorite-icons.cjs');
const {bindKeyboard}=require('../electron/shortcuts.cjs');
test('public navigations require TLS and never retry POST, resources or sockets over plaintext',()=>{
  const secure='https://example.org/login';
  assert.deepEqual(transportDecision('http://example.org/login','GET','mainFrame'),{redirectURL:secure});
  assert.equal(transportDecision(secure,'GET','mainFrame'),null);
  for(const [url,method,type] of [
    ['http://example.org/login','POST','mainFrame'],['http://example.org/frame','GET','subFrame'],
    ['http://example.org/form','POST','xhr'],['ws://example.org/','GET','webSocket'],
    ['http://127.example.org/','POST','mainFrame'],['https://user:secret@example.org','GET','mainFrame']]) {
    assert.deepEqual(transportDecision(url,method,type),{cancel:true});
  }
  for(const host of ['localhost','127.0.0.1','[::1]'])assert.equal(transportDecision('http://'+host+'/','POST','mainFrame'),null);
});
test('clean URL removes tracking keys without re-encoding query values or fragments',()=>{
  assert.equal(cleanURL('https://user:pw@example.org/a?x=a%20b&UtM_source=feed&x=a+b&fbclid=1&gclid=2&si=3#chapter'),'https://example.org/a?x=a%20b&x=a+b#chapter');
  assert.equal(cleanURL('file:///private/test'),null);
});
test('Mac shortcuts consume one action per physical press, including both zoom-in keys',()=>{
  const guest=new EventEmitter(),feedback=[];
  bindKeyboard(guest,value=>feedback.push(value),true);
  const strokes=[['=',false],['+',true],['-',false],['0',false],['c',true],['p',true],[',',false],['w',false]];
  for(const [key,shift] of strokes)guest.emit('before-input-event',{preventDefault(){}},{type:'keyDown',key,shift,meta:true});
  assert.deepEqual(feedback,['zoom-in','zoom-in','zoom-out','zoom-reset','copy-clean','pip','settings','close-tab']);
});
test('favorite icons share pending requests, load from the profile cache offline and skip public lookup for local names',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ooton-icons-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  let count=0;
  const bytes=Buffer.from('fixture');
  const decode=()=>({isEmpty:()=>false,getSize:()=>({width:180,height:180}),resize:()=>({toPNG:()=>bytes})});
  const get=iconCache({directory:dir,fetchImage:async(_url,opts)=>{count++;assert.equal(opts.credentials,'omit');return new Response(bytes)},decode});
  const [a,b]=await Promise.all([get('https://example.org/path'),get('https://example.org/other')]);assert.equal(a,b);assert.equal(count,1);
  const cached=iconCache({directory:dir,fetchImage:()=>{throw Error('offline')},decode});
  assert.equal(await cached('https://example.org/'),a);
  assert.match(a,/^data:image\/png;base64,/);
  assert.equal(iconSources('http://127.0.0.1/').some(url=>url.includes('google.com')),false);
  assert.equal(iconSources('https://example.org/').some(url=>url.endsWith('&sz=128')),true);
});
