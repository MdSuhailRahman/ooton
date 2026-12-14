import {isTabURL} from '../electron/tab-url.cjs'
import {internalRoute} from './internalRoutes'
import {readTabGroup,workspaces,type ClosedPosition} from './session'
import type {PagesApi} from './Pages'

type Bookmarks=ReturnType<PagesApi['saveBookmarks']>
type Closed<T>=ClosedPosition & {bookmarks:Bookmarks;trail?:T}
type RecordData=ClosedPosition & {token:string;time:number;scroll?:{x:number;y:number}}
const limit=15
const idOK=(id:unknown):id is string=>typeof id==='string'&&/^[a-z0-9_-]{1,100}$/i.test(id)
const web=(url:unknown):url is string=>typeof url==='string'&&/^https?:/i.test(url)&&isTabURL(url)
function compact<T>({tab,index,bookmarks,partner,secondary,placeholder}:Closed<T>,token:string):RecordData {
  const pos=bookmarks.find(([key])=>key===tab.id+':'+(tab.segment??''))?.[1].scroll
  const scroll=pos?.url===tab.url&&Number.isFinite(pos.x)&&Number.isFinite(pos.y)?{x:pos.x,y:pos.y}:undefined
  return {token,time:Date.now(),index,partner,secondary,placeholder,scroll,
    tab:{id:tab.id,workspace:tab.workspace,title:tab.title?.slice(0,1000),url:tab.url,
      favicon:web(tab.favicon)&&tab.favicon.length<=8192?tab.favicon:undefined,
      group:tab.group,ultra:tab.ultra,muted:tab.muted,touched:tab.touched}}
}
function unpack(r:RecordData):Closed<never>|undefined {
  const t=r?.tab
  if(!t||!idOK(t.id)||!workspaces.includes(t.workspace)||!Number.isSafeInteger(r.index)||r.index<0||
    typeof t.url!=='string'||t.url.length>65536||
    !(t.url===''||internalRoute(t.url)||(t.url.startsWith('file:')&&isTabURL(t.url,true))||web(t.url)))return
  const tab={id:t.id,workspace:t.workspace,url:t.url,title:typeof t.title==='string'?t.title:'',
    favicon:web(t.favicon)?t.favicon:undefined,muted:t.muted===true,ultra:t.ultra===true,
    group:readTabGroup(t.group),touched:Date.now()}
  const pos=r.scroll
  const bookmarks:Bookmarks=pos&&Number.isFinite(pos.x)&&Number.isFinite(pos.y)
    ?[[t.id+':',{scroll:{x:pos.x,y:pos.y,url:t.url}}]]:[]
  return {tab,bookmarks,index:r.index,partner:idOK(r.partner)?r.partner:undefined,
    secondary:r.secondary===true,placeholder:idOK(r.placeholder)?r.placeholder:undefined}
}

// Profile windows share lightweight records. Guest sessions, page history,
// transient attachment URLs and thumbnails never go into this on-disk stack.
export function recentTabs<T>(profile?:Pick<OotonProfile,'id'|'guest'>,storage?:Pick<Storage,'getItem'|'setItem'>){
  const key='ooton.closed.v1.'+(profile?.id||'Default')
  if(profile?.guest)storage=undefined
  else if(!storage)try{storage=window.localStorage}catch{}
  const rich=new Map<string,Closed<T>>()
  let fallback:RecordData[]=[]
  function read():RecordData[]{
    if(!storage)return fallback
    try{
      const list=JSON.parse(storage.getItem(key)||'[]')
      return Array.isArray(list)?list.slice(-limit).filter(row=>idOK(row?.token)&&(rich.has(row.token)||unpack(row))):[]
    }catch{return fallback}
  }
  function write(rows:RecordData[]){
    fallback=rows.slice(-limit)
    for(const token of rich.keys())if(!fallback.some(row=>row.token===token))rich.delete(token)
    try{
      storage?.setItem(key,JSON.stringify(fallback.map(row=>unpack(row)?row:{token:row.token,time:row.time})))
    }catch{storage=undefined}
  }
  return {
    count:()=>read().length,
    push(entry:Closed<T>){
      const token=crypto.randomUUID()
      const rows=read()
      rich.set(token,entry)
      write([...rows,compact(entry,token)])
    },
    pop():Closed<T>|undefined {
      const rows=read(),last=rows.pop()
      if(!last)return
      const entry=rich.get(last.token)??unpack(last)
      write(rows)
      return entry
    },
    clear(since:number,until:number){
      write(read().filter(r=>r.time<since||r.time>=until))
    }
  }
}
