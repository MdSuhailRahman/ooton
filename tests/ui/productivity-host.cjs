// Chrome supplies actual documents, navigation and media. This bridge substitutes Electron's transport.
const {EventEmitter}=require('node:events');
const fs=require('node:fs');
const guestPreload=fs.readFileSync(require.resolve('../../electron/guest.cjs'),'utf8');
const {installProductivity}=require('../../electron/productivity.cjs');
const {bindKeyboard}=require('../../electron/shortcuts.cjs');

async function productivityHost(page,site){
  const events=new Map(),calls=new Map(),guests=new Map(),keyboard=new EventEmitter();
  const metrics={frames:0,closed:0,windows:[],returned:[],muted:[]},owner={};
  const send=message=>{if(!page.isClosed())void page.evaluate(m=>window.shellCommand?.(m),message).catch(()=>{});};
  bindKeyboard(keyboard,send,true);
  class MiniWindow extends EventEmitter {
    constructor(options){super();metrics.windows.push(options);this.dead=false;this.webContents=new EventEmitter();this.webContents.setWindowOpenHandler=()=>{};this.webContents.send=(_channel,pixels)=>{metrics.frames++;metrics.last=pixels;};}
    setAspectRatio(){} setAlwaysOnTop(){} async loadFile(){} showInactive(){} isDestroyed(){return this.dead;}
    close(){if(!this.dead){this.dead=true;metrics.closed++;this.emit('closed');}}
  }
  const watch=installProductivity({ipcMain:{handle:(n,fn)=>calls.set(n,fn),on:(n,fn)=>events.set(n,fn)},BrowserWindow:MiniWindow,ownedGuest:(e,id)=>e===owner?guests.get(id):null,normalGuest:()=>true});
  await page.exposeFunction('keyToMain',data=>keyboard.emit('before-input-event',{preventDefault(){}},data));
  await page.exposeFunction('guestDocument',async(id,partition)=>{
    if(partition==='untitled-peek')return;
    const frame=page.frames().find(f=>f.name()==='guest-'+id);if(!frame)return;
    let guest=guests.get(id);
    if(!guest){
      const main={get detached(){return frame.isDetached()}};main.framesInSubtree=[main];
      guest=Object.assign(new EventEmitter(),{id,mainFrame:main,getURL:()=>frame.url(),isDestroyed:()=>frame.isDetached(),isCurrentlyAudible:()=>false,
        executeJavaScriptInIsolatedWorld:(_world,[{code}])=>frame.evaluate(code)});
      guests.set(id,guest);watch(guest,send);
    }
    await frame.evaluate(`(function(require,process){${guestPreload}})(()=>({ipcRenderer:{on(){},sendToHost:(channel,value)=>{const el=window.frameElement?.parentElement;if(el)el.dispatchEvent(Object.assign(new Event('ipc-message'),{channel,args:[value]}));},send:(channel,value)=>window.testGuestSignal(${id},channel,value)}}),{isMainFrame:true})`);
    guest.emit('dom-ready');
  });
  await page.exposeFunction('testGuestSignal',(id,channel,value)=>{const g=guests.get(id);if(g&&events.has(channel))events.get(channel)({sender:g,senderFrame:g.mainFrame},value);});
  await page.exposeFunction('guestPlayEvent',(id,event)=>guests.get(id)?.emit(event));
  await page.exposeFunction('testRead',(id,url)=>calls.get('reader-article')(owner,id,url));
  await page.exposeFunction('testVisibility',(id,visible)=>{metrics.returned.push([id,visible]);events.get('tab-visibility')(owner,id,visible);});
  await page.exposeFunction('testMuted',(id,muted)=>{metrics.muted.push([id,muted]);});
  await page.addInitScript(base=>{
    if(window!==window.top)return;
    if(!sessionStorage.getItem('seed')){
      localStorage.setItem('untitled.session.v1',JSON.stringify({workspace:'Work',selected:{Work:'lab',Study:'study'},splits:{},tabs:[{id:'lab',workspace:'Work',url:base+'/lesson',title:'Fraction lab',touched:2},{id:'study',workspace:'Study',url:base+'/chapter',title:'Study chapter',touched:1}]}));
      localStorage.setItem('untitled.visits.v1',JSON.stringify([{title:'Library catalogue',url:base+'/catalogue',time:Date.now()}]));sessionStorage.setItem('seed','1');
    }
    window.nativeBrowser={isElectron:true,onCommand:fn=>{window.shellCommand=fn;return ()=>{}},setTheme:async()=>{},setPrivacy:async()=>{},fullscreen:async()=>false,onFullscreen:()=>()=>{},activePageChanged(){},suggest:async()=>[],readArticle:window.testRead,tabVisibility:window.testVisibility,
      news:{cached:async()=>({stories:[]}),refresh:async()=>({stories:[]})},tabMenu:async state=>{window.testTabMenu=state;return 'mute'}};
    const create=document.createElement.bind(document);let sequence=50;
    document.createElement=(name,...opts)=>{
      const el=create(name,...opts);if(name!=='webview')return el;
      const frame=create('iframe'),id=++sequence,original=el.setAttribute.bind(el);frame.name='guest-'+id;frame.style.cssText='display:block;flex:1;width:100%;height:100%;border:0';el.append(frame);
      el.setAttribute=(k,v)=>{original(k,v);if(k==='src')frame.src=v;};
      const url=()=>{try{return frame.contentWindow.location.href}catch{return frame.src}};
      const emit=(name,props)=>el.dispatchEvent(Object.assign(new Event(name),props));
      frame.addEventListener('load',async()=>{
        if(url()==='about:blank'&&el.getAttribute('src')!=='about:blank')return;
        await window.guestDocument(id,el.getAttribute('partition'));
        emit('dom-ready');emit('did-navigate',{url:url(),isMainFrame:true});emit('page-title-updated',{title:el.getTitle()});emit('did-finish-load');emit('did-stop-loading');
        if(el.getAttribute('partition')==='persist:profile-Default'){
          const document=frame.contentDocument;if(!document)return;
          document.addEventListener('playing',()=>window.guestPlayEvent(id,'media-started-playing'),true);
          document.addEventListener('pause',()=>window.guestPlayEvent(id,'media-paused'),true);
        }
      });
      Object.assign(el,{getURL:url,getWebContentsId:()=>id,getTitle:()=>frame.contentDocument?.title||'',canGoBack:()=>false,canGoForward:()=>false,setAudioMuted:v=>{el.dataset.muted=String(v);void window.testMuted(id,v);},capturePage:async()=>({isEmpty:()=>true}),executeJavaScript:async()=>null,loadURL:async url=>{frame.src=url;}});return el;
    };
  },site.url);
  return {metrics,send,dispose(){for(const g of guests.values())g.emit('destroyed');}};
}
module.exports={productivityHost};
