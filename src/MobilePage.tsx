import {useLayoutEffect,useRef,useState} from 'react'
import {Capacitor,registerPlugin,type PluginListenerHandle} from '@capacitor/core'
import {phoneProfile} from './mobileProfile'
import type {PageTab,PagePatch} from './Pages'
import {recordVisit} from './browsingHistory'
type NativeEvent={id:string;action:'focus'|'scroll'|'page'|'error';down?:boolean;url?:string;title?:string;canBack?:boolean;canForward?:boolean}
type GuestPlugin={
  place(arg:{id:string;url:string;profile:string;left:number;top:number;right:number;bottom:number;visible:boolean}):Promise<void>
  control(arg:{id:string;action:'back'|'forward'|'reload'|'close'}):Promise<void>
  passage(arg:{id:string}):Promise<{text:string}>
  addListener(event:'change',fn:(e:NativeEvent)=>void):Promise<PluginListenerHandle>
}
export const android=Capacitor.getPlatform()==='android'
export const phonePages=registerPlugin<GuestPlugin>('PhonePages')
export function phoneScroll(down:boolean){window.dispatchEvent(new CustomEvent('ooton-scroll',{detail:down}))}
export function MobilePage({tab,visible,update,focus}:{tab:PageTab;visible:boolean;update(id:string,patch:PagePatch):void;focus(id:string):void}){
  const slot=useRef<HTMLDivElement>(null)
  const [error,setError]=useState(false)
  const {id,url}=tab
  const last=useRef(url),visited=useRef('')
  useLayoutEffect(()=>{
    if(!android)return
    let disposed=false
    const handler=phonePages.addListener('change',e=>{
      if(disposed||e.id!==id)return
      if(e.action==='focus')focus(id)
      if(e.action==='scroll')phoneScroll(!!e.down)
      if(e.action==='error')setError(true)
      if(e.action==='page'&&e.url?.startsWith('https://')){
        last.current=e.url
        update(id,{url:e.url,title:e.title||new URL(e.url).hostname,canBack:e.canBack,canForward:e.canForward,loading:false})
        if(visited.current!==e.url){visited.current=e.url;recordVisit(e.url,e.title||new URL(e.url).hostname)}
      }
    })
    // Dispose before the next segment mounts, even when it reuses this tab ID.
    const close=()=>{void phonePages.control({id,action:'close'})}
    window.addEventListener('pagehide',close)
    return ()=>{disposed=true;window.removeEventListener('pagehide',close);void handler.then(h=>h.remove());close()}
  },[id,update,focus])
  useLayoutEffect(()=>{
    if(!android)return
    const el=slot.current!
    const sync=()=>{
      const box=el.getBoundingClientRect()
      const covered=!!document.querySelector('dialog[open],.browser-shell:has(.address-form.is-editing)')
      void phonePages.place({id,url:last.current,profile:phoneProfile.id,
        left:box.left/innerWidth,top:box.top/innerHeight,right:box.right/innerWidth,bottom:box.bottom/innerHeight,
        visible:visible&&!covered&&!error&&box.width>0&&box.height>0}).catch(()=>setError(true))
    }
    const ro=new ResizeObserver(sync),mo=new MutationObserver(sync)
    if(el.parentElement)mo.observe(el.parentElement,{attributes:true,attributeFilter:['class']})
    ro.observe(el);mo.observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['open']})
    window.addEventListener('resize',sync)
    sync()
    return ()=>{ro.disconnect();mo.disconnect();window.removeEventListener('resize',sync)}
  },[id,visible,error])
  if(android)return <div ref={slot} className="np-webpage">{error&&<div className="np-error">
    <h2>Page unavailable</h2><p>Check the connection and use an HTTPS address.</p>
    <button onClick={()=>{setError(false);void phonePages.control({id,action:'reload'})}}>Try again</button></div>}</div>
  const preview=url.startsWith('https://') && new URL(url).origin!==location.origin && !/^(www\.)?(google\.com|duckduckgo\.com)$/.test(new URL(url).hostname)
  return <div className="mobile-web">
    <a href={url} target="_blank" rel="noopener noreferrer">Open {new URL(url).hostname} in browser ↗</a>
    {preview?<iframe title={tab.title||'Site preview'} sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer" src={url}/>
      :<p>Open this page in your device browser. You can return to OOton to switch tabs.</p>}
  </div>
}
