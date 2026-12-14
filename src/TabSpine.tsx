import { useEffect, useRef, useState, type CSSProperties } from 'react'
import Icon from './Icons'
import { internalRoute } from './internalRoutes'
import SiteIcon from './SiteIcon'
import { home, type BrowserTab } from './session'

function fallbackTint(tab:BrowserTab) {
  if(tab.tint)return tab.tint
  if(home(tab.url))return '#80b6aa'
  let code=0
  for(const c of new URL(tab.url).hostname)code=(code*31+c.charCodeAt(0))>>>0
  return 'hsl('+code%360+' 43% 63%)'
}

type Props = {
  tabs:BrowserTab[]; selected:string; splitIds:string[]
  onSelect(id:string):void; onClose(id:string):void; onNew():void
  onAction(id:string,action:TabMenuAction):void; onMove(id:string,beside:string,after:boolean):void
}
type PreviewMenu = TabMenuState & {id:string;x:number;y:number}
export default function TabSpine({tabs,selected,splitIds,onSelect,onClose,onNew,onAction,onMove}:Props) {
  const area=useRef<HTMLElement>(null),drag=useRef<string|null>(null),menuOpen=useRef(false)
  const [expanded,setExpanded]=useState(false),[drop,setDrop]=useState<{id:string;after:boolean}>()
  const [menu,setMenu]=useState<PreviewMenu>()
  const menuEl=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(!expanded)return
    // Removing the hovered close button can detach the original pointer target
    // before its leave event bubbles. The next entry outside ends hover as well.
    const outside=(event:PointerEvent)=>{
      const rail=area.current
      if(event.pointerType==='mouse' && rail && event.target instanceof Node && !rail.contains(event.target)
        && !drag.current && !menuOpen.current && !rail.querySelector(':focus-visible'))setExpanded(false)
    }
    document.addEventListener('pointerover',outside,true)
    return ()=>document.removeEventListener('pointerover',outside,true)
  },[expanded])
  useEffect(()=>{area.current?.querySelector('[aria-current="page"]')?.scrollIntoView({block:'nearest',inline:'nearest'})},[selected])
  useEffect(()=>{
    if(!menu)return
    menuEl.current?.showPopover()
    menuEl.current?.querySelector('button')?.focus()
  },[menu])
  const focusTab=(id:string)=>requestAnimationFrame(()=>area.current?.querySelector<HTMLButtonElement>('[data-spine-id="'+CSS.escape(id)+'"] .spine-select')?.focus({preventScroll:true}))
  function finishMenu(){
    menuOpen.current=false;setMenu(undefined)
    if(!area.current?.matches(':hover')&&!area.current?.matches(':focus-within'))setExpanded(false)
  }
  async function openMenu(tab:BrowserTab,index:number,x:number,y:number,keyboard=false){
    if(menuOpen.current)return
    const state={up:index>0,down:index<tabs.length-1,unsplit:splitIds.includes(tab.id),canMute:!home(tab.url)&&!internalRoute(tab.url)&&!tab.previewId,muted:!!tab.muted}
    menuOpen.current=true;setExpanded(true)
    if(!window.nativeBrowser){setMenu({...state,id:tab.id,x:Math.max(6,Math.min(innerWidth-186,x)),y:Math.max(6,Math.min(innerHeight-218,y))});return}
    try{
      const action=await window.nativeBrowser.tabMenu({...state,x:Math.round(x),y:Math.round(y)})
      if(action)onAction(tab.id,action)
      if(keyboard&&action!=='close')focusTab(tab.id)
    }finally{finishMenu()}
  }
  function endDrag(){drag.current=null;setDrop(undefined)}
  const choices:[TabMenuAction,string,boolean][] = menu ? [
    ['new','New Tab',true],['duplicate','Duplicate Tab',true],['split',menu.unsplit?'Close Split View':'Open in Split View',true],
    ['up','Move Tab Up',menu.up],['down','Move Tab Down',menu.down],...(menu.canMute?[[ 'mute',menu.muted?'Unmute Tab':'Mute Tab',true] as [TabMenuAction,string,boolean]]:[]),['close','Close Tab',true],
  ] : []
  return <nav ref={area} className={'tab-spine chrome-island'+(expanded?' expanded':'')} aria-label="Open tabs"
    onPointerEnter={()=>setExpanded(true)} onPointerLeave={e=>{if(e.pointerType==='mouse'&&!drag.current&&!menuOpen.current&&!area.current?.querySelector(':focus-visible'))setExpanded(false)}}
    onFocus={e=>{if(e.target.matches(':focus-visible'))setExpanded(true)}} onBlur={e=>{if(!menuOpen.current&&!e.currentTarget.contains(e.relatedTarget)&&!e.currentTarget.matches(':hover'))setExpanded(false)}}
    onKeyDown={e=>{
      if(menuOpen.current)return
      if(e.key==='Escape'){setExpanded(false);(document.activeElement as HTMLElement)?.blur();return}
      const row=(e.target as HTMLElement).closest<HTMLElement>('[data-spine-id]'),id=row?.dataset.spineId
      if(id&&(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))){
        const index=tabs.findIndex(t=>t.id===id),bounds=row!.getBoundingClientRect()
        if(index>=0){e.preventDefault();void openMenu(tabs[index],index,bounds.left+8,bounds.bottom,true)}
        return
      }
      if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return
      e.preventDefault()
      if(id&&e.altKey&&e.key.startsWith('Arrow')){onAction(id,e.key==='ArrowUp'?'up':'down');focusTab(id);return}
      const items=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.spine-select,.spine-new'))
      const index=items.indexOf(document.activeElement as HTMLButtonElement)
      items[e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowUp'?-1:1)+items.length)%items.length]?.focus()
    }}>
    <div className="spine-stack">{tabs.map((tab,index)=>{
      const blank=home(tab.url),title=tab.title||(blank?'New Tab':new URL(tab.url).hostname)
      return <div className={'spine-row'+(tab.id===selected?' current':'')+(tab.loading?' loading':'')} key={tab.id} data-spine-id={tab.id}
        data-drop={drop?.id===tab.id?(drop.after?'after':'before'):undefined} style={{'--tab-color':fallbackTint(tab)} as CSSProperties}
        onContextMenu={e=>{e.preventDefault();void openMenu(tab,index,e.clientX,e.clientY)}}
        onDragOver={e=>{
          if(!drag.current||drag.current===tab.id)return
          e.preventDefault();e.dataTransfer.dropEffect='move'
          const b=e.currentTarget.getBoundingClientRect(),after=e.clientY>b.top+b.height/2
          setDrop(old=>old?.id===tab.id&&old.after===after?old:{id:tab.id,after})
        }}
        onDrop={e=>{
          if(!drag.current)return
          e.preventDefault()
          const b=e.currentTarget.getBoundingClientRect()
          onMove(drag.current,tab.id,e.clientY>b.top+b.height/2);endDrag()
        }}>
        <button className="spine-select" draggable={expanded} onDragStart={e=>{drag.current=tab.id;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-deepsearch-tab',tab.id)}} onDragEnd={endDrag}
          aria-current={tab.id===selected?'page':undefined} aria-busy={!!tab.loading} aria-label={'Switch to '+title}
          onAuxClick={e=>{if(e.button===1){e.preventDefault();onClose(tab.id)}}} onClick={()=>onSelect(tab.id)}>
          <span className="spine-color" aria-hidden="true">{tab.favicon&&<img alt="" draggable={false} src={tab.favicon} referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true}} key={tab.favicon}/>}</span>
          {expanded&&<><span className="spine-logo">{blank||internalRoute(tab.url)?<span className="lens-mark" aria-hidden="true"/>:<SiteIcon site={{title,url:tab.url,favicon:tab.favicon}} localOnly={false}/>}</span>
          <span className="spine-name">{title}</span></>}
        </button>
        {(tab.playing||tab.muted)&&!blank&&!internalRoute(tab.url)&&<button className="spine-audio" data-muted={!!tab.muted} aria-label={tab.muted?'Unmute tab':'Mute tab'} aria-description={title} title={(tab.muted?'Unmute ':'Mute ')+title} aria-pressed={!!tab.muted} onClick={()=>onAction(tab.id,'mute')}><i/><i/><i/></button>}
        <button className="spine-close" aria-label={'Close '+title} tabIndex={expanded?0:-1} onClick={()=>onClose(tab.id)}><Icon name="stop" size={13}/></button>
      </div>
    })}</div>
    <button className="spine-new" aria-label="New tab" onClick={onNew}><Icon name="plus" size={16}/><span>New tab</span></button>
    {menu&&<div ref={menuEl} className="tab-context" role="menu" popover="auto" aria-label="Tab actions" style={{left:menu.x,top:menu.y}} onToggle={e=>{if(e.newState==='closed')finishMenu()}}
      onKeyDown={e=>{
        if(e.key==='Escape')return
        if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
        e.preventDefault();e.stopPropagation()
        const items=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')),index=items.indexOf(document.activeElement as HTMLButtonElement)
        items[e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowUp'?-1:1)+items.length)%items.length]?.focus()
      }}>{choices.map(([action,label,enabled])=><button key={action} disabled={!enabled} role="menuitem" onClick={()=>{menuEl.current?.hidePopover();onAction(menu.id,action)}}>{label}</button>)}</div>}
  </nav>
}
