import {
  forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type ReactNode, type PointerEvent as ReactPointerEvent,
} from 'react'
import './pages.css'
import {MobilePage,android} from './MobilePage'
import { internalRoute, type InternalRoute } from './internalRoutes'
import { recordVisit,recordVisitIcon } from './browsingHistory'
import { flushSync } from 'react-dom'

import GuestControls from './GuestControls'
import PreviewPane from './PreviewPane'
export interface PageTab {
  ultra?:boolean
  contentZoom?:number
  readableUrl?: string
  previewId?:number
  playing?:boolean
  muted?:boolean
  id: string
  url: string
  title?: string
  favicon?: string
  thumbnail?: string
  segment?: string
}
export type PagePatch = Partial<PageTab> & {
  canBack?: boolean
  canForward?: boolean
  loading?: boolean
  tint?: string
}
export interface PagesApi {
  splitRatio():number
  restoreRatio(value:number):void
  saveBookmarks(id:string):[string,Bookmark][]
  recoverBookmarks(entries:[string,Bookmark][]):void
  back(): void
  forward(): void
  reload(): void
  stop(): void
  navigate(url: string): void
  capture(id?: string): Promise<string | null>
  readText(): Promise<string>
  focusedId(): string
  tabForGuest(guestId:number):string|undefined
  focusPane(id: string): void
  guestId(id?: string, origin?: string): number | undefined
  focus(): void
}
interface Props {
  phone?:boolean
  tabs: PageTab[]
  activeId: string
  focusedId: string
  splitId?: string | null
  deferredIds?: ReadonlySet<string>
  onSwipe?(id:string,dir:'back'|'forward'):boolean
  onActivate(id: string): void
  onUpdate(id: string, patch: PagePatch): void
  onBranch(id: string): void
  onDock(gesture: 'edge' | 'swipe', velocity: number): void
  onOpenTab(url: string): void
  onPaneFocus?(id: string): void
  onPagePress?(id: string): void
  renderUltra(id:string):ReactNode
  renderHome?(id: string): ReactNode
  renderInternal(id: string, route: InternalRoute): ReactNode
  overlayOpen?: boolean
}

type Pane = 'primary' | 'secondary' | 'background'
type Bookmark = {history?: NativeHistory, scroll?: {x: number, y: number, url: string}}
import {isTabURL} from '../electron/tab-url.cjs'
const isHome = (url: string) => !url
const isWeb = (url: unknown): url is string => typeof url === 'string' && /^https?:\/\//i.test(url)

interface ImageCapture {
  isEmpty(): boolean
  getSize(): {width: number, height: number}
  resize(options: {width: number, quality: 'good'}): ImageCapture
  toDataURL(): string
}
interface Guest extends HTMLElement {
  send?(channel:string, value:boolean|Bookmark['scroll']):void
  loadURL(url: string): Promise<void>
  reload(): void
  stop(): void
  goBack(): void
  goForward(): void
  canGoBack(): boolean
  canGoForward(): boolean
  capturePage(): Promise<ImageCapture>
  getWebContentsId(): number
  getURL(): string
  getTitle(): string
  executeJavaScript(code: string): Promise<unknown>
  setAudioMuted(muted: boolean): void
}
interface GuestEvent extends Event {
  isInPlace?: boolean
  isMainFrame?: boolean
  url?: string
  title?: string
  favicons?: string[]
  errorCode?: number
  errorDescription?: string
  validatedURL?: string
  args?: unknown[]
  channel?: string
}
type Peek = {url: string, x: number, y: number, label?: string}
type GuestHandle = {
  readyFor(origin: string): boolean
  element: Guest
  capture(): Promise<string | null>
  navigate(url: string): void
}
function clamp(value: number, low: number, high: number) {
  return Math.max(low, Math.min(value, high))
}
function originLabel(url: string) {
  try { return new URL(url).hostname } catch { return url }
}

// Allow GPU/compositor frames to settle before a single, small snapshot.
// Never poll page pixels while someone is reading.
async function snapshot(guest: Guest) {
  try {
    const image = await guest.capturePage()
    if (image.isEmpty() || !guest.isConnected) return null
    const {width, height} = image.getSize()
    if (!width || !height) return null
    const scale = Math.min(1, 392 / width, 294 / height)
    return image.resize({width: Math.max(1, Math.floor(width * scale)), quality: 'good'}).toDataURL()
  } catch {
    return null
  }
}

function PeekCard({peek, area}: {peek: Peek, area: HTMLDivElement}) {
  const viewport = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  useEffect(() => {
    const node = viewport.current
    if (!node) return
    setState('loading')
    const guest = document.createElement('webview') as Guest
    guest.className = 'np-preview-guest'
    guest.setAttribute('partition', 'untitled-peek')
    guest.setAttribute('tabindex', '-1')
    guest.setAttribute('src', peek.url)
    const onReady = () => { guest.setAudioMuted(true) }
    let didFail = false
    const finished = () => { if (!didFail) setState('ready') }
    const failed = (event: Event) => {
      const e = event as GuestEvent
      if (e.isMainFrame !== false && e.errorCode !== -3) {
        didFail = true
        setState('failed')
      }
    }
    guest.addEventListener('dom-ready', onReady)
    guest.addEventListener('did-finish-load', finished)
    guest.addEventListener('did-fail-load', failed)
    node.append(guest)
    return () => {
      guest.removeEventListener('dom-ready', onReady)
      guest.removeEventListener('did-finish-load', finished)
      guest.removeEventListener('did-fail-load', failed)
      guest.remove()
    }
  }, [peek.url])
  const width = Math.min(314, Math.max(160, area.clientWidth - 24))
  const height = Math.min(235, Math.max(100, area.clientHeight - 24))
  const left = clamp(peek.x + 18, 12, area.clientWidth - width - 12)
  const below = peek.y + height + 26 <= area.clientHeight
  const top = clamp(below ? peek.y + 16 : peek.y - height - 16, 12, area.clientHeight - height - 12)
  return <aside className="np-peek" role="tooltip" aria-label={'Link preview of ' + originLabel(peek.url)}
    style={{left, top, width, height}}>
    <header><span className="np-peek-icon">↗</span><strong>{originLabel(peek.url)}</strong><kbd>⌥</kbd></header>
    <div className="np-preview-body" ref={viewport} />
    {state !== 'ready' && <div className="np-preview-status">{state === 'loading' ? 'Loading preview…' : 'Preview unavailable'}</div>}
  </aside>
}

interface GuestProps {
  tab: PageTab
  pane: Pane
  overlayOpen: boolean
  bookmark: Bookmark
  onBranch(id: string): void
  register(id: string, view?: GuestHandle): void
  onSwipe?:Props['onSwipe']
  onUpdate: Props['onUpdate']
  onDock: Props['onDock']
  onFocus(id: string): void
  onPagePress?: Props['onPagePress']
}

function WebPage(props: GuestProps) {
  const [linkHint,setLinkHint]=useState('')
  useEffect(()=>{setLinkHint('')},[props.pane,props.overlayOpen])
  const {tab, pane, bookmark, register} = props
  const container = useRef<HTMLDivElement>(null)
  const previousPane = useRef(pane)
  const mediaGuest=useRef<Guest|null>(null)
  const departureRef = useRef<(() => void) | null>(null)
  const navigateRef = useRef<((url: string) => void) | null>(null)
  const latest = useRef(props)
  latest.current = props
  const initialUrl = useRef(tab.url)
  const lastReported = useRef(tab.url)
  const [error, setError] = useState('')
  const [peek, setPeek] = useState<Peek | null>(null)
  const pendingPeek = useRef<number | undefined>(undefined)
  const nextPeek = useRef<Peek | null>(null)
  const clearPeek = useCallback(() => {
    clearTimeout(pendingPeek.current)
    nextPeek.current = null
    setPeek(null)
  }, [])

  useLayoutEffect(() => {
    const host = container.current
    if (!host || !window.nativeBrowser?.isElectron) return
    const frame=host.closest('.np-pages')
    const guest = document.createElement('webview') as Guest
    guest.className = 'np-guest'
    guest.setAttribute('allowpopups', '')
    guest.setAttribute('partition', window.nativeBrowser?.profile?.partition || 'persist:profile-Default')
    const start = initialUrl.current
    let committedUrl = start
    const stored = bookmark.history
    const canRestore = stored && stored.entries[stored.index]?.url === start && window.nativeBrowser?.restoreHistory
    let restorePending = Boolean(canRestore)
    let ready = false
    let documentReady = false
    let navigationRequest = 0
    let scrollPending = true
    let failed = false
    let alive = true
    let revision = 0
    let captureTimer: number | undefined
    let inFlight: Promise<string | null> | undefined
    let capturedRevision = -1
    let capturedAt = -Infinity
    const cleanups: (() => void)[] = []
    const update = (patch: PagePatch) => { if (alive) latest.current.onUpdate(tab.id, patch) }
    const listen = (name: string, fn: (e: GuestEvent) => void) => {
      const handler = fn as EventListener
      guest.addEventListener(name, handler)
      cleanups.push(() => guest.removeEventListener(name, handler))
    }
    const flags = () => {
      try { return {canBack: guest.canGoBack(), canForward: guest.canGoForward()} }
      catch { return {} }
    }
    const capture = () => {
      if (!ready || !alive || failed) return Promise.resolve(null)
      if (inFlight) return inFlight
      const current = revision
      inFlight = snapshot(guest).then(result => {
        if (!alive || current !== revision) return null
        if (result) {
          capturedAt = performance.now()
          capturedRevision = current
          update({thumbnail: result})
        }
        return result
      }).finally(() => { inFlight = undefined })
      return inFlight
    }
    const departing = async () => {
      if (!ready || !alive || failed) return
      clearTimeout(captureTimer)
      if (capturedRevision !== revision || performance.now() - capturedAt > 900) void capture()
      try {
        const pos = await guest.executeJavaScript('({ x: window.scrollX, y: window.scrollY, url: location.href })') as Bookmark['scroll']
        if (alive && pos && isWeb(pos.url) && Number.isFinite(pos.x) && Number.isFinite(pos.y)) bookmark.scroll = pos
      } catch { /* The guest may close while the scroll query is in flight. */ }
    }
    const checkpoint = async () => {
      const current = revision
      try {
        const history = await window.nativeBrowser?.saveHistory?.(guest.getWebContentsId())
        if (alive && current === revision && history) bookmark.history = history
      } catch { /* Closing a tab can interrupt an IPC request. */ }
    }
    const navigate = (url: string) => {
      if (!isTabURL(url,true)) return
      clearPeek()
      lastReported.current = url
      failed = false
      setLinkHint('')
      setError('')
      navigationRequest++
      restorePending = false
      if (ready) {
        try {
          void guest.loadURL(url).catch(() => { /* did-fail-load supplies the navigation error. */ })
          return
        } catch { /* The native guest can detach before its destruction event reaches the shell. */ }
      }
      guest.setAttribute('src', url)
    }
    const commit = (e: GuestEvent) => {
      if (e.isMainFrame === false || !isTabURL(e.url,true) || (restorePending && e.url === 'about:blank')) return
      revision++
      const originChanged = originLabel(committedUrl) !== originLabel(e.url)
      committedUrl = e.url
      lastReported.current = e.url
      clearPeek()
      update({url: e.url, ...flags(), ...(originChanged ? {favicon: '', tint: ''} : {})})
      void checkpoint()
    }
    listen('update-target-url',e=>{
      const value=e.url||'';
      try{const link=new URL(value);link.username='';link.password='';setLinkHint(['http:','https:','mailto:'].includes(link.protocol)?link.href:'')}catch{setLinkHint('')}
    })
    listen('did-start-navigation', (e) => {
      if (e.isMainFrame === false) return
      if (!e.isInPlace) {documentReady = false;update({playing:false, readableUrl:undefined})}
      failed = false
      setError('')
      clearPeek()
    })
    listen('did-start-loading', () => update({loading: true}))
    listen('did-navigate', commit)
    listen('did-navigate-in-page', e => {
      commit(e)
      if (!restorePending && e.isMainFrame !== false && isWeb(e.url)) recordVisit(e.url, guest.getTitle())
    })
    listen('did-finish-load', () => {
      if (!restorePending && !failed && isWeb(guest.getURL())) recordVisit(guest.getURL(), guest.getTitle())
    })
    listen('will-navigate', () => latest.current.onBranch(tab.id))
    listen('did-stop-loading', () => {
      update({loading: false, ...flags()})
      if (!ready || restorePending || failed || !isWeb(guest.getURL())) return
      void checkpoint()
      clearTimeout(captureTimer)
      captureTimer = window.setTimeout(() => {
        if (latest.current.pane !== 'background') void capture()
      }, 400)
    })
    listen('dom-ready', () => {
      ready = true
      documentReady = true
      mediaGuest.current=guest
      guest.dispatchEvent(new Event("ooton-guest-ready",{bubbles:true}))
      guest.send?.('reader-visibility', latest.current.pane !== 'background')
      guest.setAudioMuted(!!latest.current.tab.muted)
      window.nativeBrowser?.tabVisibility?.(guest.getWebContentsId(),latest.current.pane!=='background')
      if (restorePending && stored) {
        const request = navigationRequest
        const recover = () => { if (alive && request === navigationRequest) navigate(start) }
        restorePending = false
        void window.nativeBrowser?.restoreHistory?.(guest.getWebContentsId(), stored).then(ok => {
          if (!ok) recover()
        }).catch(recover)
        return
      }
      const scroll = bookmark.scroll
      if (scrollPending && scroll && scroll.url === guest.getURL()) {
        const x = Number.isFinite(scroll.x) ? scroll.x : 0
        const y = Number.isFinite(scroll.y) ? scroll.y : 0
        guest.send?.('restore-tab-scroll',{x,y,url:scroll.url})
      }
      scrollPending = false
    })
    listen('did-fail-load', (e) => {
      if (e.errorCode === -3 || e.isMainFrame === false) return
      failed = true
      const url = isWeb(e.validatedURL) ? e.validatedURL : lastReported.current
      lastReported.current = url
      setError(e.errorCode === -20 ? 'OOton blocked this request for your protection.' :
        e.errorCode !== undefined && e.errorCode <= -200 && e.errorCode >= -219 ? 'The website’s security certificate could not be verified.' :
        e.errorDescription || 'Connection failed')
      update({url, title: originLabel(url), loading: false, readableUrl:undefined, ...flags()})
    })
    listen('render-process-gone', () => {
      failed = true
      setError('The page process stopped')
      update({loading: false,playing:false,readableUrl:undefined})
    })
    listen('page-title-updated', e => { if (!failed && e.title) update({title: e.title}) })
    listen('page-favicon-updated', e => {
      const icon = e.favicons?.find(isWeb)
      if (icon) {update({favicon: icon});recordVisitIcon(guest.getURL(),icon)}
    })
    listen('focus', () => { if (latest.current.pane !== 'background') latest.current.onFocus(tab.id) })
    listen('ipc-message', e => {
      const payload = e.args?.[0]
      const {pane: currentPane, overlayOpen, onFocus, onDock} = latest.current
      if (e.channel === 'page-scroll') {
        const pos=payload as Bookmark['scroll']
        if(!scrollPending&&pos&&pos.url===committedUrl&&Number.isFinite(pos.x)&&Number.isFinite(pos.y))
          bookmark.scroll={url:pos.url,x:pos.x,y:pos.y}
      } else if (e.channel === 'reader-availability') {
        const status = payload as {url?:string, available?:boolean} | null
        if (status && typeof status.available === 'boolean' && status.url === committedUrl && !failed)
          update({readableUrl:status.available ? status.url : undefined})
      } else if (e.channel === 'page-tint' && typeof payload === 'string' && CSS.supports('color', payload)) {
        update({tint: payload})
      } else if (e.channel === 'guest-mouse-focus' && currentPane !== 'background') {
        onFocus(tab.id)
        latest.current.onPagePress?.(tab.id)
      } else if (currentPane !== 'background' && !overlayOpen && e.channel === 'ghost-edge') {
        const edge = payload as {gesture?: string, velocity?: number} | null
        if (edge?.gesture === 'swipe' || edge?.gesture === 'edge')
          onDock(edge.gesture, clamp(Number(edge.velocity) || 0, -10, 10))
      } else if (e.channel === 'link-peek') {
        const hint = payload as Peek | null
        if (!hint || !isWeb(hint.url) || !Number.isFinite(hint.x) || !Number.isFinite(hint.y) ||
          currentPane === 'background' || overlayOpen) { clearPeek(); return }
        if (nextPeek.current?.url === hint.url) return
        clearPeek()
        nextPeek.current = hint
        pendingPeek.current = window.setTimeout(() => setPeek(hint), 200)
      }
    })
    guest.setAttribute('src', canRestore ? 'about:blank' : start)
    host.append(guest)
    navigateRef.current = navigate
    departureRef.current = departing
    register(tab.id, {element: guest, navigate, capture, readyFor: origin => documentReady && !failed && new URL(guest.getURL()).origin===origin})
    window.addEventListener('blur', clearPeek)
    return () => {
      alive = false
      cleanups.forEach(fn => fn())
      window.removeEventListener('blur', clearPeek)
      clearTimeout(captureTimer)
      clearTimeout(pendingPeek.current)
      navigateRef.current = null
      departureRef.current = null
      mediaGuest.current=null
      register(tab.id)
      guest.remove()
      frame?.dispatchEvent(new CustomEvent('ooton-guest-removed',{detail:guest}))
    }
  }, [tab.id, bookmark, register, clearPeek])

  useEffect(() => {
    if (tab.url !== lastReported.current) navigateRef.current?.(tab.url)
  }, [tab.url])

  useEffect(() => {
    if (props.overlayOpen || pane === 'background') clearPeek()
  }, [pane, props.overlayOpen, clearPeek])
  useLayoutEffect(() => {
    const guest=mediaGuest.current
    if(guest&&(pane==='background')!==(previousPane.current==='background')) {
      try{
        guest.send?.('reader-visibility', pane !== 'background')
        window.nativeBrowser?.tabVisibility?.(guest.getWebContentsId(),pane!=='background')
      }catch{/* Detached guest. */}
    }
    if (previousPane.current !== 'background' && pane === 'background') departureRef.current?.()
    previousPane.current = pane
  }, [pane])

  useEffect(()=>{try{mediaGuest.current?.setAudioMuted(!!tab.muted)}catch{/* A navigation may replace the guest. */}},[tab.muted])

  return <div className="np-webpage">
    <div className="np-guest-slot" ref={container}/>
    {linkHint && pane!=='background'&&!props.overlayOpen && <bdi className="link-hint">{linkHint}</bdi>}
    {!window.nativeBrowser?.isElectron && <div className="np-error"><h2>{originLabel(tab.url)}</h2>
      <p>This site opens in your device’s browser.</p>
      <a href={isWeb(tab.url) ? tab.url : undefined} rel="noreferrer" target="_blank">Open in your browser ↗</a></div>}
    {error && <div className="np-error" role="status"><div className="np-offline" aria-hidden="true">↗</div>
      <h2>Unable to open this page</h2><p>{originLabel(tab.url)}<br/><small>{error}</small></p>
      <button onClick={() => navigateRef.current?.(tab.url)}>Try again</button></div>}
    {pane!=='background'&&!props.overlayOpen&&<GuestControls host={container} favicon={tab.favicon} onSwipe={dir=>props.onSwipe?.(tab.id,dir)??false}/>}
    {peek && container.current && !props.overlayOpen && pane !== 'background' &&
      <PeekCard peek={peek} area={container.current}/>}
  </div>
}

const Pages = forwardRef<PagesApi, Props>(function Pages(props, ref) {
  const {tabs, activeId, deferredIds, onUpdate, onDock, renderHome, overlayOpen = false} = props
  const splitId = props.splitId !== activeId && tabs.some(t => t.id === props.splitId) ? props.splitId : null
  const [ratio, setRatio] = useState(.5)
  const savedRatio=useRef(ratio)
  savedRatio.current=ratio
  const [dragging, setDragging] = useState(false)
  const frame = useRef<HTMLDivElement>(null)
  const split = Boolean(splitId)
  // Keep guest DOM hosts in a stable order. Moving a webview ancestor detaches its guest.
  const mountedOrder = useMemo(() => [...tabs].sort((a,b)=>a.id.localeCompare(b.id)), [tabs])
  const guests = useRef(new Map<string, GuestHandle>())
  const bookmarks = useRef(new Map<string, Bookmark>())
  const focusRef = useRef(activeId)
  const previousActive = useRef(activeId)
  if (previousActive.current !== activeId || (focusRef.current !== activeId && focusRef.current !== splitId)) {
    focusRef.current = activeId
    previousActive.current = activeId
  }
  const latest = useRef(props)
  latest.current = props
  const register = useCallback((id: string, view?: GuestHandle) => {
    if (view) guests.current.set(id, view)
    else guests.current.delete(id)
  }, [])
  const focus = useCallback((id: string) => {
    focusRef.current = id
    latest.current.onPaneFocus?.(id)
  }, [])
  useEffect(() => {
    const ids = new Set(tabs.map(tab => tab.id))
    for (const key of bookmarks.current.keys()) if (!ids.has(key.split(':',1)[0])) bookmarks.current.delete(key)
  }, [tabs])
  useImperativeHandle(ref, () => {
    const target = () => guests.current.get(focusRef.current)
    const useGuest = (action: (guest: Guest) => void) => {
      const guest = target()?.element
      if (!guest) return
      try { action(guest) } catch { /* A still-attaching guest has no native navigation handle yet. */ }
    }
    return {
      splitRatio: () => savedRatio.current,
      restoreRatio: value => setRatio(value),
      saveBookmarks: id => {
        const entries = [...bookmarks.current].filter(([key])=>key.startsWith(id+':'))
        const tab = latest.current.tabs.find(t=>t.id===id)
        const key = id+':'+(tab?.segment??'')
        const guest = guests.current.get(id)?.element
        if (guest) try {
          const history = window.nativeBrowser?.closeHistory(guest.getWebContentsId())
          const current = entries.find(([segment])=>segment===key)
          if (current && history) current[1] = {...current[1],history}
        } catch { /* The last checkpoint remains available during guest teardown. */ }
        return entries
      },
      recoverBookmarks: entries => {for(const [key,value] of entries)bookmarks.current.set(key,value)},
      back: () => useGuest(g => { if (g.canGoBack()) g.goBack() }),
      forward: () => useGuest(g => { if (g.canGoForward()) g.goForward() }),
      reload: () => useGuest(g => g.reload()),
      stop: () => useGuest(g => g.stop()),
      navigate: url => target()?.navigate(url),
      capture: async id => await guests.current.get(id || focusRef.current)?.capture() ?? null,
      readText: async () => {
        try {
          const value = await target()?.element.executeJavaScript(
            "(document.querySelector('article') || document.querySelector('main') || document.body)?.innerText?.slice(0, 35000) || ''",
          )
          return typeof value === 'string' ? value : ''
        } catch { return '' }
      },
      focusedId: () => focusRef.current,
      tabForGuest: guestId=>{for(const [id,handle] of guests.current){try{if(handle.element.getWebContentsId()===guestId)return id}catch{/* Guest is attaching. */}}},
      focusPane: id => {
        if (id !== latest.current.activeId && id !== latest.current.splitId) return
        focus(id)
        const guest = guests.current.get(id)?.element
        if (guest) guest.focus()
        else frame.current?.querySelector<HTMLElement>('[data-tab-id="' + CSS.escape(id) + '"]')?.focus({preventScroll:true})
      },
      guestId: (id, origin) => {
        try {
          const handle = guests.current.get(id ?? focusRef.current)
          if (handle && (!origin || handle.readyFor(origin))) return handle.element.getWebContentsId()
        } catch { /* The target guest may still be attaching. */ }
      },
      focus: () => useGuest(g => g.focus()),
    }
  }, [])
  const dragPointer = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (!dragging) return
    const el=frame.current!
    const handle=el.querySelector<HTMLElement>('.np-separator')!
    let pending=0, next=ratio
    const paint=()=>{
      pending=0
      el.style.setProperty('--np-left',next*100+'%')
      handle.setAttribute('aria-valuenow',String(Math.round(next*100)))
    }
    const move = (event: PointerEvent) => {
      if (event.pointerId !== dragPointer.current) return
      const bounds = el.getBoundingClientRect()
      if(latest.current.phone&&bounds.height)next=clamp((event.clientY-bounds.top)/bounds.height,.22,.78)
      else if(bounds.width)next=clamp((event.clientX-bounds.left)/bounds.width,.22,.78)
      if(!pending)pending=requestAnimationFrame(paint)
    }
    const stop = () => {
      cancelAnimationFrame(pending);paint()
      dragPointer.current=null;setRatio(next);setDragging(false)
    }
    const release = (event: PointerEvent) => { if (event.pointerId === dragPointer.current) { move(event); stop() } }
    handle.addEventListener('lostpointercapture',stop)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('blur', stop)
    return () => {
      cancelAnimationFrame(pending)
      handle.removeEventListener('lostpointercapture',stop)
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('blur', stop)
    }
  }, [dragging])
  useLayoutEffect(()=>{if(!split){dragPointer.current=null;setDragging(false);setRatio(.5)}},[split])
  function startResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button!==0) return
    event.preventDefault()
    event.currentTarget.focus({preventScroll:true})
    dragPointer.current=event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    flushSync(()=>setDragging(true))
  }
  return <div className={'np-pages' + (split ? ' np-split' : '') + (dragging ? ' np-dragging' : '')}
    ref={frame} style={{'--np-left': (ratio * 100) + '%'} as CSSProperties}>
    {mountedOrder.map(tab => {
      const pane: Pane = tab.id === activeId ? 'primary' : tab.id === splitId ? 'secondary' : 'background'
      const route = internalRoute(tab.url)
      if (pane === 'background' && (route || isHome(tab.url) || deferredIds?.has(tab.id))) return null
      const bookmarkKey = tab.id + ':' + (tab.segment ?? '')
      if (!route && !isHome(tab.url) && !bookmarks.current.has(bookmarkKey)) bookmarks.current.set(bookmarkKey, {})
      return <section key={tab.id} data-tab-id={tab.id} style={{'--tab-content-zoom':tab.contentZoom??1} as CSSProperties} data-focused={tab.id === props.focusedId || undefined} inert={pane==='background'} tabIndex={-1} className={'np-pane np-' + pane}
        aria-hidden={pane === 'background'} aria-label={pane === 'secondary' ? props.phone?'Bottom page':'Right page' : 'Browser page'}
        onFocusCapture={() => focus(tab.id)} onPointerDownCapture={() => focus(tab.id)}>
        {(route==='v3'||(tab.ultra && isWeb(tab.url))) && !tab.previewId && props.renderUltra(tab.id)}
        {route==='v3' ? null : tab.previewId ? <PreviewPane id={tab.previewId} visible={pane!=='background' && !overlayOpen && !dragging}/> : route ? props.renderInternal(tab.id, route) : isHome(tab.url) ? renderHome?.(tab.id) : !window.nativeBrowser&&(props.phone||android)&&isWeb(tab.url)?
          <MobilePage key={bookmarkKey} tab={tab} visible={pane!=='background'&&!overlayOpen&&!dragging} update={onUpdate} focus={focus}/>
          : <WebPage key={bookmarkKey} tab={tab} pane={pane} bookmark={bookmarks.current.get(bookmarkKey)!} onBranch={props.onBranch}
          onSwipe={props.onSwipe} register={register} onUpdate={onUpdate} onDock={onDock} onFocus={focus} onPagePress={props.onPagePress} overlayOpen={overlayOpen}/>}
      </section>
    })}
    {split && <div className="np-separator" role="separator" aria-label="Resize split view" aria-orientation={props.phone?'horizontal':'vertical'}
      aria-valuemin={22} aria-valuemax={78} aria-valuenow={Math.round(ratio * 100)} tabIndex={0}
      onPointerDown={startResize}
      onDoubleClick={() => setRatio(.5)}
      onKeyDown={e => {
        const [before,after]=props.phone?['ArrowUp','ArrowDown']:['ArrowLeft','ArrowRight']
        if (![before,after,'Home'].includes(e.key)) return
        e.preventDefault()
        setRatio(value => e.key === 'Home' ? .5 : clamp(value + (e.key === after ? .025 : -.025), .22, .78))
      }} />}
  </div>
})

export {Pages}
export default Pages
