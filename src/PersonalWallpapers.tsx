import {useRef, useState, useSyncExternalStore} from 'react'
import Icon from './Icons'
import {photoTypes, photoError, prepareWallpaper} from './personalPhotos'
import {wallpaperThemes, type WallpaperTheme} from './wallpapers'
import './personal-wallpapers.css'

import {webWallpapers} from './webWallpapers'
const api = window.nativeBrowser?.profile?.guest ? undefined : window.nativeBrowser?.wallpapers ??
  (!window.nativeBrowser && typeof indexedDB!=='undefined'?webWallpapers:undefined)
const listeners = new Set<() => void>()
let collection:PersonalWallpaperState = {active:null, items:[], photo:null, unavailable:false, revision:-1}
let busy = false
let error = ''
let loading = !!api
let snapshot = {collection,busy,error,loading}
function publish() {
  snapshot = {collection,busy,error,loading}
  for (const listen of listeners) listen()
}
function receive(next:PersonalWallpaperState) {
  if (next.revision < collection.revision) return
  collection = next
  loading = false
  error = next.unavailable ? 'This wallpaper is unavailable. Choose another photo or a theme.' : ''
  publish()
}

async function load() {
  if (!api) return
  try { receive(await api.run('read')) }
  catch (reason) {
    loading = false
    error = photoError(reason,'Could not load your wallpapers. Please try again.')
    publish()
  }
}
function subscribe(listen:()=>void) {
  listeners.add(listen)
  return () => { listeners.delete(listen) }
}
if (api) {
  api.subscribe(receive)
  void load()
}
export function usePersonalWallpapers() {
  return useSyncExternalStore(subscribe,()=>snapshot)
}

async function change(operation:()=>Promise<PersonalWallpaperState>) {
  if (busy) return false
  busy = true
  error = ''
  publish()
  try {
    receive(await operation())
    return true
  } catch (reason) {
    error = photoError(reason,'Could not save your wallpaper. Please try again.')
    return false
  } finally {
    busy = false
    publish()
  }
}

export async function restoreBuiltInWallpaper() {
  if (!api) return true
  if (loading || busy) return false
  return !collection.active || change(()=>api.run('select',null))
}
export function nextPersonalWallpaper() {
  if (!api || !collection.active) return
  const items = collection.items
  const position = items.findIndex(item => item.id === collection.active)
  const next = items.length > 1 ? items[(position+1)%items.length].id : null
  void change(()=>api.run('select',next))
}

function importPhotos(files:File[]) {
  if (!api || !files.length) return
  void change(async () => {
    if (files.length + collection.items.length > 12) throw Error('You can keep up to 12 wallpapers. Remove a photo to make room.')
    const photos = []
    for (const file of files) photos.push(await prepareWallpaper(file))
    return api.run('add',photos)
  })
}

export function AddWallpaper({compact=false}:{compact?:boolean}) {
  const input = useRef<HTMLInputElement>(null)
  const {busy,error,loading} = usePersonalWallpapers()
  if (!api) return null
  return <>
    <input type="file" ref={input} hidden multiple accept={photoTypes} aria-label="Wallpaper files"
      onChange={event=>{
        const files = Array.from(event.currentTarget.files || [])
        event.currentTarget.value = ''
        importPhotos(files)
      }}/>
    <button type="button" className={compact?'stage-wallpaper':'ip-button photo-add'}
      title="Add wallpaper" aria-label="Add wallpaper" disabled={busy||loading} onClick={()=>input.current?.click()}>
      <Icon name={compact?'photo':'plus'} size={15}/>{!compact && (busy?'Saving…':'Add photos…')}
    </button>
    {compact && error && <div className="wallpaper-notice" role="alert">{error}
      <button type="button" onClick={clearError} aria-label="Dismiss"><span aria-hidden="true">×</span></button>
    </div>}
  </>
}
function clearError() { error = ''; publish() }

export function WallpaperSettings({theme,onTheme,doodles,onDoodles}:{
  theme:WallpaperTheme;onTheme(theme:WallpaperTheme):void
  doodles:boolean;onDoodles(enabled:boolean):void
}) {
  const {collection,busy,error,loading} = usePersonalWallpapers()
  const [removing,setRemoving] = useState<string>()
  const pending = collection.items.find(item=>item.id===removing)
  return <>
    <div className="ds-wall-settings"><h3>Wallpaper theme</h3>
      <div className="opt-segments" role="group" aria-label="Wallpaper theme">
        {wallpaperThemes.map(item=><button key={item} disabled={busy||loading} aria-pressed={!collection.active&&item===theme}
          onClick={async()=>{if(await restoreBuiltInWallpaper()) onTheme(item)}}>{item}</button>)}
      </div>
    </div>
    <button type="button" className="doodle-switch" role="switch" aria-label="Doodles"
      aria-checked={doodles} onClick={()=>onDoodles(!doodles)}>
      <Icon name="spark" size={18}/><span>Doodles</span><small>{doodles?'On':'Off'}</small><i aria-hidden="true"/>
    </button>
    {api && <section className="personal-wallpapers" aria-label="My wallpapers">
      <div className="pref-pair"><div><strong>My photos</strong>
        <small>JPEG, PNG or WebP · 25 MB each · {collection.items.length} of 12 saved in this profile</small>
      </div><AddWallpaper/></div>
      {collection.items.length>0 && <div className="wallpaper-grid">
        {collection.items.map(({id,preview},index)=><div key={id} className="wallpaper-card">
          <button type="button" className="wallpaper-preview" disabled={busy} aria-label={'Use wallpaper '+(index+1)}
            aria-pressed={collection.active===id} onClick={()=>void change(()=>api.run('select',id))}>
            <img src={preview} alt="" draggable={false}/>
            {collection.active===id && <span><Icon name="check" size={13}/></span>}
          </button>
          <button type="button" className="wallpaper-remove" title="Remove wallpaper" disabled={busy}
            aria-label={'Remove wallpaper '+(index+1)} onClick={()=>setRemoving(id)}><Icon name="trash" size={12}/></button>
        </div>)}
      </div>}
      {pending && <div className="wallpaper-confirm" role="group" aria-label="Remove wallpaper">
        <img src={pending.preview} alt=""/>Remove from OOton?
        <button type="button" className="ip-button" disabled={busy} onClick={()=>setRemoving(undefined)}>Cancel</button>
        <button type="button" className="ip-button" disabled={busy} onClick={async()=>{
          if (await change(()=>api.run('remove',pending.id))) setRemoving(undefined)
        }}>Remove</button>
      </div>}
      {error && <div role="alert" className="wallpaper-error">{error} <button className="ip-button" onClick={()=>void load()}>Reload</button></div>}
    </section>}
  </>
}
