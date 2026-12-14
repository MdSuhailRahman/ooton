import './shortcut-editor.css'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icons'
import SiteIcon from './SiteIcon'
import { type Collection, type Site, siteURL, saveSite } from './startSites'
import type { Workspace } from './session'

export type ShortcutEditor = { collection: Collection; original?: Site; anchor: HTMLElement | null; placement?: string }
function previewAddress(text: string) {
  try { return siteURL(text) } catch { return '' }
}
export default function ShortcutPopover({editor, workspace, choices, onClose}: {
  editor:ShortcutEditor; workspace:Workspace; choices:Site[]; onClose():void
}) {
  const [name, setName] = useState(editor.original?.title || '')
  const [url, setUrl] = useState(editor.original?.url || '')
  const [sample, setSample] = useState(previewAddress(url))
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const headingId = useId(), choicesId = useId()
  const noun = editor.collection === 'favorites' ? 'favorite' : 'shortcut'
  const heading = (editor.original ? 'Edit ' : 'Add ') + noun
  const known = [editor.original, ...choices].find(s => s?.url === sample)
  useEffect(() => {
    const timer = setTimeout(()=>setSample(previewAddress(url)), 220)
    return () => clearTimeout(timer)
  }, [url])
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    const place = () => {
      const box = editor.anchor?.getBoundingClientRect()
      const {width, height} = el.getBoundingClientRect()
      const x = box ? box.left + box.width / 2 - width / 2 : (innerWidth-width)/2
      const y = !box ? (innerHeight-height)/2 : box.bottom + height + 18 <= innerHeight ? box.bottom + 9 : box.top - height - 9
      el.style.left = Math.max(12, Math.min(innerWidth-width-12,x)) + 'px'
      el.style.top = Math.max(12, Math.min(innerHeight-height-12,y)) + 'px'
    }
    place()
    field.current?.focus()
    const size = new ResizeObserver(place)
    size.observe(el)
    window.addEventListener('resize', place)
    return () => { size.disconnect(); window.removeEventListener('resize',place); el.close() }
  }, [editor.anchor])
  function submit(remove=false) {
    try {
      const row = remove ? null : {title:name, url, favicon:[editor.original, ...choices].find(s=>s?.url === previewAddress(url))?.favicon}
      saveSite(editor.collection, workspace, row, editor.placement ? undefined : editor.original, editor.placement)
      onClose()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save the site.') }
  }
  return <dialog ref={dialog} className="shortcut-popover" aria-labelledby={headingId}
    onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{
      if(e.target!==dialog.current)return
      const b=dialog.current!.getBoundingClientRect()
      if(e.clientX<b.left || e.clientX>b.right || e.clientY<b.top || e.clientY>b.bottom)onClose()
    }}>
    <form onSubmit={e=>{e.preventDefault();submit()}}>
      <header><h3 id={headingId}>{heading}</h3>{editor.original && <button type="button" className="shortcut-delete" aria-label={'Delete '+noun} title={'Delete '+noun} onClick={()=>submit(true)}><Icon name="trash" size={17}/></button>}</header>
      <div className="shortcut-preview"><span className="shortcut-preview-icon">{sample ? <SiteIcon site={{title:name || new URL(sample).hostname,url:sample,favicon:known?.favicon}} localOnly={false}/> : <Icon name="globe" size={29}/>}</span>
        <div><strong>{name.trim() || (sample ? new URL(sample).hostname : 'Logo preview')}</strong><small>{sample ? new URL(sample).host : 'Enter a website address'}</small></div></div>
      <label>Name<input ref={field} autoComplete="off" value={name} maxLength={80} required placeholder="Site name" onChange={e=>{setError('');setName(e.target.value)}}/></label>
      <label>URL<input type="text" list={choices.length ? choicesId : undefined} inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} value={url} required placeholder="https://example.com"
        onChange={e=>{setError('');setUrl(e.target.value);const selected=choices.find(s=>s.url===e.target.value);if(selected&&!name.trim())setName(selected.title)}}/></label>
      {choices.length>0 && <datalist id={choicesId}>{choices.map(s=><option key={s.url} value={s.url}>{s.title}</option>)}</datalist>}
      {error && <p role="alert" className="shortcut-error">{error}</p>}
      <footer><button type="button" onClick={onClose}>Cancel</button><button type="submit" className="shortcut-save">Save</button></footer>
    </form>
  </dialog>
}
