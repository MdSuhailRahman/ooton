import {useEffect,useRef} from 'react'
import type {BrowserTab} from './session'
import {internalRoute,internalTitles,type InternalRoute} from './internalRoutes'
import Icon,{type Glyph} from './Icons'
import SiteIcon from './SiteIcon'
const destinations:[InternalRoute,Glyph][]=[['history','history'],['passwords','key'],['downloads','download'],['settings','settings']]
interface Props {tabs:BrowserTab[];selected:string;choose(id:string):void;closeTab(id:string):void;newTab():void;dismiss():void;openPage(route:InternalRoute):void;tools():void;favorites():void}
export default function MobileTabs({tabs,selected,choose,closeTab,newTab,dismiss,openPage,tools,favorites}:Props){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const el=ref.current!;el.showModal();return()=>el.close()},[])
  return <dialog className="phone-overview" aria-label="Tab overview" ref={ref} onCancel={e=>{e.preventDefault();dismiss()}}>
    <header><h2>{tabs.length===1?'1 tab':tabs.length+' tabs'}</h2><button className="ip-button" onClick={dismiss}>Done</button></header>
    <div className="phone-cards">{tabs.map(tab=>{
      const route=internalRoute(tab.url),web=/^https?:/.test(tab.url)
      const title=route?internalTitles[route]:tab.title||(web?new URL(tab.url).host:'New Tab')
      return <div className="phone-card" key={tab.id} data-active={selected===tab.id || undefined}>
        <button className="phone-select" onClick={()=>choose(tab.id)} aria-label={'Switch to '+title} aria-current={selected===tab.id?'page':undefined}>
          <span className="phone-card-image">{web&&tab.thumbnail?<img alt="" src={tab.thumbnail}/>:web?<SiteIcon site={{url:tab.url,title,favicon:tab.favicon}} localOnly={!tab.favicon}/>:route?<Icon name={destinations.find(x=>x[0]===route)![1]} size={27}/>:<span aria-hidden="true" className="phone-mark lens-mark"/>}</span>
          <span className="phone-card-name">{title}</span></button>
        <button className="phone-close" aria-label={'Close '+title} onClick={()=>closeTab(tab.id)}><Icon name="stop" size={13}/></button></div>
    })}</div>
    <nav className="phone-destinations" aria-label="Browser tools">{destinations.map(([route,icon])=><button key={route} onClick={()=>openPage(route)}><Icon name={icon} size={16}/>{internalTitles[route]}</button>)}
      <button onClick={tools}><Icon name="workspaces" size={16}/>Workspaces</button><button onClick={favorites}><Icon name="star" size={16}/>Favorites</button></nav>
    <footer><button className="ip-button" onClick={newTab}><Icon name="plus" size={16}/>New Tab</button></footer>
  </dialog>
}
