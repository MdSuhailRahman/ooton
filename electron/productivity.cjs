const path=require('node:path');
const {waitForQuickPeek,extractArticle,videoAction}=require('./productivity-page.cjs');

function evaluate(guest,frame,fn,arg,gesture=false){
  const code='('+fn.toString()+')('+(arg===undefined?'':JSON.stringify(arg))+')';
  if(frame===guest.mainFrame)return guest.executeJavaScriptInIsolatedWorld(1033,[{code}],gesture);
  return frame.executeJavaScript(code,gesture);
}
function webLink(value){try{const u=new URL(value);return (u.protocol==='https:'||u.protocol==='http:')&&!u.username&&!u.password;}catch{return false;}}

function installProductivity({ipcMain,BrowserWindow,ownedGuest,normalGuest}){
  const sessions=new Map();let floating=null;
  const owned=(event,id)=>{const g=ownedGuest(event,id);return g&&!g.isDestroyed()&&normalGuest(g)?g:null;};
  ipcMain.on('pip-close',event=>{if(floating?.win?.webContents===event.sender)void release(floating);});
  ipcMain.on('guest-glance-link',(event,url)=>{
    const entry=sessions.get(event.sender.id);if(entry?.visible&&event.senderFrame===entry.guest.mainFrame&&webLink(url))entry.send({type:'quick-peek',guestId:entry.guest.id,url});
  });
  ipcMain.on('guest-media-update',(event,playing)=>{
    const entry=sessions.get(event.sender.id);if(entry&&event.senderFrame===entry.guest.mainFrame&&typeof playing==='boolean')entry.updateMedia(playing);
  });
  ipcMain.handle('reader-article',async(event,id,url)=>{
    const g=owned(event,id);if(!g||g.getURL()!==url)return null;
    const doc=await evaluate(g,g.mainFrame,extractArticle);
    return !g.isDestroyed()&&g.getURL()===url?doc:null;
  });
  function release(entry){
    entry.revision++;
    const {frame,win,timer}=entry;entry.frame=null;entry.win=null;clearTimeout(timer);
    if(floating===entry)floating=null;
    if(win&&!win.isDestroyed())win.close();
    if(frame&&!frame.detached&&!entry.guest.isDestroyed())return evaluate(entry.guest,frame,videoAction,'release').catch(()=>{});
    return Promise.resolve();
  }
  async function start(entry,revision,manual=false){
    const {guest}=entry;
    const current=()=>entry.revision===revision&&(manual||!entry.visible)&&!guest.isDestroyed();
    if(!current())return;
    const frames=guest.mainFrame.framesInSubtree;
    const matches=await Promise.all(frames.map(async frame=>{
      try{const v=await evaluate(guest,frame,videoAction,'find');return v?{frame,...v}:null;}catch{return null;}
    }));
    const match=matches.filter(Boolean).sort((a,b)=>b.area-a.area)[0];if(!match||!current())return;
    if(floating&&floating!==entry)await release(floating);
    if(!current())return;
    floating=entry;entry.frame=match.frame;
    let mode;
    try{mode=await evaluate(guest,match.frame,videoAction,'enter',true);}catch{mode=null;}
    if(!current())return;
    if(mode==='native')return;
    if(mode!=='window'){entry.frame=null;if(floating===entry)floating=null;return;}
    const image=()=>evaluate(guest,match.frame,videoAction,'frame').catch(()=>null);
    const pixel=await image();if(!current())return;
    if(typeof pixel!=='string'||!pixel.startsWith('data:image/jpeg;base64,')||pixel.length>1000000){await release(entry);return;}
    const ratio=Math.max(.4,Math.min(3,match.width/match.height||16/9)),height=Math.min(320,Math.round(340/ratio));
    const win=new BrowserWindow({title:'OOton Picture in Picture',width:Math.round(height*ratio),height,show:false,frame:false,alwaysOnTop:true,skipTaskbar:true,backgroundColor:'#151615',minWidth:150,minHeight:90,
      webPreferences:{preload:path.join(__dirname,'pip-preload.cjs'),sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
    entry.win=win;win.setAspectRatio(ratio);win.setAlwaysOnTop(true,'floating');
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());
    win.once('closed',()=>{if(entry.win===win){entry.win=null;void release(entry);}});
    try{await win.loadFile(path.join(__dirname,'pip.html'));}catch{if(current())await release(entry);return;}
    if(!current()||win.isDestroyed())return;
    win.webContents.send('pip-frame',pixel);win.showInactive();
    async function paint(){
      if(!current()||win.isDestroyed())return;
      const data=await image();if(!current()||win.isDestroyed())return;
      if(typeof data!=='string'||!data.startsWith('data:image/jpeg;base64,')||data.length>1000000){await release(entry);return;}
      win.webContents.send('pip-frame',data);entry.timer=setTimeout(paint,83);
    }
    entry.timer=setTimeout(paint,83);
  }
  ipcMain.handle('manual-pip',async(event,id)=>{
    const guest=owned(event,id),entry=guest&&sessions.get(id);
    if(!entry)return false;
    if(floating===entry){await release(entry);return true}
    const revision=++entry.revision;
    await start(entry,revision,true);
    return floating===entry;
  });
  ipcMain.on('tab-visibility',(event,id,visible)=>{
    const guest=owned(event,id),entry=guest&&sessions.get(id);if(!entry||typeof visible!=='boolean'||entry.visible===visible)return;
    const wasVisible=entry.visible;entry.visible=visible;
    if(wasVisible===null)return;
    if(visible){void release(entry);return;}
    if(floating===entry)return;
    const revision=++entry.revision;
    entry.queue=entry.queue.catch(()=>{}).then(()=>start(entry,revision)).catch(()=>{if(entry.revision===revision)void release(entry);});
  });
  return function watch(guest,send){
    const id=guest.id;
    const entry={guest,send,visible:null,revision:0,frame:null,win:null,timer:null,queue:Promise.resolve()};sessions.set(guest.id,entry);
    let destroyed=false,mediaRevision=0;
    const documents=new WeakMap();
    function arm(frame){
      const token={};documents.set(frame,token);
      async function next(){
        while(!destroyed&&!frame.detached&&documents.get(frame)===token){
          let link;try{link=await evaluate(guest,frame,waitForQuickPeek);}catch{return;}
          if(!webLink(link)||destroyed||documents.get(frame)!==token)return;
          if(entry.visible)send({type:'quick-peek',guestId:guest.id,url:link});
        }
      }
      void next();
    }
    async function report(){
      const ticket=++mediaRevision;
      try{
        const playing=guest.isCurrentlyAudible()||(await Promise.all(guest.mainFrame.framesInSubtree.map(frame=>evaluate(guest,frame,videoAction,'playing').catch(()=>false)))).some(Boolean);
        if(!destroyed&&ticket===mediaRevision)send({type:'tab-media',guestId:guest.id,playing});
      }catch{/* A guest can be destroyed during a media event. */}
    }
    entry.updateMedia=playing=>{if(playing){mediaRevision++;send({type:'tab-media',guestId:id,playing:true});}else void report();};
    guest.on('dom-ready',report);
    guest.on('frame-created',(_event,{frame})=>{if(frame.parent)frame.on('dom-ready',()=>arm(frame));});
    guest.on('media-started-playing',()=>entry.updateMedia(true));
    for(const name of ['media-paused','audio-state-changed'])guest.on(name,report);
    guest.on('did-start-navigation',(event,_url,inPage,main)=>{if((event.isMainFrame??main)!==false&&!(event.isSameDocument??inPage)){void release(entry);}});
    guest.once('destroyed',()=>{destroyed=true;sessions.delete(id);void release(entry);});
  };
}
module.exports={installProductivity};
