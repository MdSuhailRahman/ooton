import {phoneKey,phoneProfile} from './mobileProfile'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {isTabURL} from '../electron/tab-url.cjs'
import ChromeClover from './ChromeClover'
import OpticalGlass from './OpticalGlass'
import PrivacyShield from './PrivacyShield'
import Pages, { type PagesApi, type PagePatch } from './Pages'
import Home from './Home'
import {usePersonalWallpapers} from './PersonalWallpapers'
import { selectWallpaper, wallpaperThemes } from './wallpapers'
import LaunchReveal from './LaunchReveal'
import {launchBackdrops, launchReactions, shouldReveal} from './launch'
import GhostDock from './GhostDock'
import { DEFAULT_PREFS, Drawer, type Prefs } from './Overlays'
import {recentTabs} from './recentTabs'
import { assignGroup, updateGroup, restoreClosed, home, newTab, moveTab, removeTab, resolveAddress, initialSession, saveSession, type Workspace } from './session'
import { startAmbience } from './ambience'
import Icon, { type Glyph } from './Icons'
import TabSpine from './TabSpine'
import {useForecast} from './useForecast'
import { BrowserTools, fillSaved, originOf, passwordError, type ToolPanel } from './BrowserTools'
import { saveSite, seedStartSites, useStartData } from './startSites'
import { internalRoute, internalTitles, internalURL, isWebsite, type InternalRoute } from './internalRoutes'
import ChromeImport,{useMirror} from './ChromeImport'
import {ProfileIcon,Profiles} from './Profiles'
import Welcome from './Welcome'
import {focusPresets,seedWorkspaceTabs} from './welcomePresets'
import InternalPage from './InternalPage'
import UltraCapsule from './UltraCapsule'
import { DownloadControls, QuickLogins, ToolbarPopover } from './ToolbarPopovers'
import MobileTabs from './MobileTabs'
import {recordVisit} from './browsingHistory'
import CommandPalette, {isOmniboxQuery, OmniboxResults} from './CommandPalette'
import {QuickPeek,Reader} from './ProductivitySheets'
import ToolDialog from './ToolDialog'
import type {PaletteHit} from './palette'
import {pairKey,readPairs,restorePair,reusablePage} from './splitPairs'
import {googleSearch} from './searchSuggestions'
import './productivity.css'
import './shell.css'
import './mobile.css'
import './top-islands.css'
import './glass-material.css'
import './chrome-controls.css'
import {useRailOverlap} from './railOverlap'
import {useRailPeek} from './railPeek'
import PinChrome from './PinChrome'
import {LayoutControl,useTabLayout} from './TabLayout'
import './horizontal.css'
import {android,phonePages} from './MobilePage'
import {PhoneSheet,useThumbBar,type Sheet} from './PhoneSheet'
import './thumb.css'
import './tab-tools.css'

type Command = NativeCommand
type Overlay = 'profiles' | 'tutor' | 'workspace-menu' | 'import' | 'drawer' | 'quick' | 'downloads' | 'palette' | 'reader' | 'peek' | ToolPanel
type Location = {url:string; segment?:string; ultra?:boolean}
type Travel = {past:Location[]; future:Location[]}
const clamp = (n:number,min:number,max:number) => Math.min(max,Math.max(min,n))

function restorePrefs():Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(phoneKey('untitled.settings.v1')) || 'null')
    if (!saved) return DEFAULT_PREFS
    const p = {...DEFAULT_PREFS}
    if (saved.theme === 'system' || saved.theme === 'daylight' || saved.theme === 'obsidian') p.theme = saved.theme
    if (launchBackdrops.includes(saved.launchBackdrop)) p.launchBackdrop = saved.launchBackdrop
    if (launchReactions.includes(saved.launchReaction)) p.launchReaction = saved.launchReaction
    if (saved.glassMaterial==='system') p.glassMaterial='system'
    if (wallpaperThemes.includes(saved.wallpaperTheme)) p.wallpaperTheme = saved.wallpaperTheme
    if (['edge','fan','keyboard'].includes(saved.gesture)) p.gesture = saved.gesture
    if (Number.isFinite(saved.blur)) p.blur = saved.appearanceVersion!==2 && saved.blur===26 ? 32 : clamp(saved.blur,0,80)
    if (Number.isFinite(saved.opacity)) p.opacity = clamp(saved.opacity,0,1)
    if (Number.isFinite(saved.depth)) p.depth = clamp(saved.depth,0,1)
    if (saved.temperatureUnit === 'F') p.temperatureUnit = 'F'
    for (const k of ['fingerprint','privateNetwork','rejectCookies','eco','shield','doNotTrack','showStartAds','showNews','googleSuggestions','showForecast','phoneDoodles'] as const) if (typeof saved[k] === 'boolean') p[k] = saved[k]
    return p
  } catch { return DEFAULT_PREFS }
}

function compactAddress(url:string) {
  if (home(url)) return ''
  if (!isWebsite(url)) return url
  try {
    const u = new URL(url)
    return u.host + ((u.pathname === '/' && !u.search && !u.hash) ? '' : u.pathname + u.search + u.hash)
  } catch { return url }
}

export default function App({initialProfile}:{initialProfile?:OotonProfile}) {
  const [sheet,setSheet]=useState<Sheet|null>(null)
  const [overview,setOverview]=useState(false)
  const [phone,setPhone]=useState(()=>matchMedia('(max-width:767.98px)').matches)
  useEffect(()=>{const media=matchMedia('(max-width:767.98px)');const change=()=>{setPhone(media.matches);if(!media.matches){setOverview(false);setSheet(null)}else setOverlay(current=>current==='workspace-menu'?null:current)};media.addEventListener('change',change);return()=>media.removeEventListener('change',change)},[])
  const [s,setSession] = useState(()=>initialSession(initialProfile))
  const [pairs,setPairs]=useState(readPairs)
  useEffect(()=>{
    const changed=(e:StorageEvent)=>{if(e.key===pairKey || e.key===null)setPairs(readPairs())}
    window.addEventListener('storage',changed)
    return ()=>window.removeEventListener('storage',changed)
  },[])
  const [profile,setProfile]=useState<OotonProfile|undefined>(initialProfile)
  const [launchRun,setLaunchRun]=useState<number|null>(()=>shouldReveal(initialProfile)?0:null)
  const finishLaunch=useCallback(()=>setLaunchRun(null),[])
  const replayLaunch=useCallback(()=>setLaunchRun(current=>(current??0)+1),[])
  useEffect(()=>window.nativeBrowser?.profiles?.subscribe(setProfile),[])
  const [profileSettings,setProfileSettings]=useState(0)
  useEffect(()=>{if(profile?.importRequested&&!profile.hasCompletedOnboarding&&!sessionStorage.getItem('ooton.import-offered')){sessionStorage.setItem('ooton.import-offered','1');setOverlay('import')}},[profile])
  useMirror(s.workspace)
  useEffect(()=>{const show=()=>setOverlay('import');window.addEventListener('deepsearch-import',show);return()=>window.removeEventListener('deepsearch-import',show)},[])
  const [prefs,setPrefs] = useState(restorePrefs)
  const [systemDark,setSystemDark]=useState(()=>matchMedia('(prefers-color-scheme: dark)').matches)
  const [fullscreen,setFullscreen]=useState(false)
  const appearance=prefs.theme==='system'?(systemDark?'obsidian':'daylight'):prefs.theme
  const [overlay,setOverlay] = useState<Overlay|null>(null)
  const [peekUrl,setPeekUrl]=useState('')
  const [readerGuest,setReaderGuest]=useState<number>()
  const [dock,setDock] = useState({open:false,velocity:0})
  const [pane,setPane] = useState('')
  const [editing,setEditing] = useState(false)
  const [draft,setDraft] = useState('')
  const [error,setError] = useState('')
  const [sound,setSound] = useState(false)
  const [message,setMessage] = useState('')
  const keyButton = useRef<HTMLButtonElement>(null)
  const [pageRevision,setPageRevision] = useState<Record<string, number>>({})
  const {favorites, wallpaper} = useStartData()
  const {collection:personalWallpapers} = usePersonalWallpapers()
  const [loadedIds,setLoadedIds] = useState<Set<string>>(() => new Set())
  const pages = useRef<PagesApi>(null)
  const [downloading,setDownloading]=useState(false)
  const [visualBusy,setVisualBusy]=useState(false)
  const [visualActive,setVisualActive]=useState(false)
  const [qwenBusy,setQwenBusy]=useState(false)
  const tutorQuestion=useRef('')
  const visualToken = useRef('')
  useEffect(()=>window.nativeBrowser?.screenQwen?.onVisualEnded?.(token=>{
    if(visualToken.current!==token)return
    visualToken.current=''
    setVisualActive(false)
    setVisualBusy(false)
  }),[])
  const clearVisual = useCallback(()=>{
    const token=visualToken.current; visualToken.current=''
    setVisualBusy(false)
    setVisualActive(false)
    if (token) void window.nativeBrowser?.screenQwen?.clearVisual(token).catch(()=>{})
  },[])
  const input = useRef<HTMLInputElement>(null)
  const [chromePeek,setChromePeek] = useState(false)
  const peekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(()=>()=>clearTimeout(peekTimer.current),[])
  const fanTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [closedTabs]=useState(()=>recentTabs<Travel>(initialProfile??{id:phoneProfile.id,guest:false}))
  useEffect(()=>{
    const clear=(event:Event)=>{
      const {since,until}=(event as CustomEvent).detail
      closedTabs.clear(since,until)
    }
    window.addEventListener('ooton-clear-recent',clear)
    return ()=>window.removeEventListener('ooton-clear-recent',clear)
  },[closedTabs])
  const travel = useRef(new Map<string,Travel>())
  const managerSources = useRef(new Map<string,string>())
  const command = useRef<(c:Command)=>void>(()=>{})
  const ignoreEdge = useRef(0)
  const sessionRef = useRef(s)
  sessionRef.current = s

  const activeId = s.selected[s.workspace]!
  const splitId = s.splits[s.workspace]
  const targetId = splitId && pane === splitId ? splitId : activeId
  const target = s.tabs.find(t=>t.id===targetId)!
  useLayoutEffect(()=>clearVisual,[targetId,target.url,clearVisual])
  useLayoutEffect(()=>{setOverlay(current=>current==='reader'||current==='peek'||current==='tutor'?null:current)},[targetId,target.url])
  useLayoutEffect(()=>{window.nativeBrowser?.activePageChanged()},[targetId,target.url])
  const currentGroup = useMemo(()=>s.tabs.filter(t=>t.workspace===s.workspace),[s.tabs,s.workspace])
  const websites = useMemo(()=>currentGroup.filter(tab=>isWebsite(tab.url)).sort((a,b)=>b.touched-a.touched),[currentGroup])
  const openSites = useMemo(() => websites.map(tab => ({
    title: tab.title || compactAddress(tab.url), url: tab.url, favicon: tab.favicon,
  })), [websites])
  const thumb=useThumbBar(phone,targetId+'|'+target.url,editing||!!overlay||overview||!!sheet,()=>{clearChrome();setSheet('Tools')})
  const onHome = home(target.url)
  // A pair of mobile New Tab pages shares the topmost clock.
  const forecastPane = currentGroup.some(tab=>tab.id===activeId&&home(tab.url)) ? activeId
    : currentGroup.find(tab=>tab.id===splitId&&home(tab.url))?.id
  const hasNewTab = !!forecastPane
  const weather = useForecast(!phone || (prefs.showForecast && hasNewTab))
  const route = internalRoute(target.url)
  const isLocal = onHome || !!route
  const tabLayout=useTabLayout(profile?.id??phoneProfile.id,profile?.guest)
  const horizontal=tabLayout.layout==='horizontal'&&!phone
  const rails=useRailPeek(initialProfile?.id??phoneProfile.id,horizontal)
  const autoRails=!phone&&!isLocal&&!rails.pinned
  const covered=useRailOverlap(autoRails,activeId,splitId,horizontal)
  const savedFavorite = favorites.find(row=>row.url===target.url)
  const selectedPage=useRef({id:targetId,url:target.url})
  selectedPage.current={id:targetId,url:target.url}
  const deferred = useMemo(()=>new Set(s.tabs.filter(t=>t.id!==activeId && t.id!==splitId && !loadedIds.has(t.id)).map(t=>t.id)),[s.tabs,activeId,splitId,loadedIds])

  useEffect(()=>{
    const blur=()=>setDock({open:false,velocity:0})
    window.addEventListener('blur',blur)
    return ()=>window.removeEventListener('blur',blur)
  },[])
  useEffect(()=>{
    if(!message)return
    const timer=setTimeout(()=>setMessage(''),3500)
    return ()=>clearTimeout(timer)
  },[message])
  useEffect(()=>{
    if (!sound) return
    try { return startAmbience() } catch { setSound(false) }
  },[sound])
  useEffect(()=>{
    try {localStorage.setItem(phoneKey('untitled.settings.v1'),JSON.stringify({...prefs,appearanceVersion:2}))} catch {}
  },[prefs])
  useEffect(()=>{
    void window.nativeBrowser?.setPrivacy({shield:prefs.shield,doNotTrack:prefs.doNotTrack,fingerprint:prefs.fingerprint,privateNetwork:prefs.privateNetwork,rejectCookies:prefs.rejectCookies})
  },[prefs.shield,prefs.doNotTrack,prefs.fingerprint,prefs.privateNetwork,prefs.rejectCookies])
  useEffect(()=>{
    const sync=(event:StorageEvent)=>{
      if(event.key!==null && event.key!==phoneKey('untitled.settings.v1'))return
      const saved=restorePrefs()
      setPrefs(prev=>(Object.keys(DEFAULT_PREFS) as (keyof Prefs)[]).every(key=>prev[key]===saved[key])?prev:saved)
    }
    window.addEventListener('storage',sync);return ()=>window.removeEventListener('storage',sync)
  },[])
  useEffect(()=>{
    void window.nativeBrowser?.setTheme(prefs.theme==='system'?'system':prefs.theme==='daylight'?'light':'dark')
  },[prefs.theme])
  useLayoutEffect(()=>{document.documentElement.dataset.theme=appearance},[appearance])
  useEffect(()=>{
    const query=matchMedia('(prefers-color-scheme: dark)')
    const update=()=>setSystemDark(query.matches)
    update();query.addEventListener('change',update)
    return ()=>query.removeEventListener('change',update)
  },[])
  useEffect(()=>{
    const api=window.nativeBrowser
    if(!api)return
    let live=true,changed=false
    const unsubscribe=api.onFullscreen(value=>{changed=true;setFullscreen(value)})
    void api.fullscreen().then(value=>{if(live&&!changed)setFullscreen(value)})
    return ()=>{live=false;unsubscribe()}
  },[])

  // Persist only navigation metadata. Thumbnails and guest documents stay in memory.
  useEffect(()=>{
    const timer=setTimeout(()=>saveSession(s),250)
    return ()=>clearTimeout(timer)
  },[s])
  useEffect(()=>{
    const flush=()=>saveSession(sessionRef.current)
    window.addEventListener('pagehide',flush)
    return ()=>window.removeEventListener('pagehide',flush)
  },[])
  // Only defer tabs that have never been opened in this session. Once mounted,
  // the guest owns its live document until the user navigates or closes it.
  useLayoutEffect(() => {
    const needed = prefs.eco ? [activeId, splitId].filter((id):id is string => !!id) : s.tabs.map(tab => tab.id)
    setLoadedIds(previous => needed.every(id => previous.has(id)) ? previous : new Set([...previous, ...needed]))
  }, [activeId, splitId, prefs.eco, s.tabs])

  const patch = useCallback((id:string,p:PagePatch)=>{
    setSession(prev=>{
      const old=prev.tabs.find(t=>t.id===id)
      if(!old || Object.entries(p).every(([key,val])=>old[key as keyof typeof old]===val)) return prev
      return {...prev,tabs:prev.tabs.map(t=>t.id===id?{...t,...p,id:t.id}:t)}
    })
  },[])
  const hideDock = useCallback(()=>{
    clearTimeout(fanTimer.current)
    ignoreEdge.current=performance.now()+320
    setDock(prev=>prev.open?{...prev,open:false}:prev)
  },[])
  function clearChrome() {
    setSheet(null)
    setOverview(false)
    hideDock();setOverlay(null);setEditing(false);setError('');input.current?.blur()
  }
  function showDock(velocity=0) {
    if(phone){setOverview(v=>!v);return}
    if(overlay) return
    clearTimeout(fanTimer.current)
    if(!dock.open) {
      for (const tab of currentGroup) {
        if ((tab.id === activeId || tab.id === splitId) && !home(tab.url)) void pages.current?.capture(tab.id)
      }
      setEditing(false);input.current?.blur()
      setDock({open:true,velocity})
    }
  }
  function gesture(_source:'edge'|'swipe',velocity:number) {
    if(prefs.gesture==='edge' && performance.now()>ignoreEdge.current) showDock(velocity)
  }
  function switchWorkspace(workspace:Workspace) {
    if(workspace===s.workspace) return
    clearChrome();setPane('')
    setSession(prev=>{
      if(prev.selected[workspace]) return {...prev,workspace}
      const tab=newTab(workspace)
      return {...prev,workspace,tabs:[...prev.tabs,tab],selected:{...prev.selected,[workspace]:tab.id}}
    })
  }
  function createTab(url='',selectAddress=false,previewId?:number) {
    clearChrome();setPane('')
    if(!window.nativeBrowser&&isWebsite(url)){
      if(!android){if(!phone||/^(www\.)?(google\.com|duckduckgo\.com)$/.test(new URL(url).hostname))window.open(url,'_blank','noopener,noreferrer')
        recordVisit(url,new URL(url).hostname)}
    }
    const tab={...newTab(s.workspace,url),previewId}
    if(url) travel.current.set(tab.id,{past:[{url:''}],future:[]})
    setSession(prev=>({...prev,tabs:[...prev.tabs,tab],selected:{...prev.selected,[tab.workspace]:tab.id},splits:{...prev.splits,[tab.workspace]:undefined}}))
    if(selectAddress) requestAnimationFrame(()=>{input.current?.focus();input.current?.select()})
  }
  function openShortcutSplit(sourceId:string,url:string){
    clearChrome();
    const tab=newTab(s.workspace,url);
    setSession(prev=>({...prev,tabs:[...prev.tabs,tab],selected:{...prev.selected,[s.workspace]:sourceId},splits:{...prev.splits,[s.workspace]:tab.id}}));
    setPane(tab.id);
  }
  function closeTab(id:string) {
    const current=sessionRef.current
    const tab=current.tabs.find(t=>t.id===id)
    if(!tab)return
    const ws=tab.workspace,preview=tab.previewId
    const rows=current.tabs.filter(t=>t.workspace===ws)
    const index=rows.indexOf(tab)
    const blank=rows.length===1?newTab(ws):undefined
    const secondary=current.splits[ws]===id
    const partner=secondary?current.selected[ws]:current.selected[ws]===id?current.splits[ws]:undefined
    const bookmarks=pages.current?.saveBookmarks(id) ?? []
    const history=bookmarks.find(([key])=>key===id+':'+(tab.segment??''))?.[1].history
    const location=history?.entries[history.index]
    closedTabs.push({index,partner,secondary,placeholder:blank?.id,tab:{...tab,url:location?.url??tab.url,
      title:location?.title||tab.title,thumbnail:undefined,previewId:undefined,loading:false,playing:false},
      trail:travel.current.get(id),bookmarks})
    if(preview)window.nativeBrowser?.previewControl(preview,'close')
    setSession(prev=>removeTab(prev,id,blank))
    travel.current.delete(id);managerSources.current.delete(id)
    setPageRevision(prev=>{const next={...prev};delete next[id];return next})
    setLoadedIds(prev=>{const next=new Set(prev);next.delete(id);return next})
  }
  function reopenTab(){
    let closed=closedTabs.pop()
    const existing=new Set(sessionRef.current.tabs.map(t=>t.id))
    while(closed&&existing.has(closed.tab.id))closed=closedTabs.pop()
    if(!closed){setMessage('No recently closed tabs.');return}
    const entry=closed
    clearChrome();setPane('')
    if(entry.trail)travel.current.set(entry.tab.id,entry.trail)
    pages.current?.recoverBookmarks(entry.bookmarks)
    setSession(prev=>restoreClosed(prev,entry))
    requestAnimationFrame(()=>pages.current?.focusPane(entry.tab.id))
  }
  function selectTab(id:string) {
    clearChrome();setPane('')
    setSession(prev=>({...prev,selected:{...prev.selected,[prev.workspace]:id},splits:{...prev.splits,[prev.workspace]:undefined},
      tabs:prev.tabs.map(t=>t.id===id?{...t,touched:Date.now()}:t)}))
  }
  function selectSpineTab(id:string) {
    if (!splitId) { selectTab(id); return }
    clearChrome()
    if (id===activeId || id===splitId) { pages.current?.focusPane(id); return }
    setSession(prev=>({...prev,
      ...(targetId===splitId ? {splits:{...prev.splits,[prev.workspace]:id}} : {selected:{...prev.selected,[prev.workspace]:id}}),
      tabs:prev.tabs.map(t=>t.id===id?{...t,touched:Date.now()}:t)}))
    requestAnimationFrame(()=>pages.current?.focusPane(id))
  }
  function returnToStart() {
    const visibleHome = currentGroup.find(t=>(t.id===activeId || t.id===splitId) && home(t.url))
    const existing = onHome ? target : visibleHome ?? currentGroup.find(t=>home(t.url))
    if (!existing && !splitId) { createTab(); return }
    const tab = existing ?? newTab(s.workspace)
    if (existing) selectSpineTab(tab.id)
    else {
      clearChrome()
      setSession(prev=>({...prev,tabs:[...prev.tabs,tab],
        ...(targetId===splitId ? {splits:{...prev.splits,[prev.workspace]:tab.id}} : {selected:{...prev.selected,[prev.workspace]:tab.id}})}))
    }
    requestAnimationFrame(()=>{
      pages.current?.focusPane(tab.id)
      document.querySelector(`[data-tab-id="${CSS.escape(tab.id)}"] .start-scroll`)?.scrollTo({
        top:0, behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',
      })
    })
  }
  function tabMenuAction(id:string,action:TabMenuAction) {
    const current=sessionRef.current
    const group=current.tabs.filter(t=>t.workspace===current.workspace)
    const index=group.findIndex(t=>t.id===id)
    if(index<0)return
    if(action==='reopen'){reopenTab();return}
    if(action==='mute'){patch(id,{muted:!group[index].muted});return}
    if(action==='new'){createTab('',true);return}
    if(action==='duplicate'){createTab(group[index].url);return}
    if(action==='close'){closeTab(id);return}
    if(action==='up'||action==='down'){
      const other=group[index+(action==='up'?-1:1)]
      if(other)setSession(prev=>moveTab(prev,id,other.id,action==='down'))
      return
    }
    if(id===activeId||id===splitId){split();return}
    clearChrome();setPane(id)
    setSession(prev=>({...prev,splits:{...prev.splits,[prev.workspace]:id}}))
    requestAnimationFrame(()=>pages.current?.focusPane(id))
  }
  function stack(id:string) {
    let trail=travel.current.get(id)
    if(!trail){trail={past:[],future:[]};travel.current.set(id,trail)}
    return trail
  }
  function showLocation(id:string, location:Location) {
    const preview=s.tabs.find(tab=>tab.id===id)?.previewId
    if(preview)window.nativeBrowser?.previewControl(preview,'close')
    const {url,segment}=location
    const route=internalRoute(url)
    patch(id,{url,segment,ultra:location.ultra,previewId:undefined,title:route?internalTitles[route]:home(url)?'New Tab':compactAddress(url),
      playing:false,favicon:'',tint:'',thumbnail:'',loading:!!window.nativeBrowser && isWebsite(url),canForward:false,canBack:false})
  }
  function navigate(value:string,id=targetId,fromUltra=false) {
    let url:string
    try {url=resolveAddress(value)} catch(e) {setError(e instanceof Error?e.message:'Check the address.');return}
    const tab=s.tabs.find(t=>t.id===id)
    if(!tab || (!url && !fromUltra))return
    clearChrome()
    const trail=stack(id)
    trail.future=[]
    if(!window.nativeBrowser&&isWebsite(url)){
      if(!android){if(!phone||/^(www\.)?(google\.com|duckduckgo\.com)$/.test(new URL(url).hostname))window.open(url,'_blank','noopener,noreferrer')
        recordVisit(url,new URL(url).hostname)}
    }
    if(!tab.previewId && window.nativeBrowser && isWebsite(tab.url) && isWebsite(url) && pages.current?.focusedId()===id) {pages.current.navigate(url);return}
    if(tab.url===url)return
    trail.past.push({url:tab.url,segment:tab.segment,ultra:tab.ultra})
    showLocation(id,{url,segment:isWebsite(url)?crypto.randomUUID():undefined,ultra:fromUltra && isWebsite(url) || undefined})
  }
  function go(direction:'past'|'future',id=targetId) {
    const target=s.tabs.find(t=>t.id===id)
    if(!target || !(direction==='past'?target.canBack:target.canForward) && !travel.current.get(id)?.[direction].length)return false
    pages.current?.focusPane(id)
    clearChrome()
    if(target.previewId && (direction==='past'?target.canBack:target.canForward)){
      window.nativeBrowser?.previewControl(target.previewId,direction==='past'?'back':'forward');return true
    }
    if(isWebsite(target.url) && (direction==='past'?target.canBack:target.canForward)){
      if(android)void phonePages.control({id,action:direction==='past'?'back':'forward'})
      else if(direction==='past')pages.current?.back();else pages.current?.forward()
      return true
    }
    const trail=stack(id)
    const location=trail[direction].pop()
    if(!location)return false
    trail[direction==='past'?'future':'past'].push({url:target.url,segment:target.segment,ultra:target.ultra})
    showLocation(id,location)
    return true
  }
  function reload() {
    if(android&&isWebsite(target.url)){void phonePages.control({id:target.id,action:'reload'});return}
    if(target.previewId){window.nativeBrowser?.previewControl(target.previewId,'reload');return}
    if(route)setPageRevision(prev=>({...prev,[targetId]:(prev[targetId]??0)+1}))
    else if(!onHome)pages.current?.reload()
  }
  function openInternal(kind:InternalRoute) {
    const url=internalURL(kind)
    const existing=currentGroup.find(tab=>tab.url===url)
    const page=existing ?? (onHome?target:newTab(s.workspace,url))
    if(kind==='passwords' && isWebsite(target.url))managerSources.current.set(page.id,target.id)
    if(existing){selectSpineTab(existing.id);return}
    if(onHome){navigate(url);return}
    clearChrome()
    setPane(page.id)
    setSession(prev=>({...prev,tabs:[...prev.tabs,page],
      ...(splitId && targetId===splitId ? {splits:{...prev.splits,[s.workspace]:page.id}} : {selected:{...prev.selected,[s.workspace]:page.id}})}))
    requestAnimationFrame(()=>pages.current?.focusPane(page.id))
  }
  async function fillFromManager(login:string, origin:string, id:string) {
    const website=websites.find(tab=>tab.id===id && originOf(tab.url)===origin)
    if(!website)return 'Open the matching sign-in page first.'
    selectSpineTab(id)
    await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
    for(let attempt=0;attempt<80;attempt++){
      if(selectedPage.current.id!==id || originOf(selectedPage.current.url)!==origin)return 'Autofill cancelled because the selected page changed.'
      const guest=pages.current?.guestId(id,origin)
      if(guest!==undefined){
        try {const result=await fillSaved(login,guest);setMessage(result);return result}
        catch(error){const result=passwordError(error);setMessage(result);return result}
      }
      await new Promise(resolve=>setTimeout(resolve,75))
    }
    const result='The website is still loading. Use the toolbar key when its sign-in form is ready.'
    setMessage(result);return result
  }
  async function revealDownload(id:string) {
    try {if(await window.nativeBrowser?.downloads.reveal(id))return} catch { /* The file may have been moved. */ }
    setMessage('The download location is unavailable.')
  }
  function split() {
    clearChrome(); setPane('')
    setSession(prev=>{
      const ws=prev.workspace
      if(prev.splits[ws]) return {...prev,splits:{...prev.splits,[ws]:undefined}}
      const primary=prev.tabs.find(t=>t.id===prev.selected[ws])!
      const candidates=prev.tabs.filter(t=>t.workspace===ws && t.id!==primary.id).sort((a,b)=>Number(home(a.url))-Number(home(b.url))||b.touched-a.touched)
      const other=candidates[0]??newTab(ws,primary.url)
      return {...prev,tabs:candidates.length?prev.tabs:[...prev.tabs,other],splits:{...prev.splits,[ws]:other.id}}
    })
  }
  function showOverlay(kind:Overlay) {
    hideDock();setEditing(false);input.current?.blur()
    setOverlay(prev=>prev===kind?null:kind)
  }
  function toggleFavorite() {
    if (isLocal) { showOverlay('favorites'); return }
    try {
      saveSite('favorites', s.workspace, savedFavorite ? null : {url:target.url,title:target.title || compactAddress(target.url),favicon:target.favicon},savedFavorite)
      setMessage(savedFavorite ? 'Removed from Favorites.' : 'Saved to Favorites.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not save favorite.') }
  }
  const overlayOrigin=useRef<HTMLElement|null>(null)
  function rememberFocus(){
    const node=document.activeElement
    overlayOrigin.current=node instanceof HTMLElement && node!==document.body && !node.closest('dialog')?node:null
  }
  function dismissTool(){
    const node=overlayOrigin.current
    setOverlay(null)
    requestAnimationFrame(()=>{
      if(document.querySelector('dialog[open]'))return
      if(node?.isConnected)node.focus({preventScroll:true})
      else if(pages.current?.guestId(targetId)!==undefined)pages.current.focus()
      else document.querySelector<HTMLInputElement>('.np-primary .start-search input')?.focus({preventScroll:true})
    })
  }
  function spotlight() {
    if(overlay==='palette'){dismissTool();return}
    if(document.querySelector('dialog[open]')&&overlay!=='reader'&&overlay!=='peek')return
    rememberFocus();clearChrome()
    setOverlay('palette')
  }
  const leftURL=s.tabs.find(t=>t.id===activeId)?.url,rightURL=s.tabs.find(t=>t.id===splitId)?.url
  const pairActions:PaletteHit[]=[]
  if(reusablePage(leftURL) && reusablePage(rightURL))
    pairActions.push({id:'save-pair',kind:'Command',title:'Save this pair',detail:'Name these two pages',url:''})
  for(const pair of pairs){
    pairActions.push({id:pair.id,kind:'Pair',title:pair.name,detail:pair.left+' · '+pair.right,url:''})
    pairActions.push({id:'remove-pair:'+pair.id,kind:'Command',title:'Remove pair '+pair.name,detail:'Remove the saved shortcut',url:''})
  }
  function savePair(name:string){
    if(!reusablePage(leftURL)||!reusablePage(rightURL))return 'Open two pages in Split View first.'
    const saved=readPairs()
    if(saved.some(p=>p.name.toLowerCase()===name.toLowerCase()))return 'A pair already uses this name.'
    const next=[{id:crypto.randomUUID(),name,left:leftURL,right:rightURL,ratio:pages.current?.splitRatio()??.5},...saved]
    try {localStorage.setItem(pairKey,JSON.stringify(next));setPairs(next);setMessage('Saved '+name);return ''}
    catch {return 'Could not save this pair to the profile.'}
  }
  function choosePalette(row:PaletteHit){
    if(row.kind==='Pair'){
      const pair=pairs.find(p=>p.id===row.id)
      if(pair){clearChrome();setPane('');setSession(prev=>restorePair(prev,pair));pages.current?.restoreRatio(pair.ratio)}
      return
    }
    if(row.kind==='Command' && row.id.startsWith('remove-pair:')){
      const next=readPairs().filter(p=>p.id!==row.id.slice('remove-pair:'.length))
      try{localStorage.setItem(pairKey,JSON.stringify(next));setPairs(next);clearChrome();setMessage('Removed saved pair.')}
      catch{setMessage('Could not remove this pair.')}
      return
    }
    if(row.id==='chrome-import' && row.kind==='Page'){setOverlay('import');return}
    if(row.kind==='Page'){const page=internalRoute(row.url);if(page){clearChrome();openInternal(page)}return}
    if(row.kind!=='Tab'){navigate(row.url);return}
    const tab=s.tabs.find(t=>t.id===row.id);if(!tab)return
    if(tab.workspace===s.workspace){selectSpineTab(tab.id);return}
    clearChrome();const secondary=s.splits[tab.workspace]===tab.id;setPane(secondary?tab.id:'')
    setSession(prev=>({...prev,workspace:tab.workspace,selected:secondary?prev.selected:{...prev.selected,[tab.workspace]:tab.id},tabs:prev.tabs.map(t=>t.id===tab.id?{...t,touched:Date.now()}:t)}))
    requestAnimationFrame(()=>pages.current?.focusPane(tab.id))
  }
  function readerMode(){
    if(overlay==='reader'){dismissTool();return}
    const id=pages.current?.guestId(targetId);if(id===undefined||!window.nativeBrowser?.readArticle){setMessage('Open an article in a browser tab to use Reader.');return}
    rememberFocus();clearChrome();setReaderGuest(id);setOverlay('reader')
  }
  function railButton(label:string, glyph:Glyph, action:()=>void, selected=false) {
    return <button className={'rail-hit'+(selected?' selected':'')} aria-label={label} aria-pressed={selected} onClick={action}>
      <Icon name={glyph} size={20}/><span className="rail-tip" aria-hidden="true">{label}</span></button>
  }
  async function explainPage(guestId:number, url:string, question:string) {
    const api=window.nativeBrowser?.screenQwen
    if(!api?.visualExplain)return
    clearVisual()
    const token=crypto.randomUUID()
    visualToken.current=token
    setVisualBusy(true)
    setVisualActive(true)
    clearChrome()
    try {
      const result=await api.visualExplain(guestId,token,url,question.trim().slice(0,1600))
      if (visualToken.current!==token) return
      setVisualBusy(false)
      if (result.error || result.cancelled) {
        visualToken.current=''
        setVisualActive(false)
      }
      if (result.error) setMessage(result.error)
      window.dispatchEvent(new Event('deepsearch-visual-status'))
    } catch {if (visualToken.current===token) {clearVisual();setMessage('The page changed before the explanation could open.')}}
  }
  function openTutorPicker(question=''){
    tutorQuestion.current=question
    rememberFocus();clearChrome();setOverlay('tutor')
  }
  function explainVisually(question=''){
    if(onHome){openTutorPicker(question);return}
    const guestId=pages.current?.guestId(targetId)
    if(!window.nativeBrowser?.screenQwen?.visualExplain || guestId===undefined){
      setMessage('Open a webpage, then choose Visual Explain.');return
    }
    return explainPage(guestId,target.url,question)
  }
  function toggleTutor(){
    if(overlay==='tutor'){dismissTool();return}
    if(visualToken.current){clearVisual();return}
    if(isLocal){openTutorPicker();return}
    void explainVisually()
  }
  async function chooseTutorPage(id:string,url:string){
    const question=tutorQuestion.current
    selectSpineTab(id)
    await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
    for(let attempt=0;attempt<80;attempt++){
      if(selectedPage.current.id!==id || selectedPage.current.url!==url)return
      const guest=pages.current?.guestId(id,originOf(url))
      if(guest!==undefined){await explainPage(guest,url,question);return}
      await new Promise(resolve=>setTimeout(resolve,75))
    }
    setMessage('The webpage is still loading. Use Visual Explain when it is ready.')
  }
  command.current=c=>{
    if(typeof c!=='string') {
      if(c.type==='tab-media'||c.type==='quick-peek'){
        const id=c.guestId!==undefined?pages.current?.tabForGuest(c.guestId):undefined
        if(id&&c.type==='tab-media'&&typeof c.playing==='boolean')patch(id,{playing:c.playing})
        if(id&&(id===activeId||id===splitId)&&c.type==='quick-peek'&&c.url&&isWebsite(c.url)){rememberFocus();clearChrome();setPeekUrl(c.url);setOverlay('peek')}
        return
      }
      if(c.type==='open-url' && c.url && isTabURL(c.url,true)) createTab(c.url,false,c.previewId)
      else if(c.previewId) setSession(prev=>{
        const tab=prev.tabs.find(t=>t.previewId===c.previewId)
        if(!tab)return prev
        if(c.type==='preview-closed')return removeTab(prev,tab.id)
        if(c.type!=='preview-update'||!c.url||!isTabURL(c.url))return prev
        const url=c.url
        return {...prev,tabs:prev.tabs.map(t=>t===tab?{...t,url,title:c.title||'Attachment preview',canBack:c.canBack,canForward:c.canForward}:t)}
      })
      return
    }
    if(c==='tab-layout'){if(!phone)tabLayout.toggle();return}
    if(c==='rail-strip'){rails.peek.point(horizontal?'right':null);return}
    if(c==='rail-right'&&horizontal){rails.peek.point(null);return}
    if(c==='pin-chrome'){rails.toggle();return}
    if(c==='rail-top'||c==='rail-left'||c==='rail-right'||c==='rail-off'){
      rails.peek.point(c==='rail-off'?null:c==='rail-top'?'top':c==='rail-left'?'left':'right')
      return
    }
    if(c.startsWith('tab-number-')){
      const row=currentGroup[Number(c.slice(11))-1]
      if(row){
        if(row.group?.collapsed)setSession(prev=>updateGroup(prev,{...row.group!,collapsed:false}))
        selectSpineTab(row.id)
      }
      rails.peek.flash()
      return
    }
    if(c==='new-tab'||c==='reopen-tab'||c==='close-tab')rails.peek.flash()
    switch(c){
      case 'copy-clean':case 'pip':case 'zoom-in':case 'zoom-out':case 'zoom-reset':{
        const id=pages.current?.guestId(targetId);
        if(c.startsWith('zoom-') && isLocal){
          const current=target.contentZoom??1;
          const zoom=c==='zoom-reset'?1:Math.max(.5,Math.min(3,Math.round((current+(c==='zoom-in'?.1:-.1))*10)/10));
          patch(targetId,{contentZoom:zoom}); setMessage('Zoom '+Math.round(zoom*100)+'%');break;
        }
        if(id===undefined){setMessage(c==='pip'?'Play a video in a tab first.':'Open a webpage to use this shortcut.');break}
        const selected=targetId;
        if(c==='pip')void window.nativeBrowser?.togglePip?.(id).then(ok=>{if(!ok && selectedPage.current.id===selected)setMessage('No playing video available for Picture-in-Picture.')}).catch(()=>setMessage('Picture-in-Picture unavailable.'));
        else void window.nativeBrowser?.pageAction?.(id,c).then(value=>{
          if(selectedPage.current.id!==selected)return;
          if(typeof value==='number')setMessage('Zoom '+value+'%');
          else if(c==='copy-clean')setMessage(value?'Clean URL copied.':'This page has no shareable web URL.');
        }).catch(()=>setMessage('Page action unavailable.'));
        break
      }
      case 'profiles':if(window.nativeBrowser?.profiles)showOverlay('profiles');break
      case 'autofill':showOverlay('quick');break
      case 'spotlight':spotlight();break
      case 'reader':readerMode();break
      case 'settings': openInternal('settings');break
      case 'ghost-swipe': gesture('swipe',0.9);break
      case 'ghost': if(dock.open) hideDock();else if(!overlay) showDock();break
      case 'new-tab':createTab('',true);break
      case 'reopen-tab':reopenTab();break
      case 'close-tab':clearChrome();closeTab(targetId);break
      case 'address':setOverlay(null);hideDock();input.current?.focus();input.current?.select();break
      case 'back':go('past');break
      case 'forward':go('future');break
      case 'reload':reload();break
      case 'split':split();break
      case 'visual-explain':void explainVisually();break
      case 'escape':clearVisual();if(overlay==='tutor'||overlay==='reader'||overlay==='peek'||overlay==='palette')dismissTool();else if(overlay)setOverlay(null);else if(dock.open)hideDock();else if(editing){input.current?.blur();pages.current?.focus()}break
    }
  }
  useEffect(()=>{
    if(window.nativeBrowser) return window.nativeBrowser.onCommand(c=>command.current(c))
    const keydown=(e:KeyboardEvent)=>{
      const key=e.key.toLowerCase()
      if(e.isComposing)return
      if(e.altKey){
        if(e.shiftKey||e.ctrlKey||e.metaKey)return
        const digit=/^Digit([1-9])$/.exec(e.code)?.[1]
        if(e.code==='KeyT'){e.preventDefault();if(!e.repeat)command.current('tab-layout');return}
        if(e.code==='Backslash'||digit){
          e.preventDefault()
          if(!e.repeat)command.current(digit?`tab-number-${Number(digit)}`:'pin-chrome')
        }
        return
      }
      const keys:Record<string,NativeCommand>={t:'new-tab',w:'close-tab',l:'address',k:'spotlight',e:'ghost',',':'settings',r:'reload','[':'back',']':'forward'}
      const pageCommand:NativeCommand|undefined=(e.metaKey||e.ctrlKey)?({'+':'zoom-in','=':'zoom-in','-':'zoom-out','0':'zoom-reset'} as Record<string,NativeCommand>)[key] || (e.shiftKey?({c:'copy-clean',p:'pip'} as Record<string,NativeCommand>)[key]:undefined):undefined
      const cmd=pageCommand || (key==='escape'?'escape':(e.metaKey||e.ctrlKey)?(e.shiftKey?(key==='t'?'reopen-tab':key==='r'?'reader':key==='s'?'split':key==='e'?'visual-explain':null):keys[key]):null)
      if(cmd){e.preventDefault();if(!e.repeat||cmd!=='reopen-tab')command.current(cmd)}
    }
    document.addEventListener('keydown',keydown)
    return ()=>document.removeEventListener('keydown',keydown)
  },[])
  useEffect(()=>()=>clearTimeout(fanTimer.current),[])

  useEffect(()=>{
    if(!android)return
    const back=()=>{
      if(sheet||overview||overlay||editing){clearChrome();return}
      if(!go('past')){if(splitId)split();else if(!onHome)showLocation(targetId,{url:''});else setOverview(true)}
    }
    window.addEventListener('ooton-back',back)
    return ()=>window.removeEventListener('ooton-back',back)
  })
  const style = {
    '--glass-blur': prefs.blur+'px','--glass-opacity':prefs.opacity,
    '--site-tint':target.tint || (appearance==='daylight'?'#6b9987':'#6b9893'),
  } as CSSProperties
  return <main className="browser-shell" data-slim={thumb.slim||undefined} data-phone-home={phone&&onHome&&!splitId||undefined} data-tabs={horizontal?'horizontal':'vertical'} data-auto-rails={autoRails||undefined}
    data-hide-top={covered.top||undefined}
    data-top-peek={rails.visible.top||overlay==='tutor'||overlay==='profiles'||overlay==='downloads'||overlay==='drawer'||undefined}
    data-hide-left={covered.left||undefined} data-hide-right={covered.right||undefined}
    data-left-peek={rails.visible.left||overlay==='workspace-menu'||undefined}
    data-right-peek={rails.visible.right||undefined} data-glass={prefs.glassMaterial} data-theme={appearance} data-native={!!window.nativeBrowser} data-fullscreen={fullscreen || undefined} style={style}
    onDragOver={e=>{if(window.nativeBrowser && e.dataTransfer.types.includes('Files')) e.preventDefault()}}
    onDrop={e=>{
      if(!window.nativeBrowser || !e.dataTransfer.files.length)return
      e.preventDefault()
      for(const file of Array.from(e.dataTransfer.files)){
        const url=window.nativeBrowser.droppedHTML(file)
        if(url)createTab(url)
      }
    }}
    onWheel={e=>{
      if (!e.ctrlKey && e.clientY >= window.innerHeight - 64 && Math.abs(e.deltaY) > 9 && Math.abs(e.deltaY) > 1.5 * Math.abs(e.deltaX)) gesture('swipe',clamp(Math.abs(e.deltaY)/22,0,4))
    }}>
    <OpticalGlass pageTint={isWebsite(target.url) ? target.tint : undefined}/>
    <header className="titlebar" {...thumb.gestures} data-over-content={!onHome || !!splitId || undefined}
      data-peek={chromePeek || overlay==='site' || overlay==='reader' || undefined}
      onPointerEnter={()=>{clearTimeout(peekTimer.current);setChromePeek(true)}}
      onPointerLeave={()=>{clearTimeout(peekTimer.current);peekTimer.current=setTimeout(()=>setChromePeek(false),320)}}>
      {!phone && <button className="ghost-chrome-handle ghost-nav-handle" type="button" aria-label="Reveal navigation"
        title="Show Back, Forward and Reload" onClick={e=>{setChromePeek(true);e.currentTarget.parentElement?.querySelector<HTMLButtonElement>('.navigation button:enabled')?.focus()}}/>}
      {!phone && <button className="ghost-chrome-handle" type="button" aria-label="Reveal address and navigation"
        title="Show navigation and address (⌘L)" onClick={()=>{input.current?.focus();input.current?.select()}}/>}
      <div className="traffic-space" aria-hidden="true">{!window.nativeBrowser && <span className="preview-lights"><i/><i/><i/></span>}</div>
      <nav className="navigation chrome-island" aria-label="Page navigation">
        <button type="button" className="tool" aria-label="Go back" title="Back (⌘[)" disabled={!target.canBack&&!travel.current.get(targetId)?.past.length} onClick={()=>go('past')}><Icon name="back" size={16}/></button>
        <button type="button" className="tool" aria-label="Go forward" title="Forward (⌘])" disabled={!target.canForward&&!travel.current.get(targetId)?.future.length} onClick={()=>go('future')}><Icon name="forward" size={16}/></button>
        <button type="button" className="tool reload" aria-label={target.loading?'Stop loading':'Reload page'} disabled={onHome} title="Reload (⌘R)" onClick={()=>target.loading?pages.current?.stop():reload()}><Icon name={target.loading?'stop':'reload'} size={16}/></button>
      </nav>
      <form className={'address-form chrome-island'+(editing?' is-editing':'')+(target.loading?' is-loading':'')} aria-label="Address bar"
        onSubmit={e=>{e.preventDefault();if(!isOmniboxQuery(draft))navigate(draft)}}
        onContextMenu={e=>{e.preventDefault();openInternal('settings')}}
        onMouseEnter={()=>{if(prefs.gesture==='fan'&&!editing&&!overlay&&!dock.open&&performance.now()>ignoreEdge.current) fanTimer.current=setTimeout(()=>showDock(),530)}}
        onMouseLeave={()=>{
          clearTimeout(fanTimer.current)
          if(prefs.gesture==='fan' && dock.open) {
            fanTimer.current=setTimeout(()=>{
              if(!document.querySelector('.ghost-fan:hover, .address-form:hover')) hideDock()
            },240)
          }
        }}>
        <button className="address-shield" type="button" title="Privacy Shield" aria-label="Privacy Shield" aria-haspopup="dialog" aria-expanded={overlay==='site'} onClick={()=>showOverlay('site')}><Icon name="shield" size={16}/></button>
        <input ref={input} aria-label="Search or enter address" spellCheck={false} autoComplete="off" autoCapitalize="off"
          placeholder="Search or enter address" value={editing?draft:compactAddress(target.url)}
          onFocus={()=>{clearTimeout(fanTimer.current);hideDock();setEditing(true);setDraft(onHome?'':target.url);requestAnimationFrame(()=>input.current?.select())}}
          onBlur={()=>{setEditing(false);setError('')}}
          onChange={e=>{setError('');setDraft(e.target.value)}}/>
        {editing && isOmniboxQuery(draft) && <OmniboxResults inline field={input} value={draft} tabs={s.tabs} favorites={favorites} choose={choosePalette} search={q=>navigate(googleSearch(q))}/>}
        {!editing && <kbd className="keyhint">⌘ L</kbd>}
        {!editing && ((!!target.url && target.readableUrl===target.url && !target.previewId) || overlay==='reader') &&
          <button type="button" className="reader-toggle" title="Reader Mode (⌘ ⇧ R)" aria-label="Reader Mode" aria-pressed={overlay==='reader'} onClick={readerMode}><Icon name="reader" size={16}/></button>}
        {phone&&<button type="button" className="phone-tutor" aria-label="AI Tutor" aria-haspopup="dialog"
          onClick={()=>{clearChrome();setSheet('AI Tutor')}}><Icon name="spark" size={20}/></button>}
        {target.loading&&<span aria-hidden="true" className="load-beam"/>}
        {error&&<span role="alert" className="address-error">{error}</span>}
      </form>
      {phone&&thumb.slim&&<button className="thumb-expand" aria-label="Expand toolbar" onClick={thumb.expand}><Icon name="globe" size={15}/><span>{compactAddress(target.url)||'OOton'}</span></button>}
      {phone&&<button className="thumb-grip" aria-label="Browser utilities" onClick={()=>{clearChrome();setSheet('Tools')}}><i/></button>}
      <div className="phone-controls">
        <button aria-label="New tab" onClick={()=>createTab()}><Icon name="plus" size={23}/></button>
        <button aria-haspopup="dialog" aria-label={'Tab overview, '+currentGroup.length+' tabs'} onClick={()=>{clearChrome();setOverview(true)}}>
          <span className="counter">{currentGroup.length}</span>
        </button>
      </div>
      {covered.top&&<i aria-hidden="true" className="action-handle"/>}
      <div onPointerEnter={()=>rails.peek.hold('top')} onPointerLeave={()=>rails.peek.leave('top')} className="title-actions chrome-island" role="group" aria-label="Browser actions">
        <button className="tool ask-qwen" type="button" aria-label="Ask Qwen" title="Qwen Visual Tutor (⌘ ⇧ E)" aria-pressed={visualActive||overlay==='tutor'} onClick={toggleTutor}><Icon name="askQwen" size={16}/><span>Ask Qwen</span></button>
        <button className={'tool star-tool'+(savedFavorite?' active':'')} aria-label={isLocal?'Open favorites':savedFavorite?'Remove favorite':'Save favorite'} aria-pressed={!!savedFavorite} title={isLocal?'Favorites':savedFavorite?'Remove favorite':'Save favorite'} onClick={toggleFavorite}><Icon name="star" size={18}/></button>
        <div className="toolbar-key"><button ref={keyButton} className="tool" title="Autofill a matching login (Ctrl/⌘ + Shift + L)" aria-label="Quick autofill" aria-haspopup="dialog" aria-expanded={overlay==='quick'} onClick={()=>showOverlay('quick')}><Icon name="key" size={18}/></button>
          <button className="key-menu" title="Manage passwords" aria-label="Manage passwords" onClick={()=>openInternal('passwords')}><Icon name="down" size={11}/></button></div>
        <DownloadControls onActivity={setDownloading} open={overlay==='downloads'} quiet={!!overlay||dock.open} onToggle={()=>showOverlay('downloads')} onClose={()=>setOverlay(null)} onReveal={revealDownload} onManage={()=>openInternal('downloads')}/>
        {profile&&<button className="tool profile-badge" title="Profiles (⌘ ⇧ M)" aria-label={'Profiles: '+profile.name} aria-haspopup="dialog" aria-expanded={overlay==='profiles'} onClick={()=>showOverlay('profiles')}><ProfileIcon profile={profile}/></button>}
        {!profile&&!phone&&<><button type="button" className="tool" aria-label="Browser menu" popoverTarget="pin-options">•••</button>
          <div popover="auto" id="pin-options" className="tab-context"><><LayoutControl {...tabLayout}/><PinChrome pinned={rails.pinned} toggle={rails.toggle}/></></div></>}
        <button className={'tool split-tool'+(splitId?' active':'')} aria-pressed={!!splitId} aria-label={splitId?'Close split view':'Open split view'} title="Split View" onClick={split}><Icon name="split" size={20}/></button>
      </div>
    </header>
    {covered.left&&<i aria-hidden="true" className="rail-handle left"/>}
    {covered.right&&<i aria-hidden="true" className="rail-handle right"/>}
    <aside onPointerEnter={()=>rails.peek.hold('left')} onPointerLeave={()=>rails.peek.leave('left')} className="work-rail rail-island chrome-island" aria-label="Workspaces and tools">
      <div className="rail-main">
        {!phone && <ChromeClover workspace={s.workspace} menuOpen={overlay==='workspace-menu'} onHome={returnToStart}
          onMenu={()=>showOverlay('workspace-menu')} onClose={()=>setOverlay(null)} onWorkspace={switchWorkspace}/>}
        {railButton('Workspaces','workspaces',()=>showOverlay('workspaces'),overlay==='workspaces')}
        {railButton('Favorites','star',()=>showOverlay('favorites'),overlay==='favorites')}
        {railButton('Passwords','key',()=>openInternal('passwords'),route==='passwords')}
        {railButton('History','history',()=>openInternal('history'),route==='history')}
        {railButton('Downloads','download',()=>openInternal('downloads'),route==='downloads')}
        {railButton('Settings','settings',()=>openInternal('settings'),route==='settings')}
        <span className="rail-divider" aria-hidden="true"/>
        {railButton('AI Co-Pilot','spark',()=>showOverlay('drawer'),overlay==='drawer')}
        {railButton('Focus Audio','headphones',()=>setSound(v=>!v),sound)}
      </div>
    </aside>
    <div className="web-stage">
      <Pages phone={phone} ref={pages} tabs={s.tabs} activeId={activeId} focusedId={targetId} splitId={splitId} deferredIds={deferred} onActivate={selectTab} onSwipe={(id,dir)=>go(dir==='back'?'past':'future',id)}
        onUpdate={patch} onBranch={id=>{const trail=travel.current.get(id);if(trail)trail.future=[]}} onDock={gesture} onPagePress={()=>{if(dock.open) hideDock()}} onOpenTab={createTab} onPaneFocus={setPane} overlayOpen={!!overlay||dock.open||overview||!!sheet||editing||launchRun!==null}
        renderUltra={id=>{
          const tab=s.tabs.find(t=>t.id===id)!
          return <UltraCapsule key={id+':'+(pageRevision[id]??0)} url={tab.url}
            back={tab.canBack || !!travel.current.get(id)?.past.length} forward={tab.canForward || !!travel.current.get(id)?.future.length}
            go={direction=>go(direction,id)} open={url=>navigate(url,id,true)}
            reload={()=>{if(internalRoute(tab.url))setPageRevision(p=>({...p,[id]:(p[id]??0)+1}));else {pages.current?.focusPane(id);pages.current?.reload()}}}/>
        }}
        renderInternal={(id,kind)=>kind==='welcome'?<Welcome profile={profile} visible={id===activeId||id===splitId} theme={prefs.theme} changeTheme={theme=>setPrefs(p=>({...p,theme}))} spotlight={spotlight} finish={preset=>{
          if(preset){const workspace=s.tabs.find(t=>t.id===id)?.workspace??s.workspace;seedStartSites(workspace,focusPresets[preset]);setSession(prev=>seedWorkspaceTabs(prev,workspace,preset))}
          if(profile)setProfile({...profile,hasCompletedOnboarding:true});showLocation(id,{url:''})}}/>:<InternalPage profile={profile} profileSettings={profileSettings} key={id+kind+(pageRevision[id]??0)} route={kind} visible={id===activeId||id===splitId} prefs={prefs} onPrefs={setPrefs} sites={websites}
          source={managerSources.current.get(id)} onOpen={url=>navigate(url,id)} onFill={fillFromManager} onReplayLaunch={replayLaunch}/>}
        renderHome={id=><Home onSplit={url=>openShortcutSplit(id,url)} phone={phone} doodles={prefs.phoneDoodles}
          forecast={prefs.showForecast&&(!phone||id===forecastPane) ? weather : undefined} unit={prefs.temperatureUnit}
          busy={(id===activeId||id===splitId)&&(downloading||visualBusy||qwenBusy)}
          onTutor={()=>phone?setSheet('AI Tutor'):openTutorPicker()} onWorkspaces={()=>showOverlay('workspaces')} onNavigate={url=>navigate(url,id)} workspace={s.workspace} openTabs={openSites}
          wallpaperTheme={prefs.wallpaperTheme} showAds={prefs.showStartAds} showNews={prefs.showNews} googleSuggestions={prefs.googleSuggestions}
          onWallpaperSettings={()=>{if(phone){clearChrome();setSheet('Wallpapers');return}openInternal('settings');requestAnimationFrame(()=>window.dispatchEvent(new Event('ooton-wallpaper-settings')))}}
          onNewsChange={value=>{if(phone)thumb.expand();setPrefs(p=>({...p,showNews:value}))}} onNewsSettings={()=>{openInternal('settings');requestAnimationFrame(()=>window.dispatchEvent(new Event('deepsearch-news-settings')))}} onOpenTab={createTab}/>}/>
      {launchRun!==null && <LaunchReveal key={launchRun} preview={launchRun>0} finish={finishLaunch} backdrop={prefs.launchBackdrop} reaction={prefs.launchReaction}
        wallpaper={onHome ? undefined : personalWallpapers.photo || selectWallpaper(prefs.wallpaperTheme,wallpaper[prefs.wallpaperTheme]).offline.file}/>}
    </div>
    {phone&&sheet&&<PhoneSheet sheet={sheet} change={setSheet} close={()=>setSheet(null)} split={split} splitActive={!!splitId}
      active={targetId} web={isWebsite(target.url)} theme={prefs.wallpaperTheme} setTheme={wallpaperTheme=>setPrefs(p=>({...p,wallpaperTheme}))}
      doodles={prefs.phoneDoodles} setDoodles={phoneDoodles=>setPrefs(p=>({...p,phoneDoodles}))}
      switchProfile={()=>saveSession(sessionRef.current)} />}
    {phone && overview && <MobileTabs canReopen={closedTabs.count()>0} reopen={reopenTab}
      utilities={()=>{clearChrome();setSheet('Tools')}} groupTab={(id,group)=>setSession(prev=>assignGroup(prev,id,group))}
      backdrop={personalWallpapers.photo||selectWallpaper(prefs.wallpaperTheme,wallpaper[prefs.wallpaperTheme]).offline.file} tabs={currentGroup} selected={targetId} choose={selectSpineTab} closeTab={closeTab} newTab={()=>createTab('',true)} dismiss={()=>setOverview(false)}
      openPage={g=>{setOverview(false);openInternal(g)}} tools={()=>{setOverview(false);showOverlay('workspaces')}} favorites={()=>{setOverview(false);showOverlay('favorites')}}/>}
    <TabSpine horizontal={horizontal} peek={rails.visible.right} onHover={inside=>inside?rails.peek.hold('right'):rails.peek.leave('right')} canReopen={()=>closedTabs.count()>0}
      onGroup={(id,group)=>setSession(prev=>assignGroup(prev,id,group))}
      onToggleGroup={group=>setSession(prev=>updateGroup(prev,{...group,collapsed:!group.collapsed}))}
      splitIds={splitId?[activeId,splitId]:[]} onAction={tabMenuAction} onMove={(id,beside,after)=>setSession(prev=>moveTab(prev,id,beside,after))} tabs={currentGroup} selected={targetId} onSelect={selectSpineTab} onClose={closeTab} onNew={()=>createTab('',true)}/>
    {message && <div className="shell-toast" role="status">{message}</div>}
    {!overlay && !dock.open && prefs.gesture==='edge' && <div className="edge-zone" aria-hidden="true" onPointerEnter={e=>gesture('edge',Math.min(3,Math.abs(e.movementY)/12))} onPointerMove={e=>gesture('edge',Math.min(3,Math.abs(e.movementY)/12))}
      onDragOver={e=>{if(window.nativeBrowser && e.dataTransfer.types.includes('Files')) e.preventDefault()}}
    onDrop={e=>{
      if(!window.nativeBrowser || !e.dataTransfer.files.length)return
      e.preventDefault()
      for(const file of Array.from(e.dataTransfer.files)){
        const url=window.nativeBrowser.droppedHTML(file)
        if(url)createTab(url)
      }
    }}
    onWheel={e=>{if(Math.abs(e.deltaY)>2) gesture('swipe',Math.min(3,Math.abs(e.deltaY)/20))}}/>}
    <GhostDock open={dock.open&&!overlay} mode={prefs.gesture} velocity={dock.velocity} depth={prefs.depth}
      tabs={currentGroup} activeId={targetId} onSelect={selectTab} onCloseTab={closeTab} onNew={()=>createTab('',true)} onDismiss={hideDock}/>
    {overlay==='quick' && <ToolbarPopover title="Quick autofill" anchor={keyButton.current} onClose={()=>setOverlay(null)}>
      <QuickLogins key={targetId+target.url} url={target.url} guestId={()=>pages.current?.guestId(targetId,originOf(target.url))}
        onManage={()=>openInternal('passwords')} onFilled={text=>{setOverlay(null);setMessage(text)}}/></ToolbarPopover>}
    {overlay==='tutor' && <ToolDialog label="Qwen Visual Tutor" kind="command-sheet tutor-picker" close={dismissTool}>
      <header className="sheet-head"><span>Qwen Visual Tutor</span><button type="button" aria-label="Close visual tutor" onClick={dismissTool}><Icon name="stop" size={15}/></button></header>
      {window.nativeBrowser?.screenQwen?.visualExplain ? <>
        <p className="palette-empty">{websites.some(tab=>!tab.previewId)?'Choose a page to explain.':'Open a webpage to start a visual explanation.'}</p>
        <div className="palette-results">{websites.filter(tab=>!tab.previewId).map(tab=><button key={tab.id} type="button" onClick={()=>void chooseTutorPage(tab.id,tab.url)}>
          <Icon name="globe" size={16}/><span>{tab.title||compactAddress(tab.url)}<small>{originOf(tab.url)}</small></span></button>)}
          <button type="button" onClick={()=>{setOverlay(null);requestAnimationFrame(()=>command.current('address'))}}><Icon name="search" size={16}/>Open a webpage</button></div>
      </> : <p className="palette-empty">The local visual tutor is available in OOton for desktop.</p>}
    </ToolDialog>}
    {overlay==='profiles'&&profile&&<Profiles profile={profile} chrome={<><LayoutControl {...tabLayout}/><PinChrome pinned={rails.pinned} toggle={rails.toggle}/></>} close={()=>setOverlay(null)} manage={()=>{setOverlay(null);openInternal('settings');setProfileSettings(v=>v+1)}}/>}
    {overlay==='import'&&<ChromeImport workspace={s.workspace} close={()=>setOverlay(null)}/>}
    {overlay==='palette'&&<CommandPalette actions={pairActions} onSavePair={savePair} tabs={s.tabs} favorites={favorites} choose={choosePalette} search={q=>navigate(googleSearch(q))} close={dismissTool}/>}
    {overlay==='peek'&&peekUrl&&<QuickPeek url={peekUrl} close={dismissTool} expand={url=>createTab(url)}/>}
    {overlay==='reader'&&readerGuest!==undefined&&<Reader id={readerGuest} url={target.url} dark={appearance==='obsidian'} close={dismissTool}/>}
    {overlay==='site' && <PrivacyShield prefs={prefs} toggle={key=>setPrefs(prev=>({...prev,[key]:!prev[key]}))} key={targetId+target.url} url={target.url} guestId={pages.current?.guestId(targetId)} shield={prefs.shield} onShield={()=>setPrefs(p=>({...p,shield:!p.shield}))} onClose={()=>setOverlay(null)}/>}
    {overlay && overlay!=='site' && overlay!=='profiles' && overlay!=='tutor' && overlay!=='workspace-menu' && overlay!=='import' && overlay!=='reader'&&overlay!=='palette'&&overlay!=='peek'&&overlay!=='quick' && overlay!=='downloads' && overlay!=='drawer' && <BrowserTools key={overlay} kind={overlay} workspace={s.workspace} url={target.url} shield={prefs.shield}
      onShield={()=>setPrefs(p=>({...p,shield:!p.shield}))} onWorkspace={switchWorkspace} onNavigate={url=>navigate(url)} onClose={()=>setOverlay(null)}/>}
    {overlay==='drawer' && <Drawer onQwenActivity={setQwenBusy} pageTitle={target.title||'New Tab'} pageUrl={target.url} readText={async()=>await pages.current?.readText()||''} onClose={()=>setOverlay(null)} onVisualExplain={window.nativeBrowser?.screenQwen?.visualExplain?explainVisually:undefined}/>}
  </main>
}
