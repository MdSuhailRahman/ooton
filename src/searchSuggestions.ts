import type { Site } from './startSites'
import type { Visit } from './browsingHistory'

export type Suggestion={label:string;url:string;detail:string;kind:'search'|'site'}
export const googleSearch=(term:string)=>'https://www.google.com/search?q='+encodeURIComponent(term.trim())
export function searchSuggestions(query:string,pins:Site[],favorites:Site[],history:Visit[],remote:string[]):Suggestion[]{
  const term=query.trim(),needle=term.toLocaleLowerCase()
  if(!term)return []
  const first:Suggestion={label:term,url:googleSearch(term),detail:'Google Search',kind:'search'}
  const rows=[first],urls=new Set([first.url])
  function add(row:Suggestion){if(rows.length<6&&!urls.has(row.url)){urls.add(row.url);rows.push(row)}}
  function site(row:Site,detail:string){
    if(!(row.title+' '+row.url).toLocaleLowerCase().includes(needle))return
    try{
      const u=new URL(row.url)
      if(!['http:','https:'].includes(u.protocol))return
      if(/^([\w-]+\.)?google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(u.hostname)&&u.pathname==='/search'){
        const previous=u.searchParams.get('q')
        if(previous&&previous.toLocaleLowerCase().includes(needle))add({label:previous,url:googleSearch(previous),detail:'Recent search',kind:'search'})
      }else add({label:row.title||u.hostname,url:u.href,detail,kind:'site'})
    }catch{}
  }
  for(const [sites,detail] of [[favorites,'Favorite'],[pins,'Speed Dial'],[history,'History']] as const){
    for(const entry of sites){
      if(rows.length===6)return rows
      site(entry,detail)
    }
  }
  for(const label of remote){
    if(rows.length===6)break
    if(label.toLocaleLowerCase()!==needle)add({label,url:googleSearch(label),detail:'Google suggestion',kind:'search'})
  }
  return rows
}
