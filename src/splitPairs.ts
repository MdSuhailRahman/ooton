import {phoneKey} from './mobileProfile'
import {isTabURL} from '../electron/tab-url.cjs'
import {internalRoute} from './internalRoutes'
import {newTab, type Session} from './session'

export interface SplitPair { id:string; name:string; left:string; right:string; ratio:number }
export const pairKey=phoneKey('ooton.split-pairs.v1')

export function reusablePage(value:unknown):value is string {
  if(typeof value!=='string') return false
  if(internalRoute(value)) return true
  try {
    const u=new URL(value)
    return ['http:','https:','file:'].includes(u.protocol) && isTabURL(u.href,true) && !u.password && !u.username
  } catch { return false }
}
export function readPairs():SplitPair[] {
  try {
    const rows:unknown=JSON.parse(localStorage.getItem(pairKey)||'[]')
    if(!Array.isArray(rows)) return []
    return rows.filter(p=>p && typeof p.id==='string' && typeof p.name==='string' && p.name.trim() &&
      reusablePage(p.left) && reusablePage(p.right) && Number.isFinite(p.ratio) && p.ratio>=.22 && p.ratio<=.78)
  } catch { return [] }
}
export function restorePair(s:Session, pair:SplitPair):Session {
  const tabs=[...s.tabs], ws=s.workspace
  function take(url:string, exclude?:string) {
    const tab=tabs.find(t=>t.workspace===ws && t.url===url && t.id!==exclude && !t.previewId)
    if(tab) return tab.id
    const created=newTab(ws,url)
    tabs.push(created)
    return created.id
  }
  const left=take(pair.left),right=take(pair.right,left)
  return {...s,tabs,selected:{...s.selected,[ws]:left},splits:{...s.splits,[ws]:right}}
}
