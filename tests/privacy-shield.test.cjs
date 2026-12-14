const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createSiteShield} = require('../electron/privacy-shield.cjs');
const {installSiteMedia} = require('../electron/site-media.cjs');

const url = 'https://meeting.example/call', origin = new URL(url).origin;
function page(shield) {
  const page = Object.assign(new EventEmitter(),{mainFrame:{origin},getURL:()=>url,isDestroyed:()=>false});
  shield.watch(page);
  page.emit('did-navigate',{},url,200);
  return page;
}
function media(shield, page, options={}) {
  const profile = {
    setPermissionCheckHandler(fn){this.check=fn},
    setPermissionRequestHandler(fn){this.request=fn},
    setDisplayMediaRequestHandler(){}
  };
  const devices = installSiteMedia(profile,{normal:true,owner:target=>target===page?{}:null,siteShield:shield,
    confirmDevices:async()=>true,allowDevice:async()=>true,...options});
  const details = {securityOrigin:origin,isMainFrame:true,mediaTypes:['video']};
  return {
    request:(permission='media')=>new Promise(done=>profile.request(page,permission,done,details)),
    status:()=>devices.status(page,url,'video'),
    check:()=>profile.check(page,'media',url,{...details,mediaType:'video'})
  };
}

test('shield counts actual cancellations per committed tab and clears on navigation or failed TLS',()=>{
  const shield=createSiteShield(), a=page(shield), b=page(shield);
  shield.record(a);shield.record(a);shield.record(b);
  a.emit('did-navigate-in-page',{},url+'#topic',true);
  assert.equal(shield.current(a,url).count,2);assert.equal(shield.current(b,url).count,1);
  assert.equal(shield.current(a,'https://other.example'),null);
  a.emit('did-navigate',{},url,200);
  assert.equal(shield.current(a,url).count,0);
  a.emit('did-fail-load',{},-202,'Certificate error',url,true);
  assert.equal(shield.current(a,url),null);
  assert.equal(shield.setBlocked(a,url,'audio',true),false);
  b.mainFrame.origin='null';assert.equal(shield.current(b,url),null);
});

test('explicit blocks are per origin and profile; guest preferences are ephemeral',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ooton-shield-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const profile=createSiteShield(dir), guest=createSiteShield();
  assert.equal(profile.setBlocked(page(profile),url,'video',true),true);
  assert.equal(createSiteShield(dir).denies(origin,'video'),true);
  assert.equal(profile.denies('https://sub.meeting.example','video'),false);
  assert.equal(guest.denies(origin,'video'),false);
  guest.setBlocked(page(guest),url,'audio',true);
  assert.equal(createSiteShield().denies(origin,'audio'),false);
  assert.equal(profile.denies(origin,'audio'),false);
});

test('site permissions report document consent; changing a block invalidates existing and pending grants',async()=>{
  const shield=createSiteShield(), first=page(shield), second=page(shield);
  const devices=media(shield,first);
  assert.equal(devices.status(),'ask');
  assert.equal(await devices.request(),true);
  assert.equal(devices.status(),'allowed-once');
  shield.setBlocked(second,url,'video',true);
  assert.equal(devices.check(),false);
  assert.equal(devices.status(),'blocked');assert.equal(await devices.request(),false);
  shield.setBlocked(second,url,'video',false);
  assert.equal(devices.status(),'ask');assert.equal(devices.check(),false);
  const pending=media(shield,second,{allowDevice:async()=>{
    shield.setBlocked(first,url,'video',true);shield.setBlocked(first,url,'video',false);return true;
  }});
  assert.equal(await pending.request(),false);assert.equal(await pending.request('geolocation'),false);
  assert.equal(media(shield,first,{osBlocked:()=>true}).status(),'system-blocked');
});
