import {useLayoutEffect,useState} from 'react'
import type {Side} from './railPeek'

type Box=Pick<DOMRect,'left'|'top'|'right'|'bottom'>
type Guest=HTMLElement & {send(channel:string,regions:Regions):Promise<void>}
type Regions=Partial<Record<Side,Box>>
const clear={left:false,right:false,top:false}

// Resting offsets do not move during the hide/reveal transition.
export function actionBox(actions:Pick<HTMLElement,'offsetLeft'|'offsetTop'|'offsetWidth'|'offsetHeight'>,bar:Pick<Box,'left'|'top'>):Box{
  const left=bar.left+actions.offsetLeft,top=bar.top+actions.offsetTop
  return {left,top,right:left+actions.offsetWidth,bottom:top+actions.offsetHeight}
}

// Clip in shell coordinates first. Fractions keep the guest's own zoom and
// the split divider out of the calculation in the isolated preload.
export function projectRail(rail:Box,page:Box):Box|undefined{
  const width=page.right-page.left,height=page.bottom-page.top
  if(width<=0||height<=0)return
  const left=Math.max(0,(rail.left-page.left)/width),right=Math.min(1,(rail.right-page.left)/width)
  const top=Math.max(0,(rail.top-page.top)/height),bottom=Math.min(1,(rail.bottom-page.top)/height)
  if(right>left&&bottom>top)return {left,right,top,bottom}
}

export function useRailOverlap(enabled:boolean,primary:string,secondary?:string,horizontal=false){
  const [covered,setCovered]=useState(clear)
  useLayoutEffect(()=>{
    setCovered(clear)
    if(!enabled)return
    const dock=document.querySelector<HTMLElement>('.rail-island')
    const spine=document.querySelector<HTMLElement>('.tab-spine')
    const actions=document.querySelector<HTMLElement>('.titlebar .title-actions')
    const pages=document.querySelector<HTMLElement>('.np-pages')
    if(!dock||!spine||!actions||!pages)return
    const reports=new Map<Guest,typeof clear>()
    const last=new Map<Guest,string>()
    function merge(){
      const all=Array.from(reports.values())
      const left=all.some(r=>r.left),right=all.some(r=>r.right),top=all.some(r=>r.top)
      setCovered(old=>old.left===left&&old.right===right&&old.top===top?old:{left,right,top})
    }
    function receive(event:Event){
      const e=event as Event & {channel:string;args:unknown[]}
      if(e.channel!=='rail-overlap')return
      const guest=event.currentTarget as Guest
      const hit=e.args?.[0] as Partial<typeof clear>|undefined
      if(!hit||typeof hit.left!=='boolean'||typeof hit.right!=='boolean')return
      reports.set(guest,{left:hit.left,right:hit.right,top:hit.top===true})
      merge()
    }
    function send(guest:Guest,regions:Regions){
      try{guest.send('rail-regions',regions)?.catch(()=>last.delete(guest))}catch{last.delete(guest)}
    }
    function detach(guest:Guest){
      observer.unobserve(guest)
      guest.removeEventListener('ipc-message',receive)
      reports.delete(guest);last.delete(guest)
      if(guest.isConnected)send(guest,{})
    }
    function removed(e:Event){
      const guest=(e as CustomEvent<Guest>).detail
      if(reports.has(guest)){detach(guest);merge()}
    }
    function measure(){
      // The translated/expanded box must never feed back into hit testing.
      const a=dock!.getBoundingClientRect(),b=spine!.getBoundingClientRect()
      const l=parseFloat(getComputedStyle(dock!).left)
      const style=getComputedStyle(spine!)
      const r=innerWidth-parseFloat(style.right)
      const left={left:l,right:l+a.width,top:a.top,bottom:a.bottom}
      const right=horizontal?actionBox(spine!,{left:0,top:0}):{left:r-parseFloat(style.getPropertyValue('--spine-width')),right:r,top:b.top,bottom:b.bottom}
      const top=actionBox(actions!,actions!.parentElement!.getBoundingClientRect())
      const live=Array.from(pages!.querySelectorAll<Guest>('.np-pane:not(.np-background) webview.np-guest'))
      for(const guest of reports.keys())if(!live.includes(guest))detach(guest)
      for(const guest of live){
        if(!reports.has(guest)){
          reports.set(guest,clear);observer.observe(guest)
          guest.addEventListener('ipc-message',receive)
        }
        const box=guest.getBoundingClientRect()
        const regions={left:projectRail(left,box),right:projectRail(right,box),top:projectRail(top,box)}
        const key=JSON.stringify(regions)
        if(last.get(guest)===key)continue
        last.set(guest,key)
        send(guest,regions)
      }
      merge()
    }
    function ready(e:Event){
      last.delete(e.target as Guest)
      measure()
    }
    const observer=new ResizeObserver(measure)
    for(const element of [dock,spine,actions,pages])observer.observe(element)
    pages.addEventListener('ooton-guest-ready',ready)
    pages.addEventListener('ooton-guest-removed',removed)
    window.addEventListener('resize',measure)
    measure()
    return ()=>{
      pages.removeEventListener('ooton-guest-ready',ready)
      pages.removeEventListener('ooton-guest-removed',removed)
      window.removeEventListener('resize',measure)
      for(const guest of reports.keys())detach(guest)
      observer.disconnect()
    }
  },[enabled,primary,secondary,horizontal])
  return enabled?covered:clear
}
