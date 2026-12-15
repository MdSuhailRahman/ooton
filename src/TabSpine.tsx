import { useLayoutEffect, useEffect, useRef, useState, type CSSProperties } from 'react'
import Icon from './Icons'
import { internalRoute } from './internalRoutes'
import SiteIcon from './SiteIcon'
import { home, groupColors, type GroupColor, type TabGroup, type BrowserTab } from './session'

// A site-provided color wins. Give otherwise identical new tabs distinct glass.
const sliverTints=['#ff749f','#9490ff','#43d6a2','#dde5f1']
function fallbackTint(tab:BrowserTab) {
  if(tab.tint)return tab.tint
  if(home(tab.url))return '#80b6aa'
  let code=0
  for(const c of new URL(tab.url).hostname)code=(code*31+c.charCodeAt(0))>>>0
  return 'hsl('+code%360+' 43% 63%)'
}

function TabGlass({tab,horizontal,index}:{tab:BrowserTab;horizontal:boolean;index:number}) {
  // Keep the fallback shade attached to the keyed tab when its neighbors move.
  const [shade]=useState(()=>sliverTints[index%sliverTints.length])
  const color=horizontal ? tab.tint||shade : fallbackTint(tab)
  return <span className="spine-color" style={{'--tab-color':color} as CSSProperties} aria-hidden="true">{tab.favicon&&<img alt="" draggable={false} src={tab.favicon} referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true}} key={tab.favicon}/>}</span>
}

type Props = {
  horizontal?:boolean
  tabs:BrowserTab[]; selected:string; splitIds:string[]
  onSelect(id:string):void; onClose(id:string):void; onNew():void
  peek:boolean; onHover(inside:boolean):void
  canReopen():boolean
  onGroup(id:string,group?:TabGroup):void
  onToggleGroup(group:TabGroup):void
  onAction(id:string,action:TabMenuAction):void; onMove(id:string,beside:string,after:boolean):void
}
type PreviewMenu = TabMenuState & {id:string;x:number;y:number}
type Picker={id:string;existing:boolean;x:number;y:number}
const tint=(color:GroupColor)=>({'--group-accent':groupColors[color]} as CSSProperties)

function GroupPicker({picker,groups,choose,dismiss}:{picker:Picker;groups:TabGroup[];choose(group:TabGroup):void;dismiss():void}){
  const ref=useRef<HTMLDivElement>(null)
  const [name,setName]=useState('')
  const [color,setColor]=useState<GroupColor>('Blue')
  const duplicate=groups.some(g=>g.name.toLocaleLowerCase()===name.trim().toLocaleLowerCase())
  useLayoutEffect(()=>{
    const panel=ref.current!
    panel.showPopover()
    const fit=()=>{
      panel.style.left=Math.max(8,Math.min(innerWidth-panel.offsetWidth-8,picker.x-panel.offsetWidth-10))+'px'
      panel.style.top=Math.max(8,Math.min(innerHeight-panel.offsetHeight-8,picker.y-18))+'px'
    }
    fit()
    const resize=new ResizeObserver(fit)
    resize.observe(panel)
    window.addEventListener('resize',fit)
    panel.querySelector<HTMLElement>('input,button:not(:disabled)')?.focus()
    return ()=>{resize.disconnect();window.removeEventListener('resize',fit)}
  },[picker])
  const title=picker.existing?'Add to Existing Group':'New Tab Group'
  return <div ref={ref} popover="auto" role="dialog" aria-label={title} className="tab-context group-picker" style={tint(color)}
    onToggle={e=>{if(e.newState==='closed'&&!ref.current?.matches(':popover-open'))dismiss()}}
    onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();dismiss()}}}>
    <strong>{title}</strong>
    {picker.existing?<div className="group-options">
      {groups.map(g=><button key={g.id} type="button" onClick={()=>choose(g)} style={tint(g.color)}>
        <i className="group-dot"/><span dir="auto">{g.name}</span></button>)}
    </div>:<form onSubmit={e=>{
      e.preventDefault()
      if(name.trim()&&!duplicate)choose({id:crypto.randomUUID(),name:name.trim(),color,collapsed:false})
    }}>
      <input value={name} autoComplete="off" maxLength={40} placeholder="Group name" aria-label="Group name" onChange={e=>setName(e.target.value)}/>
      <div className="group-swatches" role="group" aria-label="Group color">
        {(Object.keys(groupColors) as GroupColor[]).map(c=><button type="button" key={c} aria-label={c} title={c}
          style={tint(c)} aria-pressed={color===c} onClick={()=>setColor(c)}><i className="group-dot">{color===c&&<Icon name="check" size={13}/>}</i></button>)}
      </div>
      {duplicate&&<small role="alert">Choose a different group name.</small>}
      <div className="group-actions"><button type="button" onClick={dismiss}>Cancel</button>
        <button type="submit" disabled={!name.trim()||duplicate}>Create Group</button></div>
    </form>}
  </div>
}

export default function TabSpine({horizontal=false,tabs,selected,splitIds,onSelect,onClose,onNew,onAction,onMove,onGroup,onToggleGroup,canReopen,peek,onHover}:Props) {
  const [picker,setPicker]=useState<Picker>()
  const groups=[...new Map(tabs.flatMap(t=>t.group?[[t.group.id,t.group] as const]:[])).values()]
  const picking=tabs.find(t=>t.id===picker?.id)
  useEffect(()=>{if(picker&&!picking)finishMenu()},[picker,picking])
  const area=useRef<HTMLElement>(null),drag=useRef<string|null>(null),menuOpen=useRef(false)
  const [hovered,setExpanded]=useState(false),[drop,setDrop]=useState<{id:string;after:boolean}>()
  const expanded=horizontal||hovered||peek||!!picker
  const [menuActive,setMenuActive]=useState(false)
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
  useEffect(()=>{
    const current=area.current?.querySelector('[aria-current="page"]')
    const anchor=current?.closest('.spine-group[data-collapsed=true]')?.querySelector('.group-header')??current
    anchor?.scrollIntoView({block:'nearest',inline:'nearest'})
  },[selected,horizontal,tabs.length])
  useEffect(()=>{
    if(!menu)return
    menuEl.current?.showPopover()
    menuEl.current?.querySelector('button')?.focus()
  },[menu])
  const focusTab=(id:string)=>requestAnimationFrame(()=>area.current?.querySelector<HTMLButtonElement>('[data-spine-id="'+CSS.escape(id)+'"] .spine-select')?.focus({preventScroll:true}))
  function finishMenu(){
    menuOpen.current=false;setMenuActive(false);setMenu(undefined);setPicker(undefined)
    if(!area.current?.matches(':hover')&&!area.current?.matches(':focus-within'))setExpanded(false)
  }
  function handle(id:string,action:TabMenuAction,x:number,y:number){
    if(action==='group-new'||action==='group-existing'){
      setMenu(undefined)
      setPicker({id,existing:action==='group-existing',x,y})
      return
    }
    finishMenu()
    if(action==='ungroup')onGroup(id)
    else onAction(id,action)
  }
  async function openMenu(tab:BrowserTab,index:number,x:number,y:number,keyboard=false){
    if(menuOpen.current)return
    const state={grouped:!!tab.group,hasGroups:groups.some(g=>g.id!==tab.group?.id),reopen:canReopen(),up:index>0,down:index<tabs.length-1,unsplit:splitIds.includes(tab.id),canMute:!home(tab.url)&&!internalRoute(tab.url)&&!tab.previewId,muted:!!tab.muted}
    menuOpen.current=true;setMenuActive(true);setExpanded(true)
    if(!window.nativeBrowser){setMenu({...state,id:tab.id,x:Math.max(6,Math.min(innerWidth-222,x)),y:Math.max(6,Math.min(innerHeight-346,y))});return}
    try{
      const action=await window.nativeBrowser.tabMenu({...state,x:Math.round(x),y:Math.round(y)})
      if(action)handle(tab.id,action,x,y)
      else finishMenu()
      if(keyboard&&action!=='close'&&!action?.startsWith('group-'))focusTab(tab.id)
    }catch{finishMenu()}
  }
  function endDrag(){drag.current=null;setDrop(undefined)}
  const choices:[TabMenuAction,string,boolean][] = menu ? [
    ['new','New Tab',true],['reopen','Reopen Closed Tab',menu.reopen],['duplicate','Duplicate Tab',true],
    ['group-new','Add to New Group',true],['group-existing','Add to Existing Group',menu.hasGroups],
    ...(menu.grouped?[['ungroup','Remove from Group',true] as [TabMenuAction,string,boolean]]:[]),['split',menu.unsplit?'Close Split View':'Open in Split View',true],
    ['up','Move Tab Up',menu.up],['down','Move Tab Down',menu.down],...(menu.canMute?[[ 'mute',menu.muted?'Unmute Tab':'Mute Tab',true] as [TabMenuAction,string,boolean]]:[]),['close','Close Tab',true],
  ] : []
  const blocks:{group?:TabGroup;rows:BrowserTab[]}[]=[]
  const indices=new Map<string,number>()
  tabs.forEach((tab,i)=>{
    indices.set(tab.id,i)
    const last=blocks.at(-1)
    if(tab.group&&last?.group?.id===tab.group.id)last.rows.push(tab)
    else blocks.push({group:tab.group,rows:[tab]})
  })
  function row(tab:BrowserTab){
    const index=indices.get(tab.id)!
      const blank=home(tab.url),title=tab.title||(blank?'New Tab':new URL(tab.url).hostname)
      return <div className={'spine-row'+(tab.id===selected?' current':'')+(tab.loading?' loading':'')} key={tab.id} data-spine-id={tab.id}
        data-drop={drop?.id===tab.id?(drop.after?'after':'before'):undefined}
        onTransitionEnd={horizontal?e=>{
          // The full pill can extend past the scrollport even if the sliver fit.
          if(e.target!==e.currentTarget||e.propertyName!=='width')return
          if(tab.id===selected||e.currentTarget.matches(':hover,:has(:focus-visible)'))
            e.currentTarget.scrollIntoView({block:'nearest',inline:'nearest'})
        }:undefined}
        onContextMenu={e=>{e.preventDefault();void openMenu(tab,index,e.clientX,e.clientY)}}
        onDragOver={e=>{
          if(!drag.current||drag.current===tab.id)return
          e.preventDefault();e.dataTransfer.dropEffect='move'
          const b=e.currentTarget.getBoundingClientRect(),after=horizontal?e.clientX>b.left+b.width/2:e.clientY>b.top+b.height/2
          setDrop(old=>old?.id===tab.id&&old.after===after?old:{id:tab.id,after})
        }}
        onDrop={e=>{
          if(!drag.current)return
          e.preventDefault()
          const b=e.currentTarget.getBoundingClientRect()
          onMove(drag.current,tab.id,horizontal?e.clientX>b.left+b.width/2:e.clientY>b.top+b.height/2);endDrag()
        }}>
        <button className="spine-select" draggable={expanded} onDragStart={e=>{drag.current=tab.id;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-deepsearch-tab',tab.id)}} onDragEnd={endDrag}
          aria-current={tab.id===selected?'page':undefined} aria-busy={!!tab.loading} aria-label={'Switch to '+title}
          onAuxClick={e=>{if(e.button===1){e.preventDefault();onClose(tab.id)}}} onClick={()=>onSelect(tab.id)}>
          <TabGlass tab={tab} horizontal={horizontal} index={index}/>
          {expanded&&<><span className="spine-logo">{blank||internalRoute(tab.url)?<span className="lens-mark" aria-hidden="true"/>:<SiteIcon site={{title,url:tab.url,favicon:tab.favicon}} localOnly={false}/>}</span>
          <span className="spine-name">{title}</span></>}
        </button>
        {(tab.playing||tab.muted)&&!blank&&!internalRoute(tab.url)&&<button className="spine-audio" data-muted={!!tab.muted} aria-label={tab.muted?'Unmute tab':'Mute tab'} aria-description={title} title={(tab.muted?'Unmute ':'Mute ')+title} aria-pressed={!!tab.muted} onClick={()=>onAction(tab.id,'mute')}><i/><i/><i/></button>}
        <button className="spine-close" aria-label={'Close '+title} tabIndex={expanded?0:-1} onClick={()=>onClose(tab.id)}><Icon name="stop" size={13}/></button>
      </div>
  }
  return <nav ref={area} data-hold={menuActive||!!drop||undefined} className={'tab-spine chrome-island'+(expanded?' expanded':'')} aria-label="Open tabs"
    onPointerEnter={()=>{onHover(true);setExpanded(true)}} onPointerLeave={e=>{onHover(false);if(e.pointerType==='mouse'&&!drag.current&&!menuOpen.current&&!area.current?.querySelector(':focus-visible'))setExpanded(false)}}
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
      const prevKey=horizontal?'ArrowLeft':'ArrowUp', nextKey=horizontal?'ArrowRight':'ArrowDown'
      if(![prevKey,nextKey,'Home','End'].includes(e.key))return
      e.preventDefault()
      if(id&&e.altKey&&e.key.startsWith('Arrow')){onAction(id,e.key===prevKey?'up':'down');focusTab(id);return}
      const items=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.spine-select,.spine-new,.group-header')).filter(el=>!el.closest('[inert]'))
      const index=items.indexOf(document.activeElement as HTMLButtonElement)
      items[e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key===prevKey?-1:1)+items.length)%items.length]?.focus()
    }}>
    <div className="spine-stack" onWheel={e=>{
      if(horizontal&&!e.ctrlKey&&Math.abs(e.deltaY)>Math.abs(e.deltaX))e.currentTarget.scrollLeft+=e.deltaY
    }}>{blocks.map(({group,rows})=>{
      if(!group)return row(rows[0])
      const current=rows.some(t=>t.id===selected)
      return <div key={group.id} className="spine-group" style={tint(group.color)} data-collapsed={group.collapsed} data-current={current}>
        <button className="group-header" type="button" aria-expanded={!group.collapsed}
          aria-label={group.name+', '+rows.length+(rows.length===1?' tab':' tabs')} title={group.name}
          onClick={()=>onToggleGroup(group)}>
          <i className="group-dot"/><span dir="auto">{group.name}</span><small>{rows.length}</small><Icon name="down" size={13}/>
        </button>
        <div className="group-fold" inert={group.collapsed} aria-hidden={group.collapsed}>
          <div className="group-rows">{rows.map(row)}</div>
        </div>
      </div>
    })}</div>
    <button className="spine-new" aria-label="New tab" onClick={onNew}><Icon name="plus" size={16}/><span>New tab</span></button>
    {picker&&picking&&<GroupPicker picker={picker} groups={picker.existing?groups.filter(g=>g.id!==picking.group?.id):groups}
      dismiss={()=>{finishMenu();focusTab(picker.id)}} choose={g=>{onGroup(picker.id,g);finishMenu();focusTab(picker.id)}}/>}
    {menu&&<div ref={menuEl} className="tab-context spine-menu" role="menu" popover="auto" aria-label="Tab actions" style={{left:menu.x,top:menu.y}} onToggle={e=>{if(e.newState==='closed'&&menuEl.current)finishMenu()}}
      onKeyDown={e=>{
        if(e.key==='Escape')return
        if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
        e.preventDefault();e.stopPropagation()
        const items=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')),index=items.indexOf(document.activeElement as HTMLButtonElement)
        items[e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowUp'?-1:1)+items.length)%items.length]?.focus()
      }}>{choices.map(([action,label,enabled])=><button key={action} disabled={!enabled} role="menuitem" onClick={()=>{handle(menu.id,action,menu.x+180,menu.y)}}>{label}</button>)}</div>}
  </nav>
}
