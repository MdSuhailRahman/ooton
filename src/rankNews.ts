import type { Site } from './startSites'
import type { Visit } from './browsingHistory'
import type { NewsFilter } from './newsPreferences'

const signals:Record<NewsTopic,RegExp>={
  'Tech & AI':/\b(tech|technology|ai|artificial intelligence|developer|code|software|hardware|apple|nvidia|github|figma|linear|openai|anthropic|microsoft|android|computing|arstechnica|wired|mdn|verge|programming)\b/i,
  Sports:/\b(sports?|football|soccer|cricket|basketball|formula ?1|f1|barcelona|barça|fcbarcelona|chess|nba|espn|tennis|fifa|uefa|olympics|racing)\b/i,
  Gaming:/\b(gam(es?|ing|er)|pcgamer|steam(powered)?|steampowered|minecraft|roblox|nintendo|playstation|xbox|polygon|twitch|ign|eurogamer|esports)\b/i,
  World:/\b(world|international|global|politics|diplomacy|economy|climate|reuters|aljazeera|united nations|bangladesh|dhaka|foreign affairs)\b/i,
}
const sources:Record<string,string>={'bbc.co.uk':'bbc','bbc.com':'bbc','theguardian.com':'guardian','arstechnica.com':'ars','pcgamer.com':'pcgamer'}
type Choices={filter:NewsFilter;hidden:string[];muted:string[];excluded:string[]}
const day=86_400_000
export function rankNews(stories:NewsStory[], pins:Site[], favorites:Site[], visits:Visit[], choices:Choices, now:number) {
  const weights:Record<string,number>={}, sourceWeights:Record<string,number>={}, interests=new Map<string,number>()
  function learn(site:Site, weight:number) {
    let address:URL
    try{address=new URL(site.url)}catch{return}
    const host=address.hostname.toLowerCase().replace(/^www\./,'')
    // Paths and titles stay inside this renderer. Query parameters are unnecessary for ranking.
    const phrase=(host+' '+address.pathname+' '+site.title).toLowerCase().replace(/[./_:-]+/g,' ')
    for(const [topic,match] of Object.entries(signals))if(match.test(phrase))weights[topic]=(weights[topic]||0)+weight
    const source=Object.entries(sources).find(([domain])=>host===domain||host.endsWith('.'+domain))?.[1]
    if(source)sourceWeights[source]=(sourceWeights[source]||0)+weight
    const words=new Set(phrase.match(/[\p{L}\d]{4,}/gu) || [])
    for(const word of words)if(!/^(https|www|news|home|page|watch|watching|articles|index|html|search|about|from|this|with|your|that)$/.test(word))interests.set(word,(interests.get(word)||0)+weight)
  }
  pins.forEach(s=>learn(s,2));favorites.forEach(s=>learn(s,3.5))
  visits.slice(0,90).forEach(v=>learn(v,1.4*Math.exp(-Math.max(0,now-v.time)/(day*12))))
  const hidden=new Set(choices.hidden), muted=new Set(choices.muted), excluded=new Set(choices.excluded)
  const candidates=stories.filter(s=>!hidden.has(s.id)&&!muted.has(s.source)&&!excluded.has(s.topic)&&
    (choices.filter==='For You'||choices.filter===s.topic)).map(story=>{
    const age=Math.max(0,now-story.published)/day
    const words=new Set((story.title+' '+story.tags.join(' ')).toLowerCase().match(/[\p{L}\d]{4,}/gu)||[])
    let match=0;for(const word of words)match+=Math.min(2,interests.get(word)||0)
    const score=8/(1+age*.75)-Math.log1p(age)+Math.min(5,Math.log1p(weights[story.topic]||0)*1.8)+
      Math.min(2.5,Math.log1p(sourceWeights[story.source]||0))+Math.min(3,match*.35)+(story.image ? .35 : 0)
    return {story,score}
  }).sort((a,b)=>b.score-a.score||b.story.published-a.story.published||a.story.id.localeCompare(b.story.id))
  const ranked:NewsStory[]=[]
  while(candidates.length&&ranked.length<48){
    let pick=0,best=-Infinity
    const recent=ranked.slice(-3)
    for(let i=0;i<candidates.length;i++){
      const {score,story}=candidates[i]
      if(score<best)break
      const value=score-recent.filter(s=>s.source===story.source).length*1.6-
        (choices.filter==='For You'?recent.filter(s=>s.topic===story.topic).length*2:0)
      if(value>best){pick=i;best=value}
    }
    ranked.push(candidates.splice(pick,1)[0].story)
  }
  return ranked
}
export function timeLabel(stamp:number,now:number) {
  const minutes=Math.max(0,Math.floor((now-stamp)/60000))
  if(minutes<1)return 'Just now'
  if(minutes<60)return minutes+'m ago'
  if(minutes<1440)return Math.floor(minutes/60)+'h ago'
  if(minutes<10080)return Math.floor(minutes/1440)+'d ago'
  return new Date(stamp).toLocaleDateString(undefined,{month:'short',day:'numeric',...(new Date(stamp).getFullYear()!==new Date(now).getFullYear()?{year:'numeric' as const}:{})})
}
