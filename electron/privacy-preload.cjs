const {ipcRenderer,contextBridge}=require('electron');

// This isolated preload is registered only in the browsing partitions.
function protectReadouts(seed) {
  const noise=(x,y)=>{
    let n=Math.imul((x|0)^seed,0x45d9f3b)^Math.imul(y|0,0x119de1f3);
    n=Math.imul(n^(n>>>16),0x45d9f3b);
    return (n^(n>>>16))>>>0;
  };
  function wrap(proto,key,call) {
    if (!proto) return;
    const descriptor=Object.getOwnPropertyDescriptor(proto,key);
    if (typeof descriptor?.value!=='function' || !descriptor.configurable) return;
    const original=descriptor.value;
    Object.defineProperty(proto,key,{...descriptor,value:function(...args){return call(this,original,args)}});
  }
  function perturb(image,x,y) {
    if (!(image.data instanceof Uint8ClampedArray)) return image;
    const a=image.data;
    for(let row=0;row<image.height;row++){
      const first=((noise(0,row+y)%61-x)%61+61)%61;
      for(let col=first;col<image.width;col+=61){
        const i=(row*image.width+col)*4, n=noise(col+x,row+y);
        if(a[i+3]){const j=i+n%3;a[j]=(a[j]&254)|(n>>>31)}
      }
    }
    return image;
  }
  const ctx=globalThis.CanvasRenderingContext2D?.prototype;
  const read=ctx?.getImageData;
  wrap(ctx,'getImageData',(self,fn,args)=>{
    const image=Reflect.apply(fn,self,args);
    return perturb(image,Math.trunc(args[0])+Math.min(0,Math.trunc(args[2])),Math.trunc(args[1])+Math.min(0,Math.trunc(args[3])));
  });
  for (const method of ['toDataURL','toBlob']) wrap(globalThis.HTMLCanvasElement?.prototype,method,(self,fn,args)=>{
    if(!self.width||!self.height||!read)return Reflect.apply(fn,self,args);
    const copy=document.createElement('canvas');
    copy.width=self.width;copy.height=self.height;
    const c=copy.getContext('2d',{willReadFrequently:true});
    c.drawImage(self,0,0);
    const data=Reflect.apply(read,c,[0,0,copy.width,copy.height]);
    c.putImageData(perturb(data,0,0),0,0);
    return Reflect.apply(fn,copy,args);
  });
  for(const name of ['getFloatFrequencyData','getFloatTimeDomainData','getByteFrequencyData','getByteTimeDomainData']){
    wrap(globalThis.AnalyserNode?.prototype,name,(self,fn,args)=>{
      const result=Reflect.apply(fn,self,args), output=args[0];
      const limit=Math.min(output.length,name.includes('Frequency')?self.frequencyBinCount:self.fftSize);
      for(let i=noise(8,0)%19;i<limit;i+=19)if(output[i]&&Number.isFinite(output[i])){
        if(name.startsWith('getFloat'))output[i]*=1+(noise(i,8)%2?1:-1)*1e-6;
        else output[i]=(output[i]&254)|(noise(i,8)>>>31);
      }
      return result;
    });
  }
  // Perturb a completed offline render once. Live playback buffers keep their native identity.
  wrap(globalThis.OfflineAudioContext?.prototype,'startRendering',(self,fn,args)=>{
    const changed=new WeakSet();
    function apply(buffer){
      if(buffer && !changed.has(buffer)){
        changed.add(buffer);
        for(let c=0;c<buffer.numberOfChannels;c++){
          const channel=buffer.getChannelData(c);
          for(let i=noise(c,3)%43;i<channel.length;i+=43)channel[i]*=1+(noise(i,c)%2?1:-1)*1e-6;
        }
      }
      return buffer;
    }
    const promise=Reflect.apply(fn,self,args);
    self.addEventListener('complete',e=>apply(e.renderedBuffer),{once:true});
    return promise.then(apply);
  });
  for(const api of [globalThis.WebGLRenderingContext,globalThis.WebGL2RenderingContext]){
    wrap(api?.prototype,'getParameter',(self,fn,args)=>{
      const result=Reflect.apply(fn,self,args);
      if(typeof result==='string' && args[0]===37445)return 'WebGL';
      if(typeof result==='string' && args[0]===37446)return 'WebGL Renderer';
      return result;
    });
  }
}

function watchConsent(enabled, report) {
  const selectors=['#onetrust-banner-sdk #onetrust-reject-all-handler',
    '#CybotCookiebotDialog #CybotCookiebotDialogBodyButtonDecline',
    '#didomi-host #didomi-notice-disagree-button',
    '.osano-cm-dialog .osano-cm-denyAll','#usercentrics-root [data-testid="uc-deny-all-button"]'];
  const seen=new WeakSet();
  let observer,timer;
  function scan(){
    timer=undefined;
    if(!enabled||document.hidden)return;
    const roots=[document];
    const uc=document.querySelector('#usercentrics-root')?.shadowRoot;
    if(uc)roots.push(uc);
    for(const root of roots){
      const b=root===document?root.querySelector(selectors.join(',')):root.querySelector('[data-testid="uc-deny-all-button"]');
      if(!(b instanceof HTMLButtonElement) || b.disabled || !b.getClientRects().length || seen.has(b))continue;
      seen.add(b); b.click();report();return;
    }
  }
  const schedule=()=>{if(enabled&&!document.hidden&&timer===undefined)timer=setTimeout(scan,180)};
  function configure(value){
    enabled=value;observer?.disconnect();clearTimeout(timer);timer=undefined;
    if(!enabled||!document.documentElement||document.hidden)return;
    observer??=new MutationObserver(schedule);
    observer.observe(document.documentElement,{childList:true,subtree:true});
    schedule();
  }
  document.addEventListener('DOMContentLoaded',()=>configure(enabled),{once:true});
  document.addEventListener('visibilitychange',()=>configure(enabled));
  window.addEventListener('pagehide',()=>{observer?.disconnect();clearTimeout(timer);timer=undefined});
  window.addEventListener('pageshow',()=>configure(enabled));
  configure(enabled);return configure;
}
if (/^https?:$/.test(location.protocol)){
  const prefs=ipcRenderer.sendSync('page-privacy-config',location.origin);
  if (prefs?.fingerprint) contextBridge.executeInMainWorld({func:protectReadouts,args:[prefs.seed]});
  if (prefs && process.isMainFrame){
    const set=watchConsent(prefs.rejectCookies,()=>ipcRenderer.send('page-cookie-rejected',location.href));
    ipcRenderer.on('cookie-protection',(_event,value)=>set(value===true));
  }
}
