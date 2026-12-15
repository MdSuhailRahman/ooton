import {useEffect,useRef,useState,type CSSProperties} from 'react'
import {groupColors,type BrowserTab,type TabGroup,type GroupColor} from './session'
import {internalRoute,internalTitles,type InternalRoute} from './internalRoutes'
import Icon,{type Glyph} from './Icons'
import SiteIcon from './SiteIcon'

const destinations:[InternalRoute,Glyph][]=[['history','history'],['passwords','key'],['downloads','download'],['settings','settings']]
type Props={tabs:BrowserTab[];selected:string;choose(id:string):void;closeTab(id:string):void;newTab():void;dismiss():void;
  openPage(route:InternalRoute):void;tools():void;favorites():void;utilities():void;reopen():void;canReopen:boolean;
  groupTab(id:string,group?:TabGroup):void;backdrop?:string}

function Card({tab,active,choose,edit,close,backdrop}:{tab:BrowserTab;active:boolean;choose():void;edit():void;close():void;backdrop?:string}){
  const route=internalRoute(tab.url),web=/^https?:/.test(tab.url)
  const title=route?internalTitles[route]:tab.title||(web?new URL(tab.url).host:'New Tab')
  const press=useRef<{x:number;y:number;id:number}|undefined>(undefined),swiped=useRef(false)
  return <div className="phone-card" data-active={active||undefined}
    style={{'--group-accent':tab.group?groupColors[tab.group.color]:'var(--focus-ring)'} as CSSProperties}
    onPointerDown={e=>{
      if(!e.isPrimary||e.button!==0)return
      press.current={id:e.pointerId,x:e.clientX,y:e.clientY};swiped.current=false
      ;(e.target as Element).setPointerCapture(e.pointerId)
    }} onPointerMove={e=>{
      const p=press.current
      if(!p||p.id!==e.pointerId)return
      const dx=e.clientX-p.x,dy=e.clientY-p.y
      if(!swiped.current&&(Math.abs(dx)<10||Math.abs(dy)>Math.abs(dx)))return
      swiped.current=true
      e.currentTarget.style.transform='translateX('+dx+'px)'
      e.currentTarget.style.opacity=String(Math.max(.25,1-Math.abs(dx)/e.currentTarget.clientWidth))
    }} onClickCapture={e=>{if(swiped.current&&e.detail){e.stopPropagation();e.preventDefault()}}}
    onPointerCancel={e=>{press.current=undefined;e.currentTarget.style.transform='';e.currentTarget.style.opacity=''}}
    onPointerUp={e=>{
      const p=press.current;press.current=undefined
      e.currentTarget.style.transform='';e.currentTarget.style.opacity=''
      if(p&&swiped.current&&Math.abs(e.clientX-p.x)>=Math.max(58,e.currentTarget.clientWidth*.35))close()
    }}>
    <button className="phone-select" onClick={choose} aria-label={'Switch to '+title} aria-current={active?'page':undefined}>
      <span className="phone-card-image" style={!web&&!route&&backdrop?{backgroundImage:'url("'+backdrop+'")'}:undefined}>
        {web&&tab.thumbnail?<img alt="" src={tab.thumbnail}/>:web?<SiteIcon site={{url:tab.url,title,favicon:tab.favicon}} localOnly={!tab.favicon}/>:route?<Icon name={destinations.find(x=>x[0]===route)?.[1]||'globe'} size={27}/>:<span aria-hidden="true" className="phone-mark lens-mark"/>}
      </span><span className="phone-card-name">{title}</span>
    </button>
    <button className="phone-close" aria-label={'Close '+title} onClick={close}><Icon name="stop" size={14}/></button>
    <button className="phone-tag" aria-label={'Group '+title} onClick={edit}><i/>{tab.group?.name||'Group'}</button>
  </div>
}
export default function MobileTabs(p:Props){
  const ref=useRef<HTMLDialogElement>(null)
  const [filter,setFilter]=useState(''),[edit,setEdit]=useState(''),[name,setName]=useState('')
  const [color,setColor]=useState<GroupColor>('Blue')
  const tab=p.tabs.find(t=>t.id===edit)
  const groups=[...new Map(p.tabs.flatMap(t=>t.group?[[t.group.id,t.group] as const]:[])).values()]
  const current=groups.some(g=>g.id===filter)?filter:''
  const visible=p.tabs.filter(t=>!current||t.group?.id===current)
  const duplicate=groups.some(g=>g.name.toLowerCase()===name.trim().toLowerCase())
  useEffect(()=>{const el=ref.current!;el.showModal();return()=>el.close()},[])
  function assign(group?:TabGroup){p.groupTab(edit,group);setEdit('');setName('');setFilter(group?.id||'')}
  return <dialog className="phone-overview" aria-label="Tab overview" ref={ref} onCancel={e=>{e.preventDefault();if(edit)setEdit('');else p.dismiss()}}>
    <header><h2>{tab?'Tab group':p.tabs.length===1?'1 tab':p.tabs.length+' tabs'}</h2>
      <button className="ip-button" onClick={()=>tab?setEdit(''):p.dismiss()}>{tab?'Cancel':'Done'}</button></header>
    {tab?<form className="phone-editor" onSubmit={e=>{
      e.preventDefault()
      if(!duplicate&&name.trim())assign({id:crypto.randomUUID(),name:name.trim(),color,collapsed:false})
    }}>
      <label>New group<input value={name} aria-label="Group name" maxLength={40} placeholder="Group name" onChange={e=>setName(e.target.value)}/></label>
      <div className="phone-colors">{(Object.keys(groupColors) as GroupColor[]).map(c=>
        <button key={c} type="button" aria-pressed={color===c} aria-label={c} onClick={()=>setColor(c)}>
          <i style={{background:groupColors[c]}}>{color===c&&<Icon name="check" size={16}/>}</i></button>)}</div>
      {duplicate&&<p>Choose a different name.</p>}
      <button className="phone-primary" disabled={!name.trim()||duplicate}>Create group</button>
      {groups.map(g=><button type="button" key={g.id} onClick={()=>assign(g)}><i style={{background:groupColors[g.color]}}/>{g.name}</button>)}
      {tab.group&&<button type="button" onClick={()=>assign()}>Remove from group</button>}
    </form>:<>
      {!!groups.length&&<nav className="phone-filters" aria-label="Filter tabs">
        <button aria-pressed={!current} onClick={()=>setFilter('')}>All</button>
        {groups.map(g=><button key={g.id} aria-pressed={current===g.id} onClick={()=>setFilter(current===g.id?'':g.id)}><i style={{background:groupColors[g.color]}}/>{g.name}</button>)}
      </nav>}
      <div className="phone-cards">{visible.map(t=><Card key={t.id} tab={t} active={p.selected===t.id} backdrop={p.backdrop}
        choose={()=>p.choose(t.id)} edit={()=>{setEdit(t.id);setName('')}} close={()=>p.closeTab(t.id)}/>)}</div>
      <nav className="phone-destinations" aria-label="Browser tools">{destinations.map(([route,icon])=><button key={route} onClick={()=>p.openPage(route)}><Icon name={icon} size={17}/>{internalTitles[route]}</button>)}
        <button onClick={p.tools}><Icon name="workspaces" size={17}/>Workspaces</button><button onClick={p.favorites}><Icon name="star" size={17}/>Favorites</button>
      </nav>
      <footer>{p.canReopen&&<button className="undo-tab" aria-label="Reopen closed tab" onClick={p.reopen}><Icon name="history" size={16}/>Undo</button>}
        <button className="phone-primary" onClick={p.newTab}><Icon name="plus" size={17}/>New Tab</button>
        <button className="ip-button" onClick={p.utilities}>Tools</button>
      </footer>
    </>}
  </dialog>
}
