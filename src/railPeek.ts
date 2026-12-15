import {useEffect,useRef,useState} from 'react'

export type Side='left'|'right'|'top'
export function edgeAt(x:number,width:number,y?:number):Side|null {
  if(x<0||x>width)return null
  if(y!==undefined&&y>=0&&y<=16&&x>=width-260)return 'top'
  return x<=16?'left':x>=width-16?'right':null
}

// Don't restart a countdown on every mousemove away from the edge.
export function railTimer(show:(side:Side,open:boolean)=>void){
  const timers:Partial<Record<Side,ReturnType<typeof setTimeout>>>={}
  const active=new Set<Side>()
  function hold(side:Side){
    clearTimeout(timers[side]);delete timers[side]
    if(!active.has(side)){active.add(side);show(side,true)}
  }
  function leave(side:Side){
    if(!active.has(side)||timers[side]!=null)return
    timers[side]=setTimeout(()=>{
      delete timers[side];active.delete(side);show(side,false)
    },350)
  }
  function point(side:Side|null){
    for(const key of ['left','right','top'] as const)if(key===side)hold(key);else leave(key)
  }
  function dispose(){
    for(const side of ['left','right','top'] as const){clearTimeout(timers[side]);delete timers[side]}
    active.clear()
  }
  return {point,hold,leave,dispose,flash(){
    if(active.has('right')&&timers.right==null)return // Still hovered.
    hold('right');leave('right')
  }}
}

export function useRailPeek(profileId?:string,horizontal=false){
  const key='ooton.pinChrome.'+(profileId||'Default')
  const [pinned,setPinned]=useState(()=>{try{return localStorage.getItem(key)==='on'}catch{return false}})
  const [visible,setVisible]=useState({left:false,right:false,top:false})
  const timer=useRef<ReturnType<typeof railTimer>|null>(null)
  if(!timer.current)timer.current=railTimer((side,open)=>setVisible(v=>({...v,[side]:open})))
  const peek=timer.current
  useEffect(()=>{
    const leave=()=>peek.point(null)
    const move=(e:PointerEvent)=>{
      if(e.pointerType==='touch')return
      const rail=e.target instanceof Element?e.target.closest('.rail-island,.tab-spine,.title-actions'):null
      const side=edgeAt(e.clientX,innerWidth,e.clientY)
      const strip=horizontal && e.clientY<=16 && e.clientX>=70 && side!=='top'
      peek.point(rail?rail.classList.contains('title-actions')?'top':rail.classList.contains('tab-spine')?'right':'left':strip?'right':horizontal&&side==='right'?null:side)
    }
    const sync=(e:StorageEvent)=>{if(e.key===key)setPinned(e.newValue==='on')}
    window.addEventListener('pointermove',move,true)
    window.addEventListener('blur',leave)
    window.addEventListener('storage',sync)
    document.documentElement.addEventListener('pointerleave',leave)
    return ()=>{
      window.removeEventListener('pointermove',move,true)
      window.removeEventListener('blur',leave)
      window.removeEventListener('storage',sync)
      document.documentElement.removeEventListener('pointerleave',leave)
      peek.dispose()
    }
  },[key,peek,horizontal])
  function toggle(){
    try{localStorage.setItem(key,pinned?'off':'on')}catch{/* The toggle still works in memory. */}
    setPinned(!pinned)
  }
  return {pinned,toggle,visible,peek}
}
