import { useEffect, useState } from 'react'
import saved from './news-seed.json'
const seed=saved as NewsEdition
const seedPhotos=new Map(seed.stories.map(s=>[s.id,s.localImage]))
let edition=seed, pending:Promise<void>|undefined, lastAttempt=0
const subscribers=new Set<(value:NewsEdition)=>void>()
function publish(value:NewsEdition){
  edition=value
  for(const receive of subscribers)receive(edition)
}
function merge(value:NewsEdition){
  if(!value.stories.length)return {...edition,online:false}
  const available=new Set(value.stories.map(s=>s.topic))
  return {...value,stories:[...value.stories,...seed.stories.filter(s=>!available.has(s.topic))]}
}
const publicEditionKey='deepsearch.discover-edition.v1'
const webNews={
  async cached(){return JSON.parse(localStorage.getItem(publicEditionKey)||'null') as NewsEdition|null},
  async refresh(){
    const response=await fetch('./api/discover',{credentials:'omit',signal:AbortSignal.timeout(12000)})
    if(!response.ok || !response.headers.get('content-type')?.includes('application/json'))throw Error('Offline edition')
    const value:NewsEdition=await response.json()
    if(!Array.isArray(value.stories) || !value.stories.length)throw Error('No current edition')
    try{localStorage.setItem(publicEditionKey,JSON.stringify(value))}catch{}
    return value
  }
}
function refresh(force=false) {
  const api=window.nativeBrowser?.news || (import.meta.env.MODE==='pwa'?webNews:undefined)
  if(!api||pending||(!force&&Date.now()-lastAttempt<(edition.online?15*60000:60000)))return
  lastAttempt=Date.now()
  pending=(async()=>{
    if(edition===seed){try{const cached=await api.cached();if(cached?.stories.length)publish(merge(cached))}catch{}}
    try{const next=await api.refresh();if(next)publish(merge(next))}
    catch{publish({...edition,online:false})}
  })().finally(()=>{pending=undefined})
}
export function useNewsEdition(enabled:boolean) {
  const [value,setValue]=useState(edition)
  useEffect(()=>{
    if(!enabled)return
    subscribers.add(setValue);setValue(edition)
    const check=()=>{if(document.visibilityState!=='hidden')refresh()}
    const reconnect=()=>refresh(true)
    const offline=()=>publish({...edition,online:false})
    check()
    const timer=setInterval(check,60000)
    document.addEventListener('visibilitychange',check);window.addEventListener('online',reconnect);window.addEventListener('offline',offline)
    return ()=>{clearInterval(timer);subscribers.delete(setValue);document.removeEventListener('visibilitychange',check);window.removeEventListener('online',reconnect);window.removeEventListener('offline',offline)}
  },[enabled])
  return value
}
const pictures=new Map<string,string>(), tasks=new Map<string,Promise<string|undefined>>()
export function bundledPhoto(story:NewsStory) {return story.localImage || seedPhotos.get(story.id)}
export async function loadPhoto(story:NewsStory){
  const local=bundledPhoto(story)
  if(local)return local
  if(pictures.has(story.id))return pictures.get(story.id)
  if(!window.nativeBrowser?.news)return import.meta.env.MODE==='pwa' && story.image.startsWith('https://')?story.image:undefined
  if(!story.image)return undefined
  let task=tasks.get(story.id)
  if(!task){
    task=window.nativeBrowser.news.image(story.id).then(base64=>{
      if(!base64)return undefined
      const url='data:image/jpeg;base64,'+base64
      if(pictures.size>=72)pictures.delete(pictures.keys().next().value!)
      pictures.set(story.id,url);return url
    }).catch(()=>undefined).finally(()=>tasks.delete(story.id))
    tasks.set(story.id,task)
  }
  return task
}
