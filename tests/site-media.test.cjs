const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {installSiteMedia}=require('../electron/site-media.cjs');

function fixture(overrides={},normal=true){
  const origin='https://meeting.example';
  const page=Object.assign(new EventEmitter(),{mainFrame:{origin},getURL:()=>origin+'/room',isDestroyed:()=>false});
  const profile={
    setPermissionCheckHandler(fn){this.check=fn},
    setPermissionRequestHandler(fn){this.request=fn},
    setDisplayMediaRequestHandler(fn,opts){this.share=fn;this.systemPicker=opts.useSystemPicker}
  };
  const calls=[];
  installSiteMedia(profile,{normal,owner:p=>p===page?{}:null,pageFor:()=>page,
    confirmDevices:async(_owner,_origin,devices)=>{calls.push(devices);return true},
    allowDevice:async()=>true,chooseDisplay:async()=>({id:'window:chosen'}),...overrides});
  const details={isMainFrame:true,requestingUrl:origin+'/room',securityOrigin:origin,mediaTypes:['video']};
  const request=(changes={},permission='media')=>new Promise(resolve=>profile.request(page,permission,resolve,{...details,...changes}));
  const check=type=>profile.check(page,'media',origin,{isMainFrame:true,mediaType:type});
  const share=(changes={})=>new Promise(resolve=>profile.share({frame:page.mainFrame,userGesture:true,securityOrigin:origin,videoRequested:true,...changes},resolve));
  return {page,request,check,share,profile,calls};
}

test('camera and microphone require per-document, per-device consent',async()=>{
  const f=fixture();
  assert.equal(f.check('video'),false);
  assert.equal(await f.request(),true);
  assert.equal(f.check('video'),true);
  assert.equal(f.check('audio'),false);
  assert.equal(await f.request({mediaTypes:['video','audio']}),true);
  assert.deepEqual(f.calls,[['video'],['audio']]);
  f.page.emit('did-start-navigation',{isMainFrame:true,isSameDocument:true});
  assert.equal(f.check('audio'),true);
  f.page.emit('did-start-navigation',{isMainFrame:true,isSameDocument:false});
  assert.equal(f.check('video'),false);
  assert.equal(f.check('audio'),false);
});

test('site refusal, OS refusal, subframes, changed pages and previews receive no camera grant',async()=>{
  for(const overrides of [{confirmDevices:async()=>false},{allowDevice:async()=>false}]){
    const f=fixture(overrides);assert.equal(await f.request(),false);assert.equal(f.check('video'),false);
  }
  const f=fixture({allowDevice:async()=>{f.page.emit('did-start-navigation',{isMainFrame:true,isSameDocument:false});return true}});
  assert.equal(await f.request(),false);
  assert.equal(await f.request({isMainFrame:false}),false);
  assert.equal(await f.request({securityOrigin:'https://different.example'}),false);
  assert.equal(await f.request({mediaTypes:[]}),false);
  const peek=fixture({},false);
  assert.equal(await peek.request(),false);assert.equal(await peek.share(),null);
  assert.equal(peek.profile.systemPicker,false);
});

test('screen sharing uses the system chooser or the explicitly selected fallback source',async()=>{
  const f=fixture();
  assert.equal(f.profile.systemPicker,true);
  assert.equal(await f.request({},'display-capture'),true);
  assert.equal(await f.request({isMainFrame:false},'display-capture'),false);
  assert.deepEqual(await f.share(),{video:{id:'window:chosen'}});
  assert.equal(await f.share({userGesture:false}),null);
  assert.equal(await f.share({frame:null}),null);
  assert.equal(await fixture({chooseDisplay:async()=>null}).share(),null);
});
