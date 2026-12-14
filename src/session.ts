import { internalRoute, internalTitles, internalURL } from './internalRoutes'
import type { PageTab } from './Pages'

export const workspaces = ['Work', 'Study', 'Media'] as const
export type Workspace = typeof workspaces[number]
export type BrowserTab = PageTab & {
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
    const value = JSON.parse((window.nativeBrowser?.profile?.secondary ? sessionStorage : localStorage).getItem('untitled.session.v1') || 'null')
    if (!value || !Array.isArray(value.tabs)) return freshSession()
    const ids = new Set<string>()
    const tabs: BrowserTab[] = []
    for (const tab of value.tabs) {
      if (typeof tab?.id !== 'string' || ids.has(tab.id) || !workspaces.includes(tab.workspace) ||
          typeof tab.url !== 'string' || !(home(tab.url) || internalRoute(tab.url) || isTabURL(tab.url,true))) continue
      ids.add(tab.id)
      const route = internalRoute(tab.url)
      tabs.push({ id: tab.id, url: route ? internalURL(route) : tab.url, workspace: tab.workspace, title: route ? internalTitles[route] : typeof tab.title === 'string' ? tab.title : '',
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
    return { tabs, workspace, selected, splits }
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
    ;(window.nativeBrowser?.profile?.secondary ? sessionStorage : localStorage).setItem('untitled.session.v1', JSON.stringify({
      workspace, selected, splits, tabs: tabs.map(({ id, workspace, url, title, touched, favicon, muted, ultra }) => ({ id, workspace, url, title, touched, favicon, ...(ultra?{ultra:true}:{}), ...(muted?{muted:true}:{}) })),
    }))
  } catch { /* Private storage or a full disk can make persistence unavailable. */ }
}

export function removeTab(s: Session, id: string): Session {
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
      const blank = newTab(ws)
      tabs.push(blank)
      selected[ws] = blank.id
    }
    delete splits[ws]
  }
  return { ...s, tabs, selected, splits }
}

// Keep positions belonging to other workspaces fixed when moving a tab.
export function moveTab(s:Session, id:string, beside:string, after:boolean):Session {
  if(id===beside)return s
  const group=s.tabs.filter(t=>t.workspace===s.workspace)
  const moving=group.find(t=>t.id===id)
  if(!moving||!group.some(t=>t.id===beside))return s
  const ordered=group.filter(t=>t!==moving)
  ordered.splice(ordered.findIndex(t=>t.id===beside)+Number(after),0,moving)
  if(ordered.every((t,i)=>t===group[i]))return s
  let index=0
  return {...s,tabs:s.tabs.map(t=>t.workspace===s.workspace?ordered[index++]:t)}
}
