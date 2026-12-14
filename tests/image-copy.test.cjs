const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const {EventEmitter}=require('node:events');
const {watchImageCopy}=require('../electron/image-copy.cjs');

function tab(){
  const guest=new EventEmitter(), copies=[], menus=[], handlers={};
  const owner={isDestroyed:()=>false}, host={isDestroyed:()=>false};
  Object.assign(guest,{
    isDestroyed:()=>false, mainFrame:{isDestroyed:()=>false}, getZoomFactor:()=>1.5,
    ipc:{handle:(channel,fn)=>{handlers[channel]=fn;}},
    copyImageAt:(x,y)=>copies.push([x,y]),
  });
  const Menu={buildFromTemplate:items=>({popup:options=>{
    assert.equal(options.window,owner);
    menus.push(items);
  }})};
  watchImageCopy(guest,host,Menu,{fromWebContents:value=>value===host?owner:null});
  const event={sender:guest,senderFrame:guest.mainFrame};
  return {guest,host,copies,menus,event,copy:handlers['copy-guest-image']};
}

function page(){
  const native=tab(), events=[], handlers={}, timers=new Map();
  class Image {
    isConnected=true; complete=true; naturalWidth=1024; currentSrc='https://images.test/private.jpg';
    rect={left:160,top:-8,right:870,bottom:360};
    getBoundingClientRect(){return this.rect;}
  }
  const image=new Image();
  let target=image;
  const listen=(name,fn)=>{handlers[name]=fn;};
  const doc={addEventListener:listen,hidden:false,elementFromPoint:()=>target};
  const ipcRenderer={
    on:listen, invoke:async(name,...args)=>{
      assert.equal(name,'copy-guest-image');
      return native.copy(native.event,...args);
    }
  };
  const context=vm.createContext({
    require:()=>({ipcRenderer}), process:{isMainFrame:false},
    HTMLImageElement:Image, innerWidth:800,innerHeight:600, performance,
    window:{addEventListener:listen},document:doc,
    setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);},
    emit(channel,data){events.push([channel,data]);}
  });
  vm.runInContext(readFileSync(require.resolve('../electron/guest.cjs'),'utf8'),context);
  vm.runInContext('watchImageCopy(emit)',context);
  return {image,doc,events,handlers,copies:native.copies,
    move(overrides={}){
      handlers.pointermove({isTrusted:true,pointerType:'mouse',clientX:220,clientY:120,
        composedPath:()=>[target,{tagName:'A'}],...overrides});
    },
    flush(){for (const fn of timers.keys())fn();timers.clear();},
    hit(node){target=node;},
    copy(token){return handlers['copy-hovered-image']({},token);}
  };
}

test('hovering a linked image reports clipped bounds only and copies on explicit button click at tab zoom',async()=>{
  const p=page();
  p.move();p.move({clientX:240});
  assert.equal(p.events.length,0);
  p.flush();
  const [channel,info]=p.events[0];
  assert.equal(channel,'image-hover');
  assert.deepEqual({...info},{left:0.2,top:0,right:1,bottom:0.6,token:info.token});
  assert.equal(p.copies.length,0);
  p.handlers.pointerout({isTrusted:true,relatedTarget:null});
  assert.deepEqual(p.events.at(-1),['image-exit',info.token]);
  await p.copy('other-tab');
  assert.equal(p.copies.length,0);
  await p.copy(info.token);
  assert.deepEqual(p.copies,[[360,180]]);
  assert.equal(p.events.at(-1)[1].ok,true);
});

test('short, synthetic, dragging, touch, modified and non-image hovers do not offer copy',()=>{
  const p=page();
  p.move();p.handlers.pointerout({isTrusted:true,relatedTarget:null});p.flush();
  for(const override of [{isTrusted:false},{pointerType:'touch'},{buttons:1},{altKey:true},{metaKey:true}]){
    p.move(override);p.flush();
  }
  p.image.complete=false;p.move();p.flush();
  p.image.complete=true;p.image.rect={left:0,top:0,right:24,bottom:24};p.move();p.flush();
  p.hit({tagName:'DIV'});p.move();p.flush();
  assert.deepEqual(p.events,[]);
});

test('a stale image, new overlay or replaced URL cannot be copied',async()=>{
  for(const change of [p=>p.image.isConnected=false,p=>p.hit({}),p=>p.image.currentSrc='blob:other',
    p=>p.image.naturalWidth=0,p=>p.doc.hidden=true]){
    const p=page();p.move();p.flush();
    change(p);
    await p.copy(p.events[0][1].token);
    assert.deepEqual(p.copies,[]);
    assert.equal(p.events.at(-1)[1].ok,false);
  }
});

test('scroll, resize, navigation, drag, ordinary click and Escape retire the previous target',async()=>{
  for(const name of ['scroll','resize','pagehide','dragstart','pointerdown','keydown']){
    const p=page();p.move();p.flush();
    p.handlers[name]({key:'Escape'});
    assert.deepEqual(p.events.at(-1),['image-hover',null]);
    await p.copy(p.events[0][1].token);
    assert.deepEqual(p.copies,[]);
  }
});

test('only the attached guest main frame can request a finite, in-range image point',()=>{
  const t=tab();
  for(const event of [{sender:{},senderFrame:t.guest.mainFrame},{sender:t.guest,senderFrame:{}},{}])
    assert.equal(t.copy(event,5,5),false);
  for(const n of [-0.1,Infinity,NaN,'88',null,1e20])assert.equal(t.copy(t.event,n,6),false);
  t.host.isDestroyed=()=>true;
  assert.equal(t.copy(t.event,10,10),false);
  assert.deepEqual(t.copies,[]);
});

test('native Copy Image uses context-menu coordinates once without scaling, and skips closed tabs',()=>{
  const t=tab();
  let suppressed=0;
  const open=props=>t.guest.emit('context-menu',{preventDefault(){suppressed++;}},
    {mediaType:'image',hasImageContents:true,x:48,y:30,frame:t.guest.mainFrame,...props});
  open({mediaType:'video'});open({hasImageContents:false});
  assert.equal(suppressed,0);assert.equal(t.menus.length,0);
  open();
  assert.equal(t.menus[0][0].label,'Copy Image');
  assert.equal(t.copies.length,0);
  t.menus[0][0].click();
  open();t.guest.mainFrame={isDestroyed:()=>false};t.menus[1][0].click();
  open();t.guest.isDestroyed=()=>true;t.menus[2][0].click();
  assert.deepEqual(t.copies,[[48,30]]);
});
