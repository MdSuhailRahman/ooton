import {lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState} from 'react'
import Icon from './Icons'
import SiteIcon from './SiteIcon'
import {CloverLens, useOpticalGlass} from './CloverLens'
import {More} from './Icons'
import './discover.css'
import ForecastPill from './ForecastPill'
import ShortcutMenu,{type ShortcutTarget} from './ShortcutMenu'
import ShortcutPopover, {type ShortcutEditor} from './ShortcutPopover'
import SpotlightSearch from './SpotlightSearch'
import {saveSite, changeWallpaper, optionalSites, placements, useStartData, type Collection, type Site} from './startSites'
import type {Workspace} from './session'
import type {TemperatureUnit, WeatherReading} from './useForecast'
import {selectWallpaper, useWallpaper, type WallpaperTheme} from './wallpapers'
import './start-stage.css'
import PhoneDoodles from './PhoneDoodles'
import PhoneDiscover from './PhoneDiscover'
import {AddWallpaper, nextPersonalWallpaper, usePersonalWallpapers} from './PersonalWallpapers'

const Discover = lazy(() => import('./Discover'))

type Props = {
  phone:boolean
  doodles:boolean
  forecast?: WeatherReading
  unit: TemperatureUnit
  workspace: Workspace
  wallpaperTheme: WallpaperTheme
  showAds: boolean
  showNews: boolean
  googleSuggestions: boolean
  openTabs: Site[]
  busy: boolean
  onTutor(): void
  onSplit(url:string):void
  onWorkspaces(): void
  onNavigate(url: string): void
  onOpenTab(url: string): void
  onNewsChange(value: boolean): void
  onNewsSettings(): void
  onWallpaperSettings(): void
}
type Dial = {site: Site; sponsored?: boolean; placement?: string}
type Edit = (collection: Collection, anchor: HTMLElement, original?: Site, placement?: string) => void

function medianBrightness(pixels:Uint8ClampedArray) {
  const values:number[] = []
  for (let i=0; i<pixels.length; i+=4) values.push(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])
  values.sort((a,b)=>a-b)
  return values[Math.floor(values.length/2)]
}

function motion(): ScrollBehavior {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
}

type ContextAction=(event:React.MouseEvent<HTMLButtonElement>,collection:Collection,original:Site,placement?:string)=>void
function SpeedDial({tiles, open, edit,context}: {tiles: Dial[]; open(url: string): void; edit: Edit;context:ContextAction}) {
  const strip = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState({left:false, right:false})
  useLayoutEffect(() => {
    const el = strip.current!
    const measure = () => {
      const left = el.scrollLeft > 2, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
      setOverflow(last => last.left === left && last.right === right ? last : {left,right})
    }
    const size = new ResizeObserver(measure)
    measure()
    size.observe(el)
    el.addEventListener('scroll', measure, {passive:true})
    return () => {size.disconnect(); el.removeEventListener('scroll', measure)}
  }, [tiles.length])
  const page = (direction: number) => {
    const el = strip.current
    if (el) el.scrollBy({left: direction * el.clientWidth, behavior:motion()})
  }
  return <section className="dial-stage" aria-label="Speed Dial">
    <div className="dial-tray">
      <div ref={strip} className="speed-grid">
        {tiles.map(({site,sponsored,placement}) => <div className="start-tile-wrap" key={site.url}>
          <button type="button" className="start-tile" aria-label={'Open '+site.title+(sponsored?', Sponsored':'')}
            onClick={() => open(site.url)}
            onContextMenu={event=>context(event,'shortcuts',site,placement)}>
            <span className="start-icon-pill"><SiteIcon saved site={site} localOnly={!!sponsored}/></span>
            <span className="dial-caption">{site.title}{sponsored && <small>Sponsored</small>}</span>
          </button>
          <button type="button" className="start-edit-tile" aria-label={'Edit '+site.title}
            onClick={event => edit('shortcuts', event.currentTarget, site, placement)}><More/></button>
        </div>)}
        <div className="start-tile-wrap">
          <button type="button" className="start-tile start-add" aria-label="Add shortcut"
            onClick={event => edit('shortcuts',event.currentTarget)}>
            <span className="start-icon-pill"><Icon name="plus" size={23}/></span>
            <span className="dial-caption">Add shortcut</span>
          </button>
        </div>
      </div>
      {overflow.left && <button type="button" className="dial-page previous" aria-label="Previous shortcuts" onClick={() => page(-1)}><Icon name="back" size={12}/></button>}
      {overflow.right && <button type="button" className="dial-page next" aria-label="More shortcuts" onClick={() => page(1)}><Icon name="forward" size={12}/></button>}
    </div>
  </section>
}

function FavoriteControl({favorites, edit, open, context}: {favorites: Site[]; edit: Edit; open(url: string): void;context:ContextAction}) {
  const [listOpen,setListOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null), disclosure = useRef<HTMLButtonElement>(null)
  const id = useId()
  function editSaved(site: Site) {
    menu.current?.hidePopover()
    if (disclosure.current) edit('favorites',disclosure.current,site)
  }
  return <div className="favorite-control">
    <button type="button" className="favorite-add" aria-label="Add favorite" onClick={e => edit('favorites',e.currentTarget)}>
      <Icon name="plus" size={12}/>Favorite
    </button>
    {favorites.length > 0 && <>
      <button type="button" ref={disclosure} className="favorite-disclosure" aria-label="Saved favorites" popoverTarget={id}>
        <Icon name="down" size={12}/>
      </button>
      <div id={id} ref={menu} popover="auto" className="saved-favorites" aria-label="Saved favorites"
        onBeforeToggle={e => setListOpen(e.newState === 'open')}>
        {listOpen && favorites.map(site => <div className="saved-favorite" key={site.url}>
          <button type="button" onClick={() => {menu.current?.hidePopover(); open(site.url)}}
            title={site.folders?.map(folder=>[...folder,site.title].join(' › ')).join('\n') || site.url}
            onContextMenu={event=>context(event,'favorites',site)}>
            <SiteIcon saved site={site} localOnly={false}/><span>{site.title}</span>
          </button>
          <button type="button" className="saved-favorite-edit" aria-label={'Edit favorite '+site.title} onClick={() => editSaved(site)}><More/></button>
        </div>)}
      </div>
    </>}
  </div>
}

export default function Home({phone,doodles,forecast,unit,workspace,wallpaperTheme,showAds,showNews,googleSuggestions,openTabs,busy,
  onTutor,onWorkspaces,onSplit,onNavigate,onOpenTab,onNewsChange,onNewsSettings,onWallpaperSettings}: Props) {
  const glass = useOpticalGlass()
  const data = useStartData(), pins = data.shortcuts[workspace]
  const wallpaper = selectWallpaper(wallpaperTheme,data.wallpaper[wallpaperTheme])
  const {collection,loading,busy:changingPhoto} = usePersonalWallpapers()
  const personal = collection.photo
  const backdrop = personal || wallpaper.offline.file
  const liveImage = useWallpaper(wallpaper,!personal && !loading)
  const [painted,setPainted] = useState('')
  const showLive = !!liveImage && liveImage === painted
  const activePhoto = showLive ? liveImage : backdrop
  const offlineRef = useRef<HTMLImageElement>(null), liveRef = useRef<HTMLImageElement>(null)
  const [scene,setScene] = useState<{url:string; tone:string; brightSky:string}>()
  useLayoutEffect(() => {
    const image = showLive ? liveRef.current : offlineRef.current
    if (!image) return
    const canvas = document.createElement('canvas')
    canvas.width = 16
    canvas.height = 12
    const ctx = canvas.getContext('2d', {willReadFrequently:true})
    if (!ctx) return
    const page = image.closest('.start-page')
    const toolbar = page?.closest('.browser-shell')?.querySelector('.titlebar')
    // Sample each corner independently, since the sky and foreground can differ.
    const corners = phone && doodles ? ['sky-stars','sky-plane','hill-lines','tide-lines'] : []
    const samples = [
      {name:'left', el:toolbar?.querySelector('.navigation')},
      {name:'center', el:toolbar?.querySelector('.address-form')},
      {name:'right', el:toolbar?.querySelector('.title-actions')},
      {name:'forecast', el:page?.querySelector('.forecast-pill')},
      ...corners.map(name => ({name, el:page?.querySelector('.phone-doodles .'+name)})),
    ]
    function sample() {
      if (!image || !ctx || !image.complete || !image.naturalWidth) return
      const frame = image.getBoundingClientRect()
      if (!frame.width || !frame.height) return
      try {
        ctx.drawImage(image, 0, 0, 16, 12)
        const tone = medianBrightness(ctx.getImageData(0, 0, 16, 12).data) < 147 ? 'dark' : 'light'
        // Match object-fit: cover and object-position: center 46%, including pane zoom.
        const scale = Math.max(frame.width / image.naturalWidth, frame.height / image.naturalHeight)
        const cropX = (image.naturalWidth - frame.width / scale) / 2
        const cropY = (image.naturalHeight - frame.height / scale) * .46
        const brightSky = samples.filter(({name,el}) => {
          const box = el?.getBoundingClientRect()
          if (!box || !box.width || !box.height) return false
          const midX = box.left + box.width / 2, midY = box.top + box.height / 2
          const corner = corners.includes(name)
          const limit = corner ? frame.bottom : frame.top + frame.height / 2
          if (midX < frame.left || midX >= frame.right || midY < frame.top || midY >= limit) return false
          const left = Math.max(box.left, frame.left), right = Math.min(box.right, frame.right)
          const top = Math.max(box.top, frame.top), bottom = Math.min(box.bottom, frame.bottom)
          ctx.drawImage(image, cropX + (left - frame.left) / scale, cropY + (top - frame.top) / scale,
            (right - left) / scale, (bottom - top) / scale, 0, 0, 16, 4)
          return medianBrightness(ctx.getImageData(0, 0, 16, 4).data) >= (corner ? 145 : 180)
        }).map(pill => pill.name).join(' ')
        setScene(previous => previous?.url === activePhoto && previous.tone === tone && previous.brightSky === brightSky
          ? previous : {url:activePhoto, tone, brightSky})
      } catch { /* The appearance theme supplies contrast when a photo cannot be sampled. */ }
    }
    const observer = new ResizeObserver(sample)
    observer.observe(image)
    for (const {el} of samples) if (el) observer.observe(el)
    image.addEventListener('load', sample)
    sample()
    return () => {observer.disconnect(); image.removeEventListener('load', sample)}
  }, [activePhoto, showLive, !!forecast, phone, doodles])
  const photo = showLive ? wallpaper.online : wallpaper.offline
  const [typing,setTyping] = useState(false)
  const [menu,setMenu]=useState<ShortcutTarget>()
  const context:ContextAction=(event,collection,original,placement)=>{
    event.preventDefault()
    const anchor=event.currentTarget,b=anchor.getBoundingClientRect()
    setMenu({original,collection,placement,anchor,x:event.clientX||b.left,y:event.clientY||b.bottom})
  }
  const [editor,setEditor] = useState<ShortcutEditor>()
  const [feedReady,setFeedReady] = useState(false)
  const [drawerOpened,setDrawerOpened] = useState(false)
  const scroller = useRef<HTMLDivElement>(null), drawer = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null), discoverCue = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<HTMLElement|null>(null)
  const discoverTrigger = useRef<HTMLElement|null>(null)
  const restoreDiscoverFocus = useRef(false)
  const drawerId = useId()
  const expanded = showNews && drawerOpened
  const hosts = new Set(pins.map(site => new URL(site.url).hostname.replace(/^www\./,'')))
  const extras: Dial[] = showAds ? placements.map(({brand}) => ({site:brand,placement:brand.url,sponsored:true}))
    : optionalSites[workspace].map(site => ({site,placement:site.url}))
  const tiles = [...pins.map(site => ({site})), ...extras.filter(({site}) =>
    !hosts.has(new URL(site.url).hostname.replace(/^www\./,'')) && !data.hiddenPlacements[workspace]?.includes(site.url))]
  const candidates = editor?.collection === 'favorites' ? [...openTabs,...pins] : openTabs

  useEffect(() => { if (!showNews) setDrawerOpened(false) }, [showNews])
  function restoreFocusAfterDiscover() {
    if (!restoreDiscoverFocus.current) return
    restoreDiscoverFocus.current=false
    const trigger=discoverTrigger.current
    const destination=trigger?.isConnected ? trigger : discoverCue.current
    destination?.focus({preventScroll:true})
  }
  useLayoutEffect(() => {
    if (phone) return
    if (expanded) drawer.current?.focus({preventScroll:true})
    else restoreFocusAfterDiscover()
  }, [expanded,phone])

  function changeDrawer(open:boolean, restoreFocus=false) {
    if(open){
      const active=document.activeElement
      discoverTrigger.current=active instanceof HTMLElement && active.closest('.start-page') ? active : discoverCue.current
      setFeedReady(true)
      if(drawer.current) drawer.current.scrollTop=0
    } else restoreDiscoverFocus.current=restoreFocus
    setDrawerOpened(open)
    onNewsChange(open)
  }
  const edit: Edit = (collection,anchor,original,placement) => {
    returnFocus.current = anchor
    setEditor({collection,anchor,original,placement})
  }
  function closeEditor() {
    setEditor(undefined)
    requestAnimationFrame(() => {
      const anchor = returnFocus.current
      if (anchor?.isConnected) anchor.focus({preventScroll:true})
      else search.current?.focus({preventScroll:true})
    })
  }

  const dismissDiscover = () => changeDrawer(false,true)
  const feed = feedReady && <Suspense fallback={phone?<p role="status">Loading Discover…</p>:null}>
    <Discover enabled={expanded} pins={pins} favorites={data.favorites} onOpen={onNavigate}
      onOpenTab={onOpenTab} onHide={dismissDiscover} onSettings={onNewsSettings}/>
  </Suspense>

  return <section className="start-page" aria-label={workspace+' new tab'} data-wallpaper={personal ? 'personal' : wallpaper.id} data-scene={scene?.url === activePhoto ? scene.tone : undefined}
    data-bright-sky={scene?.url === activePhoto ? scene.brightSky || undefined : undefined}
    data-discover-open={!phone && expanded || undefined}
    onKeyDown={event=>{
      if(expanded && event.key==='Escape' && !event.currentTarget.querySelector(':popover-open,dialog[open]')){
        event.preventDefault();event.stopPropagation();changeDrawer(false,true)
      }
    }}
    onClick={event=>{
      if(expanded && event.target instanceof Element && event.target.closest('.start-scroll') &&
          !event.target.closest('.discover-slot,button,input,a,form,[popover],[role="dialog"]'))changeDrawer(false,true)
    }}
    data-news={showNews?'on':'off'} style={glass.style}>
    <div className="start-landscape" aria-hidden="true">
      <img ref={offlineRef} className="start-background" src={backdrop} alt="" draggable={false}/>
      {liveImage && <img ref={liveRef} key={liveImage} className={'start-background start-live'+(showLive?' is-ready':'')}
        src={liveImage} alt="" draggable={false} onLoad={()=>setPainted(liveImage)}/>}
    </div>
    <div ref={scroller} className="start-scroll" onScroll={e=>e.currentTarget.toggleAttribute('data-scrolled', e.currentTarget.scrollTop>8)}>
      <div className="start-hero focus-stage">
        {phone && doodles && <PhoneDoodles/>}
        {forecast && <ForecastPill compact={phone} reading={forecast} unit={unit} onOpen={onOpenTab}/>}
        <div className="start-stack">
          <header className="start-signature">
            <CloverLens filterId={glass.filterId} typing={typing} busy={busy} discoverVisible={expanded}
              onSearch={() => search.current?.focus()} onDiscover={() => changeDrawer(!expanded)}
              onTutor={onTutor} onWorkspaces={onWorkspaces} drawerId={drawerId}/>
          </header>
          <SpotlightSearch inputRef={search} onTyping={setTyping} pins={pins} favorites={data.favorites} remoteEnabled={googleSuggestions} onNavigate={onNavigate}/>
          <SpeedDial context={context} tiles={tiles} open={onNavigate} edit={edit}/>
          <FavoriteControl context={context} favorites={data.favorites} edit={edit} open={onNavigate}/>
        </div>
        <div className="stage-controls">
          {personal ? <button type="button" className="stage-credit" title="Manage wallpapers" onClick={onWallpaperSettings}>
            <Icon name="photo" size={13}/><span>My photos</span>
          </button> : <button type="button" className="stage-credit" onClick={() => onNavigate(photo.source)} title={photo.title+' · '+photo.author}>
            <Icon name="photo" size={13}/><span>{photo.author}</span>
          </button>}
          <button type="button" ref={discoverCue} className="news-toggle" aria-controls={drawerId} aria-expanded={expanded}
            onClick={() => changeDrawer(!expanded)}>
            Discover<Icon name="down" size={13}/>
          </button>
          <div className="wallpaper-actions">
            <AddWallpaper compact/>
            <button type="button" className="stage-wallpaper" title="Change wallpaper" aria-label="Change wallpaper"
              disabled={loading||changingPhoto} onClick={() => personal ? nextPersonalWallpaper() : changeWallpaper(wallpaperTheme)}>
              <Icon name="reload" size={15}/>
            </button>
          </div>
        </div>
      </div>
      {!phone && <div className="discover-space" inert={!expanded} aria-hidden={!expanded}>
        <div id={drawerId} ref={drawer} tabIndex={-1} className="discover-slot">
          {feed}
        </div>
      </div>}
    </div>
    {phone && <PhoneDiscover id={drawerId} open={expanded} dismiss={dismissDiscover}
      afterClose={restoreFocusAfterDiscover}>{feed}</PhoneDiscover>}
    {menu && <ShortcutMenu target={menu} close={()=>setMenu(undefined)} split={()=>{onSplit(menu.original.url);setMenu(undefined)}}
      edit={()=>{setEditor(menu);returnFocus.current=menu.anchor;setMenu(undefined)}}
      remove={()=>{saveSite(menu.collection,workspace,null,menu.placement?undefined:menu.original,menu.placement);setMenu(undefined);search.current?.focus()}}/>}
    {editor && <ShortcutPopover key={editor.collection+(editor.original?.url||'')} editor={editor} workspace={workspace}
      choices={[...new Map(candidates.map(site=>[site.url,site])).values()]} onClose={closeEditor}/>}
  </section>
}
