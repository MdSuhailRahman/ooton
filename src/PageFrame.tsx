import {useId,type ReactNode} from 'react'
import Icon,{type Glyph} from './Icons'
import {Filter} from './BrowserTools'

export type PageCategory = readonly [string,Glyph]
interface Props { title:string; categories:readonly PageCategory[]; group:string; choose(group:string):void; query:string; search(value:string):void; action:ReactNode; children:ReactNode; extra?:ReactNode; searchDisabled?:boolean }
export function PageFrame({title,categories,group,choose,query,search,action,children,extra,searchDisabled}:Props) {
  const id=useId()
  return <section className="ds-page" role="region" aria-labelledby={id}><div className="ip-layout">
    <nav className="ip-nav" aria-label={title+' categories'}>{categories.map(([name,icon])=><button key={name} aria-current={name===group?'page':undefined} onClick={()=>choose(name)}><Icon name={icon} size={16}/>{name}</button>)}{extra}</nav>
    <header className="ip-head"><h1 id={id}>{title}</h1><div className="ip-tools"><fieldset disabled={searchDisabled}><Filter label={'Search '+title.toLowerCase()} value={query} onChange={search}/></fieldset> {action}</div></header>
    <div className="ip-content">{children}</div>
  </div></section>
}
export function Empty({icon,title,detail}:{icon:Glyph;title:string;detail?:string}){
  return <div className="ip-empty"><Icon name={icon} size={22}/><strong>{title}</strong>{detail&&<p>{detail}</p>}</div>
}
export function Confirm({title,accept,onAccept,onClose}:{title:string;accept:string;onAccept():void;onClose():void}) {
  const id=useId()
  return <div className="ip-confirm" role="group" aria-labelledby={id}><p id={id}>{title}</p><div><button className="ip-button" onClick={onClose}>Cancel</button><button className="ip-button danger" onClick={onAccept}>{accept}</button></div></div>
}
