import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import Icon from './Icons'
import SiteIcon from './SiteIcon'
import { useDialog } from './Overlays'
import { type Workspace, workspaces } from './session'
import { useStartData } from './startSites'

export type ToolPanel = 'workspaces' | 'favorites' | 'site'
export function originOf(url: string) { try { const u = new URL(url); return ['https:', 'http:'].includes(u.protocol) ? u.origin : '' } catch { return '' } }
export function passwordError(error: unknown) {
  return error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : 'Could not read saved passwords.'
}
export async function fillSaved(id: string, guestId?: number) {
  if (guestId === undefined || !window.nativeBrowser) return 'Open the matching sign-in page first.'
  const result = await window.nativeBrowser.passwords.fill(id, guestId)
  return result === 'filled' ? 'Login filled.' : result === 'username-filled' ? 'Username filled. Continue, then use Autofill for the password.' : result === 'wrong-site' ? 'Open the matching site in the selected pane.' : 'No matching sign-in form on this page.'
}

function Panel({title, children, onClose}: {title:string; children:ReactNode; onClose():void}) {
  const ref = useDialog(onClose)
  const id = useId()
  return <div className="opt-scrim opt-drawer-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <div ref={ref} className="opt-panel opt-drawer browser-panel" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}>
      <header className="opt-head"><h1 id={id}>{title}</h1><button className="opt-close" aria-label={'Close ' + title} onClick={onClose}><Icon name="stop" size={14}/></button></header>
      {children}
    </div>
  </div>
}
export function Filter({value, onChange, label}: {value:string; onChange(v:string):void; label:string}) {
  return <label className="panel-filter"><Icon name="search" size={16}/><input type="search" aria-label={label} placeholder={label} value={value} onChange={e=>onChange(e.target.value)}/></label>
}

const titles = {workspaces:'Workspaces', favorites:'Favorites', site:'Site information'} as const
export function BrowserTools({kind, workspace, url, shield, onShield, onWorkspace, onNavigate, onClose}: {
  kind:ToolPanel; workspace:Workspace; url:string; shield:boolean; onShield():void; onWorkspace(ws:Workspace):void
  onNavigate(url:string):void; onClose():void
}) {
  const {favorites} = useStartData()
  const [query, setQuery] = useState('')
  const origin = originOf(url)
  const sites = favorites
  const matches = sites.filter(s=>(s.title+' '+s.url).toLowerCase().includes(query.trim().toLowerCase()))
  return <Panel title={titles[kind]} onClose={onClose}>
    {kind==='workspaces' && <div className="panel-list">{workspaces.map((ws,i)=><button className="panel-workspace" aria-pressed={workspace===ws} key={ws} onClick={()=>{onWorkspace(ws);onClose()}}>
      <Icon name={(['work','study','media'] as const)[i]}/><span>{ws}</span>{workspace===ws&&<Icon name="check" size={15}/>}</button>)}</div>}
    {kind==='favorites' && <><Filter value={query} onChange={setQuery} label="Search favorites"/>
      <div className="panel-list">{matches.map(site=><div className="panel-visit" key={site.url}><button className="panel-site" onClick={()=>onNavigate(site.url)}>
        <span className="panel-site-icon"><SiteIcon site={site} localOnly={false}/></span><span><strong>{site.title}</strong>
        <small>{new URL(site.url).host}</small></span></button>
        </div>)}
        {!matches.length && <p className="panel-empty">{query?'No matches.':'Star a webpage to save it here.'}</p>}</div></>}
    {kind==='site' && <><div className="site-identity"><Icon name={url.startsWith('https:')?'lock':'globe'} size={24}/><strong>{origin || (url.startsWith('deepsearch:') ? url : 'New Tab')}</strong>
      <small>{url.startsWith('https:')?'HTTPS connection':origin?'HTTP connection':'Built-in OOton page'}</small></div>
      <button className="panel-workspace" role="switch" aria-checked={shield} onClick={onShield}><Icon name="shield"/><span>Browser shield</span><strong>{shield?'On':'Off'}</strong></button></>}
  </Panel>
}
