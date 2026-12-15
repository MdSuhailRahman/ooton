import {phoneKey} from './mobileProfile'
import { internalRoute, internalTitles, internalURL } from './internalRoutes'
import type { PageTab } from './Pages'

export const workspaces = ['Work', 'Study', 'Media'] as const
export type Workspace = typeof workspaces[number]
export const groupColors={Blue:'#3989ff', Emerald:'#23b783', Amber:'#edaa30', Rose:'#f06283', Violet:'#9d79ff'} as const
export type GroupColor=keyof typeof groupColors
export type TabGroup={id:string;name:string;color:GroupColor;collapsed:boolean}
export function readTabGroup(value:unknown):TabGroup|undefined {
  const g=value as Partial<TabGroup>|null
  if(!g||typeof g.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(g.id)||typeof g.name!=='string'||
     !g.name.trim()||!g.color||!Object.hasOwn(groupColors,g.color))return
  return {id:g.id,name:g.name.trim().slice(0,40),color:g.color,collapsed:g.collapsed===true}
}
export type BrowserTab = PageTab & {
  group?:TabGroup
  workspace: Workspace
  touched: number
  loading?: boolean
  canBack?: boolean
  canForward?: boolean
  tint?: string
}

export interface Session {
  workspace: Workspace
  tabs: BrowserTab[]
  selected: Partial<Record<Workspace, string>>
  splits: Partial<Record<Workspace, string>>
}

import {isTabURL} from '../electron/tab-url.cjs'
export const home = (url: string) => !url

export function newTab(workspace: Workspace, url = ''): BrowserTab {
  const route = internalRoute(url)
  return { id: crypto.randomUUID(), workspace, url, title: route ? internalTitles[route] : home(url) ? 'New Tab' : '', touched: Date.now() }
}

export function freshSession(): Session {
  const tab = newTab('Work')
  return { workspace: 'Work', tabs: [tab], selected: { Work: tab.id }, splits: {} }
}

function validURL(value: string) {
  try { return ['http:', 'https:'].includes(new URL(value).protocol) } catch { return false }
}

export function resolveAddress(raw: string): string {
  const text = raw.trim()
  if (!text) return ''
  const route = internalRoute(text)
  if (route) return internalURL(route)
  if (/^(?:ooton|deepsearch):/i.test(text)) throw new Error('Choose a valid ooton:// page.')
  if (isTabURL(text,true)) return new URL(text).href
  if (/^https?:\/\//i.test(text)) {
    throw new Error('Check the address and try again.')
  }
  if (!/\s/.test(text) && /^(?:localhost|\[[0-9a-f:]+\]|[^/?#:]+\.[^/?#:]+)(?::\d+)?(?:[/?#]|$)/i.test(text)) {
    const local = /^(?:localhost|127(?:\.\d+){3}|\[::1\])(?=[:/?#]|$)/i.test(text)
    const target = new URL((local ? 'http://' : 'https://') + text)
    if (target.username || target.password) throw new Error('Enter a website address without embedded credentials.')
    return target.href
  }
  if (/^(?:[a-z][\w+.-]*:\/\/|javascript:|blob:|data:|file:|about:|mailto:)/i.test(text)) {
    throw new Error('Enter an HTTP or HTTPS address.')
  }
  return 'https://duckduckgo.com/?q=' + encodeURIComponent(text)
}

export function restoreSession(): Session {
  try {
    const value = JSON.parse((window.nativeBrowser?.profile?.secondary ? sessionStorage : localStorage).getItem(phoneKey('untitled.session.v1')) || 'null')
    if (!value || !Array.isArray(value.tabs)) return freshSession()
    const ids = new Set<string>()
    const tabs: BrowserTab[] = []
    for (const tab of value.tabs) {
      if (typeof tab?.id !== 'string' || ids.has(tab.id) || !workspaces.includes(tab.workspace) ||
          typeof tab.url !== 'string' || !(home(tab.url) || internalRoute(tab.url) || isTabURL(tab.url,true))) continue
      ids.add(tab.id)
      const route = internalRoute(tab.url)
      tabs.push({ id: tab.id, group:readTabGroup(tab.group), url: route ? internalURL(route) : tab.url, workspace: tab.workspace, title: route ? internalTitles[route] : typeof tab.title === 'string' ? tab.title : '',
        favicon: typeof tab.favicon === 'string' && validURL(tab.favicon) ? tab.favicon : undefined,
        ultra:tab.ultra===true && validURL(tab.url)||undefined, muted:tab.muted===true||undefined, touched: Number.isFinite(tab.touched) ? tab.touched : 0 })
    }
    if (!tabs.length) return freshSession()
    const selected: Session['selected'] = {}
    const splits: Session['splits'] = {}
    for (const ws of workspaces) {
      const group = tabs.filter(tab => tab.workspace === ws)
      selected[ws] = group.find(tab => tab.id === value.selected?.[ws])?.id ?? group[0]?.id
      splits[ws] = group.find(tab => tab.id !== selected[ws] && tab.id === value.splits?.[ws])?.id
    }
    const workspace = workspaces.find(ws => ws === value.workspace && selected[ws]) ?? tabs[0].workspace
    return { tabs:normalizeGroups(tabs), workspace, selected, splits }
  } catch { return freshSession() }
}

export function initialSession(profile?:OotonProfile):Session {
  const session=restoreSession()
  if(!profile || profile.guest || profile.hasCompletedOnboarding)return session
  let tab=session.tabs.find(t=>internalRoute(t.url)==='welcome')
  if(!tab){
    const blank=session.tabs.find(t=>t.id===session.selected[session.workspace] && !t.url)
    tab={...(blank||newTab(session.workspace)),url:internalURL('welcome'),title:internalTitles.welcome}
    session.tabs=blank?session.tabs.map(t=>t.id===blank.id?tab!:t):[...session.tabs,tab]
  }
  session.workspace=tab.workspace;session.selected[tab.workspace]=tab.id;delete session.splits[tab.workspace]
  return session
}

export function saveSession({ tabs, selected, splits, workspace }: Session) {
  try {
    ;(window.nativeBrowser?.profile?.secondary ? sessionStorage : localStorage).setItem(phoneKey('untitled.session.v1'), JSON.stringify({
      workspace, selected, splits, tabs: tabs.map(({ id, workspace, url, title, touched, favicon, muted, ultra, group }) => ({ id, workspace, url, title, touched, favicon, group, ...(ultra?{ultra:true}:{}), ...(muted?{muted:true}:{}) })),
    }))
  } catch { /* Private storage or a full disk can make persistence unavailable. */ }
}

export function removeTab(s: Session, id: string, replacementTab?:BrowserTab): Session {
  const closed = s.tabs.find(tab => tab.id === id)
  if (!closed) return s
  const ws = closed.workspace
  const tabs = s.tabs.filter(tab => tab.id !== id)
  const selected = { ...s.selected }, splits = { ...s.splits }
  if (splits[ws] === id) delete splits[ws]
  if (selected[ws] === id) {
    const replacement = tabs.find(tab => tab.id === splits[ws]) ??
      tabs.filter(tab => tab.workspace === ws).sort((a, b) => b.touched - a.touched)[0]
    if (replacement) selected[ws] = replacement.id
    else {
      const blank = replacementTab ?? newTab(ws)
      tabs.push(blank)
      selected[ws] = blank.id
    }
    delete splits[ws]
  }
  return { ...s, tabs, selected, splits }
}

// Preserve other workspaces' slots, even when the underlying array is interleaved.
function replaceRows(tabs:BrowserTab[],ws:Workspace,rows:BrowserTab[]){
  let i=0
  return tabs.map(t=>t.workspace===ws?rows[i++]:t)
}
function normalizeGroups(tabs:BrowserTab[]){
  for(const ws of workspaces){
    const blocks:BrowserTab[][]=[], groups=new Map<string,BrowserTab[]>()
    for(const tab of tabs.filter(t=>t.workspace===ws)){
      const members=tab.group && groups.get(tab.group.id)
      if(members)members.push({...tab,group:members[0].group})
      else {
        const block=[tab]
        blocks.push(block)
        if(tab.group)groups.set(tab.group.id,block)
      }
    }
    tabs=replaceRows(tabs,ws,blocks.flat())
  }
  return tabs
}

export function updateGroup(s:Session,group:TabGroup):Session {
  const valid=readTabGroup(group)
  if(!valid)return s
  return {...s,tabs:s.tabs.map(t=>t.workspace===s.workspace&&t.group?.id===valid.id?{...t,group:valid}:t)}
}

function lastRow(rows:BrowserTab[],matches:(t:BrowserTab)=>boolean){
  for(let i=rows.length-1;i>=0;i--)if(matches(rows[i]))return i
  return -1
}
export function assignGroup(s:Session,id:string,group?:TabGroup):Session {
  const rows=s.tabs.filter(t=>t.workspace===s.workspace)
  const index=rows.findIndex(t=>t.id===id)
  if(index<0)return s
  const old=rows[index]
  const next=readTabGroup(group)
  if(group&&!next)return s
  if(next)next.collapsed=false
  rows.splice(index,1)
  const destination=next && lastRow(rows,t=>t.group?.id===next.id)
  const previous=old.group && lastRow(rows,t=>t.group?.id===old.group!.id)
  const at=destination!=null&&destination>=0?destination+1:previous!=null&&previous>=0?previous+1:index
  rows.splice(at,0,{...old,group:next})
  const result={...s,tabs:replaceRows(s.tabs,s.workspace,rows)}
  return next?updateGroup(result,next):result
}

// Within a group, reorder its members. Across groups, move whole blocks.
export function moveTab(s:Session,id:string,beside:string,after:boolean):Session {
  if(id===beside)return s
  const rows=s.tabs.filter(t=>t.workspace===s.workspace)
  const tab=rows.find(t=>t.id===id), other=rows.find(t=>t.id===beside)
  if(!tab||!other)return s
  const same=tab.group?.id===other.group?.id
  const belongs=(t:BrowserTab,base:BrowserTab)=>t===base||(!same&&!!base.group&&base.group.id===t.group?.id)
  const moving=rows.filter(t=>belongs(t,tab))
  const rest=rows.filter(t=>!belongs(t,tab))
  const at=after?lastRow(rest,t=>belongs(t,other))+1:rest.findIndex(t=>belongs(t,other))
  rest.splice(at,0,...moving)
  if(rest.every((t,i)=>t===rows[i]))return s
  return {...s,tabs:replaceRows(s.tabs,s.workspace,rest)}
}

export type ClosedPosition={tab:BrowserTab;index:number;placeholder?:string;partner?:string;secondary?:boolean}
export function restoreClosed(s:Session,closed:ClosedPosition):Session {
  const {tab,placeholder,partner,secondary}=closed,ws=tab.workspace
  if(s.tabs.some(t=>t.id===tab.id))return s
  const tabs=s.tabs.filter(t=>!(t.id===placeholder&&t.workspace===ws&&!t.url&&!t.group&&!t.previewId))
  const rows=tabs.filter(t=>t.workspace===ws)
  let at=Math.min(closed.index,rows.length)
  const first=tab.group?rows.findIndex(t=>t.group?.id===tab.group!.id):-1
  if(first>=0)at=Math.max(first,Math.min(at,lastRow(rows,t=>t.group?.id===tab.group!.id)+1))
  else if(at>0 && rows[at]?.group && rows[at-1].group?.id===rows[at].group?.id)
    at=lastRow(rows,t=>t.group?.id===rows[at].group?.id)+1
  const group=first>=0?rows[first].group:tab.group
  const index=rows[at]?tabs.indexOf(rows[at]):rows.length?tabs.indexOf(rows[rows.length-1])+1:tabs.length
  tabs.splice(index,0,{...tab,group,touched:Date.now()})
  const restorePair=partner && s.selected[ws]===partner && !s.splits[ws] && rows.some(t=>t.id===partner)
  const primary=restorePair&&secondary?partner!:tab.id
  const split=restorePair?(secondary?tab.id:partner):s.splits[ws]
  const result={...s,tabs,workspace:ws,selected:{...s.selected,[ws]:primary},splits:{...s.splits,[ws]:split}}
  return group?updateGroup(result,{...group,collapsed:false}):result
}
