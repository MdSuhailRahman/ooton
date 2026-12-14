import {useEffect,useState} from 'react'
import {restoreBuiltInWallpaper} from './PersonalWallpapers'
import {clearVisits,forgetVisit,forgetVisitsInRange,useVisits,historyBounds,historyEntries} from './browsingHistory'
import {PageFrame,Empty,Confirm,type PageCategory} from './PageFrame'
import {DEFAULT_PREFS,Settings,settingsGroups,type Prefs} from './Overlays'
import {type InternalRoute} from './internalRoutes'
import type {BrowserTab} from './session'
import {bytes,progressLabel,useDownloads} from './ToolbarPopovers'
import SiteIcon from './SiteIcon'
import Icon,{type Glyph} from './Icons'
import {openImporter} from './ChromeImport'
import {Profiles} from './Profiles'
import PasswordPage from './PasswordPage'
import SoftwareUpdate from './SoftwareUpdate'
import {privacyOptions} from './privacyOptions'
import {parseHistoryQuery} from './productivity'
import './internal.css'

const historyGroups:PageCategory[]=[['All History','history'],['Today','sun'],['Yesterday','moon'],['Last 7 Days','calendar'],['Most Visited','star']]
const downloadGroups:PageCategory[]=[['All Downloads','download'],['Active','clock'],['Completed','check']]
const settingIcons:Glyph[]=['sun','split','globe','fingerprint','speed','spark']
const preferences:Record<string,(keyof Prefs)[]>={'Appearance':['theme','glassMaterial','blur','opacity','launchBackdrop','launchReaction'],'Tabs & Split View':['gesture','depth'],'New Tab & Discover':['wallpaperTheme','googleSuggestions','showNews','showStartAds','showForecast','temperatureUnit'],'Privacy & Biometrics':['shield','doNotTrack',...privacyOptions.map(option=>option.key)],'Performance':['eco']}
function History({open}:{open(url:string):void}){
  const [group,choose]=useState('All History'),[query,search]=useState(''),[confirm,setConfirm]=useState(false)
  const visits=useVisits(), all=historyEntries(visits,group), visible=historyEntries(visits,group,query)
  const formatter=new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'})
  return <PageFrame title="History" categories={historyGroups} group={group} choose={g=>{choose(g);setConfirm(false)}} query={query} search={search}
    action={<button className="ip-button" disabled={!all.length} onClick={()=>setConfirm(true)}>Clear History…</button>}>
    {confirm&&<Confirm title={group==='All History'||group==='Most Visited'?'Clear all browsing history?':'Clear visits in '+group.toLowerCase()+'?'} accept="Clear History" onClose={()=>setConfirm(false)} onAccept={()=>{const [from,to]=historyBounds(group);clearVisits(from,to);setConfirm(false)}}/>}
    {visible.length ? <div className="ip-rows">{visible.map((row,i)=><div key={row.url+'@'+row.time}>
      {row.day && row.day!==visible[i-1]?.day && <h2 className="ip-day">{row.day}</h2>}
      <div className="ip-history-row"><button className="ip-site" onClick={()=>open(row.url)}><span className="ip-favicon"><SiteIcon site={row} localOnly={!row.favicon}/></span><span className="ip-row-copy"><strong>{row.title}</strong><small>{new URL(row.url).hostname}</small></span></button>
      {group==='Most Visited'&&<small className="ip-count">{row.count} {row.count===1?'visit':'visits'}</small>}
      <time dateTime={new Date(row.time).toISOString()} title={new Date(row.time).toLocaleString()}>{formatter.format(row.time)}</time>
      <button className="ip-row-x" title="Remove visit" aria-label={'Remove '+row.title} onClick={()=>{
        if(group!=='Most Visited'){forgetVisit(row.url,row.time);return}
        const filter=parseHistoryQuery(query)
        forgetVisitsInRange(row.url,filter?.from??-Infinity,filter?.until??Infinity)
      }}><Icon name="stop" size={13}/></button></div>
    </div>)}</div>:<Empty icon="history" title={query?'No matching visits':'No visits in this period'} detail={query?undefined:'Pages you visit appear here.'}/>}
  </PageFrame>
}
function Downloads(){
  const [group,choose]=useState('All Downloads'),[query,search]=useState(''),[message,setMessage]=useState('')
  const items=useDownloads(), visible=items.filter(i=>(group==='Active'?!i.done:group==='Completed'?i.state==='completed':true)&&(i.filename+' '+(i.domain||'')).toLowerCase().includes(query.toLowerCase()))
  async function fileAction(id:string,kind:'open'|'reveal'){try{setMessage(await window.nativeBrowser?.downloads[kind](id)?'':'The file may have moved.')}catch{setMessage('The file could not be opened.')}}
  return <PageFrame title="Downloads" categories={downloadGroups} group={group} choose={choose} query={query} search={search}
    action={<button className="ip-button" disabled={!items.some(i=>i.done)} onClick={()=>{void window.nativeBrowser?.downloads.clear().catch(()=>setMessage('Could not clear downloads.'))}}>Clear List</button>}>
    {visible.length?<div className="ip-rows">{visible.map(i=><div className="ip-download-row" key={i.id}>
      <Icon name={/\.(zip|gz|7z)$/i.test(i.filename)?'archive':/\.(png|jpe?g|webp|heic)$/i.test(i.filename)?'photo':'file'} size={23}/>
      <div className="ip-row-copy"><strong>{i.filename}</strong><small>{[i.domain,i.done?(i.state==='completed'?bytes(i.received || i.total):progressLabel(i)):progressLabel(i)].filter(Boolean).join(' · ')}</small>
      {!i.done&&<progress aria-label={'Download progress for '+i.filename} max={i.total||1} value={i.total?i.received:undefined}/>}</div>
      {i.canReveal&&<button className="ip-button" onClick={()=>void fileAction(i.id,'reveal')}>Show in Finder</button>}
      {i.state==='completed'&&i.canOpen&&<button className="ip-button" onClick={()=>void fileAction(i.id,'open')}>Open</button>}</div>)}</div>:
      <Empty icon="download" title={query?'No matching downloads':group==='Active'?'No active downloads':'No downloads'} detail={window.nativeBrowser?'Files downloaded in this window appear here.':'Files opened in your phone browser appear in its downloads.'}/>}
    {message&&<p className="ip-notice" role="status">{message}</p>}
  </PageFrame>
}
function SettingsPage({prefs,onPrefs,onOpen,profile,profileSettings,onReplayLaunch}:Pick<Props,'prefs'|'onPrefs'|'onOpen'|'profile'|'profileSettings'|'onReplayLaunch'>){
  const [group,choose]=useState<string>('Appearance'),[query,search]=useState(''),[reset,setReset]=useState(false)
  useEffect(()=>{const show=()=>{choose('New Tab & Discover');search('news')};window.addEventListener('deepsearch-news-settings',show);return()=>window.removeEventListener('deepsearch-news-settings',show)},[])
  useEffect(()=>{
    const show = () => {choose('New Tab & Discover');search('wallpaper theme')}
    window.addEventListener('ooton-wallpaper-settings',show)
    return () => window.removeEventListener('ooton-wallpaper-settings',show)
  },[])
  useEffect(()=>{if(profileSettings&&profile)choose('Profiles')},[profileSettings])
  return <PageFrame title="Settings"  extra={window.nativeBrowser?.chromeImport&&<button onClick={openImporter}><Icon name="download" size={16}/>Import from Chrome</button>} categories={[...(profile?[['Profiles','workspaces'] as PageCategory]:[]),...settingsGroups.flatMap((s,i)=>s==='Privacy & AI' && !window.nativeBrowser?.screenQwen?.visualStatus ? [] : [[s,settingIcons[i]] as PageCategory]),...(window.nativeBrowser?.updates?[['Software Update','download'] as PageCategory]:[])]} group={group} choose={g=>{choose(g);search('');setReset(false)}} query={query} search={search}
    searchDisabled={group==='Profiles'||group==='Software Update'} action={group!=='Software Update' && group!=='Profiles' && group!=='Privacy & AI' && <button className="ip-button" onClick={()=>setReset(true)}>Reset…</button>}>
    {reset&&<Confirm title={'Restore default preferences for '+group+'?'} accept="Reset" onClose={()=>setReset(false)} onAccept={async()=>{
      if (group==='New Tab & Discover' && !await restoreBuiltInWallpaper()) {setReset(false);return}
      const keys=preferences[group];onPrefs({...prefs,...Object.fromEntries(keys.map(k=>[k,DEFAULT_PREFS[k]]))});setReset(false)}}/>}
    {group==='Software Update'?<SoftwareUpdate/>:group==='Profiles' && profile?<><Profiles profile={profile} edit/>{!profile.guest&&<button className="profile-replay" onClick={()=>onOpen('ooton://welcome')}>Replay Welcome Setup</button>}</>:<Settings group={group} query={query} prefs={prefs} onChange={onPrefs} onPasswords={()=>onOpen('ooton://passwords')} onReplayLaunch={onReplayLaunch}/>}
  </PageFrame>
}
interface Props {profile?:OotonProfile;profileSettings?:number;route:InternalRoute;prefs:Prefs;onPrefs(value:Prefs):void;sites:BrowserTab[];source?:string;visible:boolean;onOpen(url:string):void;onFill(login:string,origin:string,id:string):Promise<string>;onReplayLaunch():void}
export default function InternalPage(p:Props){
  if(p.route==='history')return <History open={p.onOpen}/>
  if(p.route==='downloads')return <Downloads/>
  if(p.route==='passwords')return <PasswordPage sites={p.sites} source={p.source} onFill={p.onFill} visible={p.visible}/>
  return <SettingsPage {...p}/>
}
