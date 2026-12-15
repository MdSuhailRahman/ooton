import {phoneKey} from './mobileProfile'
import {historyRange,parseHistoryQuery,matchesHistorySite} from './productivity'
import { useSyncExternalStore } from 'react'
import type { Site } from './startSites'

export type Visit = Site & { time: number; times?:number[] }
const key = phoneKey('untitled.visits.v1')
const listeners = new Set<() => void>()
let cache: Visit[] | undefined

function validTime(value:unknown):value is number {
  return typeof value==='number' && Number.isFinite(new Date(value).getTime())
}
export function readHistoryRows(saved:unknown):Visit[] {
  if(!Array.isArray(saved))return []
  const rows:Visit[]=[]
  for(const item of saved){
    if(typeof item?.title!=='string'||typeof item.url!=='string')continue
    try {
      const u=new URL(item.url)
      if(!['http:','https:'].includes(u.protocol)||u.username||u.password)continue
    } catch {continue}
    const times=[...new Set<number>([item.time,...(Array.isArray(item.times)?item.times:[])].filter(validTime))].sort((a,b)=>b-a).slice(0,100)
    if(!times.length)continue
    rows.push({...item,time:times[0],times})
    if(rows.length===350)break
  }
  return rows
}
function visits() {
  if (cache) return cache
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) || '[]')
    cache = readHistoryRows(saved)
  } catch { cache = [] }
  return cache
}
function changed() { listeners.forEach(fn => fn()) }
function reload(event: StorageEvent) {
  if (event.key === key || event.key === null) { cache = undefined; changed() }
}
function subscribe(fn: () => void) {
  if (!listeners.size) window.addEventListener('storage', reload)
  listeners.add(fn)
  return () => { listeners.delete(fn); if (!listeners.size) window.removeEventListener('storage', reload) }
}
export function recordVisit(url: string, title: string) {
  try {
    const address = new URL(url)
    if (!['https:', 'http:'].includes(address.protocol) || address.username || address.password) return
    const list = visits()
    const previous=list.find(v=>v.url===address.href), time=Date.now()
    const times=[...new Set([time,...(previous?.times ?? (previous?[previous.time]:[]))])].slice(0,100)
    cache = [{url: address.href, title: title || address.hostname, favicon:previous?.favicon, time, times}, ...list.filter(v => v.url !== address.href)].slice(0,350)
    localStorage.setItem(key, JSON.stringify(cache))
  } catch { /* Session history still works when disk storage is unavailable. */ }
  changed()
}
export function useVisits() { return useSyncExternalStore(subscribe, visits) }
export {historyRange as historyBounds} from './productivity'
export function historyEntries(list:Visit[],group:string,query='',now=Date.now()){
  const parsed=parseHistoryQuery(query,now), [start,end]=historyRange(group,now)
  const from=Math.max(start,parsed?.from??-Infinity),to=Math.min(end,parsed?.until??Infinity)
  const most=group==='Most Visited', needle=(parsed?.text??query).trim().toLowerCase()
  const [today]=historyRange('Today',now),[yesterday]=historyRange('Yesterday',now)
  const fmt=new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'})
  return list.flatMap(item=>{
    if(!matchesHistorySite(item.url,parsed?.site))return []
    if(!(item.url+' '+item.title).toLowerCase().includes(needle))return []
    const times=(item.times||[item.time]).filter(t=>t>=from&&t<to).sort((a,b)=>b-a)
    return (most?times.slice(0,1):times).map(time=>({...item,time,count:times.length,day:most?'':time>=today?'Today':time>=yesterday?'Yesterday':fmt.format(time)}))
  }).sort((a,b)=>(most?b.count-a.count:0)||b.time-a.time)
}
function retain(keep:(v:Visit,t:number)=>boolean){
  saveVisits(visits().flatMap(v=>{
    const times=(v.times||[v.time]).filter(t=>keep(v,t))
    return times.length?[{...v,time:Math.max(...times),times}]:[]
  }).sort((a,b)=>b.time-a.time))
}
export function forgetVisit(url:string,time?:number){retain((v,t)=>v.url!==url || (time!==undefined && t!==time))}
export function forgetVisitsInRange(url:string,from:number,until:number){
  retain((v,t)=>v.url!==url||t<from||t>=until)
}
export function clearVisits(since:number,until=Infinity){
  retain((_v,t)=>t<since || t>=until)
  if(typeof window!=='undefined' && window.dispatchEvent)window.dispatchEvent(new CustomEvent('ooton-clear-recent',{detail:{since,until}}))
}
function saveVisits(next: Visit[]) {
  cache = next
  try { localStorage.setItem(key, JSON.stringify(cache)) } catch { /* Keep the in-memory change. */ }
  changed()
}

export function recordVisitIcon(url:string,icon:string){
  try{
    const source=new URL(icon)
    if(!['https:','http:'].includes(source.protocol) || source.username || source.password || icon.length>4096)return
    const before=visits(),match=before.find(v=>v.url===url)
    if(match && match.favicon!==icon)saveVisits(before.map(v=>v===match?{...v,favicon:icon}:v))
  }catch{}
}

export function mergeChromeHistory(rows:Visit[]){
  const map=new Map(visits().map(v=>[v.url,v]))
  for(const row of rows){
    const old=map.get(row.url)
    const times=[...new Set([...(old?.times??(old?[old.time]:[])),...(row.times??[row.time])])].sort((a,b)=>b-a).slice(0,100)
    map.set(row.url,{...(old && old.time>=row.time?old:row),time:times[0],times})
  }
  const next=[...map.values()].sort((a,b)=>b.time-a.time).slice(0,350)
  localStorage.setItem(key,JSON.stringify(next));cache=next;changed()
}
