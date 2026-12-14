import {searchChoices,parseHistoryQuery,matchesHistorySite,type Choice} from './productivity'
export {calculate,currencyRequest as currencyQuery} from './productivity'
import type {Site} from './startSites'
import type {BrowserTab} from './session'
import {internalTitles} from './internalRoutes'

export type PaletteHit = {id:string; title:string; detail:string; url:string; kind:'Tab'|'Favorite'|'History'|'Page'|'Pair'|'Command'}

export function paletteHits(raw:string,tabs:BrowserTab[],favorites:Site[],visits:(Site & {time?:number;times?:number[]})[],actions:PaletteHit[]=[],now=Date.now()):PaletteHit[]{
  const rows:PaletteHit[]=[...actions]
  const scoped=/^@history(?:\s|$)/i.test(raw.trimStart())
  const date=scoped?parseHistoryQuery(raw.trimStart().slice(8),now):null
  if(date) raw='@history '+date.text
  for(const t of [...tabs].sort((a,b)=>b.touched-a.touched))rows.push({kind:'Tab',id:t.id,title:t.title||t.url||'New Tab',detail:t.workspace,url:t.url})
  for(const f of favorites)rows.push({kind:'Favorite',id:'favorite:'+f.url,title:f.title,detail:f.url,url:f.url})
  if(typeof window!=='undefined' && window.nativeBrowser?.chromeImport)rows.push({kind:'Page',id:'chrome-import',url:'ooton://settings',title:'Import from Google Chrome',detail:'Bookmarks, history and passwords CSV'})
  const scheme=/^deepsearch:/i.test(raw)?'deepsearch://':'ooton://'
  for(const [route,title] of Object.entries(internalTitles).filter(([r])=>r==='v3'?/^ooton:\/\/v3/i.test(raw):r!=='welcome'||/welcome/i.test(raw)))rows.push({kind:'Page',id:route,title,detail:scheme+route,url:scheme+route})
  const history=date?visits.flatMap(h=>{
    if(!matchesHistorySite(h.url,date.site))return []
    const matched=(h.times??(h.time===undefined?[]:[h.time])).filter(t=>t>=date.from && t<date.until)
    return matched.length?[{...h,time:Math.max(...matched)}]:[]
  }).sort((a,b)=>b.time-a.time):visits
  for(const h of history)rows.push({kind:'History',id:'visit:'+h.url,title:h.title,detail:h.url,url:h.url})
  const groups:Record<PaletteHit['kind'],Choice['group']>={Tab:'tabs',Favorite:'bookmarks',History:'history',Page:'pages',Pair:'actions',Command:'actions'}
  return searchChoices(raw,rows.map(row=>({...row,group:groups[row.kind],label:row.title})))
}

export type Rates = {asOf:number; next:number; values:Record<string,number>}
const rateKey='deepsearch.currency.usd.v1'
function validRates(value:unknown):value is Rates {
  const r=value as Rates|undefined
  return !!r&&Number.isFinite(r.asOf)&&Number.isFinite(r.next)&&r.asOf>0&&r.next>r.asOf&&r.values?.USD===1
}
export function cachedRates():Rates|null {
  try {
    const r=JSON.parse(localStorage.getItem(rateKey)||'null');if(validRates(r))return r
    const legacy=JSON.parse(localStorage.getItem('deepsearch.exchange')||'null');if(!legacy)return null
    const migrated={asOf:legacy.time_last_update_unix*1000,next:legacy.time_next_update_unix*1000,values:legacy.rates};return validRates(migrated)?migrated:null
  }catch{return null}
}
let pending:Promise<Rates>|undefined
export async function currentRates():Promise<Rates> {
  const saved=cachedRates();if(saved&&saved.next>Date.now())return saved
  if(!pending)pending=(async()=>{
    const response=await fetch('https://open.er-api.com/v6/latest/USD',{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(7000)})
    if(!response.ok)throw Error('Rate service unavailable')
    const data=await response.json();if(data.result!=='success'||data.base_code!=='USD')throw Error('Invalid rate response')
    const rates:Rates={asOf:data.time_last_update_unix*1000,next:data.time_next_update_unix*1000,values:Object.fromEntries(Object.entries(data.rates||{}).filter(([k,v])=>/^[A-Z]{3}$/.test(k)&&typeof v==='number'&&Number.isFinite(v)&&v>0)) as Record<string,number>}
    if(!validRates(rates))throw Error('Invalid rate table')
    try{localStorage.setItem(rateKey,JSON.stringify(rates))}catch{/* The current quote can still be shown. */}
    return rates
  })().finally(()=>{pending=undefined})
  try{return await pending}catch(error){if(saved)return saved;throw error}
}
