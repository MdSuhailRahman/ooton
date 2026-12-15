import {phoneKey} from './mobileProfile'
import { useSyncExternalStore } from 'react'
export const topics:NewsTopic[]=['Tech & AI','Sports','Gaming','World']
export type NewsFilter = 'For You' | NewsTopic
export type Cut = { kind:'hidden'|'muted'|'excluded'; value:string }
type Choices = { filter:NewsFilter; hidden:string[]; muted:string[]; excluded:string[] }
const key=phoneKey('deepsearch.discover.choices.v1')
const defaults:Choices={filter:'For You',hidden:[],muted:[],excluded:[]}
const listeners=new Set<()=>void>()
let current:Choices
function read():Choices {
  try {
    const v=JSON.parse(localStorage.getItem(key)||'null')
    if (!v)return defaults
    const strings=(a:unknown,limit:number):string[]=>Array.isArray(a)?a.filter(s=>typeof s==='string').slice(-limit):[]
    const excluded=strings(v.excluded,4).filter(t=>topics.includes(t as NewsTopic))
    return {filter:topics.includes(v.filter)&&!excluded.includes(v.filter)?v.filter:'For You',
      excluded,muted:strings(v.muted,32),hidden:strings(v.hidden,1000)}
  } catch{return defaults}
}
function snapshot(){return current??=read()}
function emit(){for(const fn of listeners)fn()}
function onStorage(e:StorageEvent){if(e.key===key||e.key===null){current=read();emit()}}
function subscribe(fn:()=>void){
  if(!listeners.size)window.addEventListener('storage',onStorage)
  listeners.add(fn)
  return ()=>{listeners.delete(fn);if(!listeners.size)window.removeEventListener('storage',onStorage)}
}
function save(next:Choices){
  current=next
  try {localStorage.setItem(key,JSON.stringify(next))}catch{}
  emit()
}
export function useNewsChoices(){return useSyncExternalStore(subscribe,snapshot)}
export function chooseTopic(filter:NewsFilter){save({...snapshot(),filter})}
export function cutNews(action:Cut,undo=false){
  const value=snapshot(), rest=value[action.kind].filter(v=>v!==action.value)
  const next={...value,[action.kind]:undo?rest:[...rest,action.value].slice(-1000)}
  if(next.excluded.includes(next.filter))next.filter='For You'
  save(next)
}
export function resetNewsCuts(){save({...defaults,filter:snapshot().filter})}
export function sourceName(id:string){return ({bbc:'BBC',guardian:'The Guardian',ars:'Ars Technica',pcgamer:'PC Gamer'} as Record<string,string>)[id]||id}
