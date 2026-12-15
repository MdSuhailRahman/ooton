import {phoneKey} from './mobileProfile'
import { useSyncExternalStore } from 'react'
import { workspaces, type Workspace } from './session'
import { selectWallpaper, type WallpaperTheme } from './wallpapers'

export type Site = { title: string; url: string; favicon?: string; folders?:string[][]; chromeProfile?:string }
export type Collection = 'shortcuts' | 'favorites'

const site = (title: string, url: string): Site => ({ title, url })
const presets: Record<Workspace, Site[]> = {
  Work: [site('GitHub', 'https://github.com/'), site('Figma', 'https://www.figma.com/'), site('Linear', 'https://linear.app/'), site('Notion', 'https://www.notion.so/')],
  Study: [site('Wikipedia', 'https://www.wikipedia.org/'), site('Scholar', 'https://scholar.google.com/'), site('Archive', 'https://archive.org/'), site('Khan', 'https://www.khanacademy.org/')],
  Media: [site('YouTube', 'https://www.youtube.com/'), site('Spotify', 'https://open.spotify.com/'), site('Vimeo', 'https://vimeo.com/'), site('Bandcamp', 'https://bandcamp.com/')],
}

const fifth:Record<Workspace,Site> = {
  Work:site('Wikipedia','https://www.wikipedia.org/'), Study:site('GitHub','https://github.com/'),
  Media:site('Archive','https://archive.org/'),
}
export const optionalSites:Record<Workspace,Site[]> = {
  Work:[site('Google','https://www.google.com/'),site('YouTube','https://www.youtube.com/')],
  Study:[site('Notion','https://www.notion.so/'),site('YouTube','https://www.youtube.com/')],
  Media:[site('Wikipedia','https://www.wikipedia.org/'),site('Google','https://www.google.com/')],
}

export const placements = [
  { brand: site('Adobe', 'https://www.adobe.com/') },
  { brand: site('Steam', 'https://store.steampowered.com/') },
] as const

type StartData = {
  shortcuts: Record<Workspace, Site[]>
  favorites: Site[]
  wallpaper: Partial<Record<WallpaperTheme, string>>
  hiddenPlacements: Partial<Record<Workspace, string[]>>
}

export function siteURL(input: string) {
  const text = input.trim()
  if (!text || /\s/.test(text)) throw new Error('Enter a website address, such as example.com.')
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(text) && !/^[\w.-]+:\d+(?:[/?#]|$)/.test(text)
  let url: URL
  try { url = new URL(hasScheme ? text : 'https://' + text) }
  catch { throw new Error('Enter a valid website address.') }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      (!hasScheme && !url.hostname.includes('.') && url.hostname !== 'localhost' && !url.hostname.startsWith('['))) {
    throw new Error('Enter an HTTP or HTTPS website address.')
  }
  return url.href
}

function readSites(value: unknown, fallback: Site[]): Site[] {
  if (!Array.isArray(value)) return fallback
  const sites = new Map<string, Site>()
  for (const row of value) {
    if (typeof row?.title !== 'string' || !row.title.trim() || typeof row.url !== 'string') continue
    try {
      const url = siteURL(row.url)
      sites.set(url, { title: row.title.trim(), url, favicon: validIcon(row.favicon), folders:Array.isArray(row.folders)?row.folders.filter((p:unknown)=>Array.isArray(p)&&p.every(s=>typeof s==="string")):undefined, chromeProfile:typeof row.chromeProfile==="string"?row.chromeProfile:undefined })
    } catch { /* Ignore a damaged entry without losing the rest of the collection. */ }
  }
  return [...sites.values()]
}

const key = phoneKey('untitled.start-page.v1')
function restore(): StartData {
  let saved
  try { saved = JSON.parse(localStorage.getItem(key) || 'null') } catch { /* Start with the defaults. */ }
  const shortcuts = { ...presets }
  for (const ws of workspaces) {
    const baseline=presets[ws], legacy=saved?.shortcuts?.[ws]
    const original=Array.isArray(legacy)&&legacy.length===baseline.length&&legacy.every((row,i)=>row?.url===baseline[i].url&&row?.title===baseline[i].title)
    shortcuts[ws]=!legacy || (saved?.dialVersion!==2 && original) ? [...baseline,fifth[ws]] : readSites(legacy,[...baseline,fifth[ws]])
  }
  const wallpaper = saved?.wallpaper
  const hiddenPlacements: StartData['hiddenPlacements'] = {}
  for (const ws of workspaces) if (Array.isArray(saved?.hiddenPlacements?.[ws])) {
    hiddenPlacements[ws] = saved.hiddenPlacements[ws].filter((url: string) => placements.some(p => p.brand.url === url) || optionalSites[ws].some(p=>p.url===url))
  }
  return { shortcuts, favorites: readSites(saved?.favorites, []), wallpaper: wallpaper && typeof wallpaper === 'object' ? wallpaper : {}, hiddenPlacements }
}

let data: StartData
const listeners = new Set<() => void>()
function snapshot() { return data ??= restore() }
function notify() { for (const listener of listeners) listener() }
function onStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== key) return
  data = restore()
  notify()
}
function subscribe(listener: () => void) {
  if (!listeners.size) window.addEventListener('storage', onStorage)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) window.removeEventListener('storage', onStorage)
  }
}
function update(next: StartData) {
  data = next
  try { localStorage.setItem(key, JSON.stringify({...next,dialVersion:2})) } catch { /* Retain this session's changes in memory. */ }
  notify()
}
export function useStartData() { return useSyncExternalStore(subscribe, snapshot) }

function validIcon(raw: unknown) {
  if (typeof raw !== 'string' || !/^https?:\/\//i.test(raw)) return undefined
  try { const u = new URL(raw); return u.username || u.password ? undefined : u.href } catch { return undefined }
}

export function saveSite(collection: Collection, ws: Workspace, value: Site | null, previous?: Site, placement?: string) {
  const state = snapshot()
  const current = collection === 'favorites' ? state.favorites : state.shortcuts[ws]
  const normalized = value ? { title: value.title.trim(), url: siteURL(value.url), favicon: validIcon(value.favicon) } : null
  if (normalized && !normalized.title) throw new Error('Give the site a name.')
  if (normalized && current.some(s => s.url === normalized.url && s.url !== previous?.url)) {
    throw new Error('This site is already in ' + (collection === 'favorites' ? 'Favorites.' : 'Speed Dial.'))
  }
  const sites = current.slice()
  const index = previous ? sites.findIndex(s => s.url === previous.url) : -1
  if (previous && index < 0) throw new Error('This site has already been removed.')
  if (index >= 0) sites.splice(index, 1, ...(normalized ? [normalized] : []))
  else if (normalized) sites.push(normalized)
  if (collection === 'favorites') update({ ...state, favorites: sites })
  else {
    const hiddenPlacements = placement ? {...state.hiddenPlacements, [ws]: [...new Set([...(state.hiddenPlacements[ws] || []), placement])]} : state.hiddenPlacements
    update({ ...state, hiddenPlacements, shortcuts: { ...state.shortcuts, [ws]: sites } })
  }
}
export function changeWallpaper(theme: WallpaperTheme) {
  const state = snapshot()
  const next = selectWallpaper(theme, state.wallpaper[theme], true)
  update({ ...state, wallpaper: { ...state.wallpaper, [theme]: next.id } })
}

export function mergeChromeSites(rows:Site[],profile:string,workspace:Workspace,fill:boolean){
  const state=snapshot()
  const incoming=new Map(rows.map(site=>[site.url,{...site,chromeProfile:profile}]))
  const favorites=state.favorites.flatMap(site=>{
    const next=incoming.get(site.url)
    incoming.delete(site.url)
    if(site.chromeProfile!==profile)return [site]
    return next?[next]:[]
  }).concat([...incoming.values()])
  const pins=state.shortcuts[workspace],urls=new Set(pins.map(s=>s.url))
  const extra=fill?rows.filter(s=>!urls.has(s.url)).slice(0,Math.max(0,7-pins.length)):[]
  const next={...state,favorites,shortcuts:{...state.shortcuts,[workspace]:[...pins,...extra]}}
  localStorage.setItem(key,JSON.stringify({...next,dialVersion:2}))
  data=next;notify()
}

export function seedStartSites(workspace:Workspace,sites:Site[]) {
  const state=snapshot(),pins=state.shortcuts[workspace]
  const pinned=new Map(pins.map(s=>[s.url,s])),incoming=new Set(sites.map(s=>s.url)),saved=new Set(state.favorites.map(s=>s.url))
  update({...state,shortcuts:{...state.shortcuts,[workspace]:[
    ...sites.map(s=>pinned.get(s.url)??s),...pins.filter(s=>!incoming.has(s.url))
  ]},favorites:[...state.favorites,...sites.filter(s=>!saved.has(s.url))]})
}
