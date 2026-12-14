import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {createPortal} from 'react-dom'
import { fillSaved, originOf, passwordError } from './BrowserTools'
import Icon from './Icons'

export function ToolbarPopover({anchor, title, onClose, children, align}: {align?:'start'|'end'; anchor:HTMLElement|null; title:string; onClose():void; children:ReactNode}) {
  const ref=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const position=()=>{
      if (!anchor || !ref.current) return
      const rect=anchor.getBoundingClientRect()
      ref.current.style.top=rect.bottom+8+'px'
      if (align === 'start') ref.current.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-ref.current.offsetWidth-8))+'px'
      else ref.current.style.right=Math.max(8,window.innerWidth-rect.right)+'px'
    }
    position()
    ref.current?.focus()
    window.addEventListener('resize',position)
    return ()=>{window.removeEventListener('resize',position);if(anchor?.isConnected)anchor.focus({preventScroll:true})}
  },[anchor,align])
  return <div className="chrome-pop-layer" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}>
    <div ref={ref} role="dialog" aria-label={title} tabIndex={-1} className="chrome-pop" onKeyDown={e=>{
      if(e.key==='Escape'){e.stopPropagation();onClose()}
      if(e.key==='Tab'){
        const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled)'))
        const first=buttons[0],last=buttons.at(-1)
        if(e.shiftKey && (document.activeElement===first || document.activeElement===ref.current)){e.preventDefault();last?.focus()}
        else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first?.focus()}
      }
    }}>
      <header><h2>{title}</h2><button className="tool" aria-label={'Close '+title} onClick={onClose}><Icon name="stop" size={14}/></button></header>
      {children}
    </div></div>
}

export function QuickLogins({url, guestId, onManage, onFilled}: {
  url:string; guestId():number|undefined; onManage():void; onFilled(message:string):void
}) {
  const site=originOf(url)
  const [rows,setRows]=useState<SavedLogin[]>([])
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  const [loading,setLoading]=useState(false)
  const active=useRef(true)
  useEffect(()=>{
    active.current=true
    const api=window.nativeBrowser?.passwords
    if(site && api){
      setLoading(true)
      const load=async()=>{const state=await api.status();if(!state.open)await api.unlock();return api.list()}
      const off=api.subscribe(open=>{if(!open && active.current){setRows([]);setNotice('The vault is locked.')}})
      load().then(data=>{if(active.current)setRows(data.filter(row=>row.kind!=='passkey' && row.origin===site))})
        .catch(e=>{if(active.current)setNotice(passwordError(e))}).finally(()=>{if(active.current)setLoading(false)})
      return ()=>{active.current=false;off()}
    }
    return ()=>{active.current=false}
  },[site])
  async function fill(id:string) {
    setBusy(true)
    try {
      const result=await fillSaved(id,guestId())
      if (active.current) {if(result==='Login filled.' || result.startsWith('Username filled.'))onFilled(result);else setNotice(result)}
    } catch(e) {if(active.current)setNotice(passwordError(e))}
    finally {if(active.current)setBusy(false)}
  }
  if (!window.nativeBrowser) return <>
    <p>Open the sign-in page in your device’s browser, then tap the username or password field and choose a saved login from your keyboard.</p>
    <button className="pop-link" onClick={onManage}>Open OOton vault<Icon name="forward" size={13}/></button>
  </>
  return <>{site && <small className="pop-site">{site}</small>}
    {rows.map(row=><button className="pop-row" key={row.id} disabled={busy} onClick={()=>void fill(row.id)}>
      <Icon name="key" size={16}/><span>{row.username || 'Password only'}</span><small>Autofill</small></button>)}
    {loading ? <p role="status">Checking saved logins…</p> : notice ? <p role="status">{notice}</p> : !rows.length && <p>{site?'No saved logins for this site.':'Open a sign-in page to autofill a login.'}</p>}
    <button className="pop-link" onClick={onManage}>Manage passwords<Icon name="forward" size={13}/></button>
  </>
}

export function useDownloads() {
  const [snapshot,setSnapshot]=useState<DownloadSnapshot>({revision:0,items:[]})
  useEffect(()=>{
    const api=window.nativeBrowser?.downloads
    if(!api)return
    let live=true
    const receive=(value:DownloadSnapshot)=>{
      if(live && value) setSnapshot(old=>value.revision>=old.revision ? value : old)
    }
    const unsubscribe=api.subscribe(receive)
    void api.list().then(receive).catch(()=>{})
    return ()=>{live=false;unsubscribe()}
  },[])
  return snapshot.items
}

export function bytes(value:number) {
  if(value>=1024**3)return (value/1024**3).toLocaleString(undefined,{maximumFractionDigits:1})+' GB'
  if(value<1024)return Math.round(value)+' B'
  if(value<1024*1024)return Math.round(value/1024)+' KB'
  return (value/1024/1024).toLocaleString(undefined,{maximumFractionDigits:1})+' MB'
}
function percent(received:number,total:number) {return Math.min(100,Math.max(0,Math.floor(received/total*100)))}
export function progressLabel(item:BrowserDownload) {
  if(item.done) return item.state==='completed'?'Completed':item.state==='cancelled'?'Cancelled':'Interrupted'
  const progress=item.total ? percent(item.received,item.total)+'%' : bytes(item.received)+' received'
  return (item.state==='paused'?'Paused · ':item.state==='interrupted'?'Interrupted · ':'')+progress+' · '+bytes(item.speed)+'/s'
}

export function DownloadRing({items}: {items:BrowserDownload[]}) {
  const live=items.filter(item=>!item.done)
  const known=live.length>0 && live.every(item=>item.total>0)
  const p=known ? percent(live.reduce((a,b)=>a+b.received,0),live.reduce((a,b)=>a+b.total,0)) : 0
  return <span className="download-glyph"><Icon name="download" size={17}/>
    {live.length>0 && <svg className={'transfer-ring'+(known?'':' unknown')} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="14" pathLength="100" className="ring-track"/><circle cx="16" cy="16" r="14" pathLength="100" strokeDasharray={(known?p:25)+' 100'}/></svg>}</span>
}

export function DownloadList({items,onReveal}:{items:BrowserDownload[];onReveal(id:string):void}) {
  return items.length ? <div className="transfer-list">{items.map(item=><button type="button" className="pop-row" key={item.id} disabled={!item.canReveal} title="Show in Finder" onClick={()=>onReveal(item.id)}>
    <Icon name={item.state==='completed'?'folder':'download'} size={16}/><span><strong>{item.filename}</strong><small>{progressLabel(item)}</small></span></button>)}</div> : <p>No downloads this session.</p>
}

export function DownloadPill({items,onReveal,onList}:{items:BrowserDownload[];onReveal(id:string):void;onList():void}) {
  const [,tick]=useState(0)
  const active=items.filter(item=>!item.done)
  const last=items.reduce<BrowserDownload|undefined>((latest,item)=>item.finishedAt>(latest?.finishedAt??0)?item:latest,undefined)
  useEffect(()=>{
    if(!last || Date.now()-last.finishedAt>=5500)return
    const times=[5300,5500].map(ms=>setTimeout(()=>tick(n=>n+1),Math.max(0,last.finishedAt+ms-Date.now())+10))
    return ()=>times.forEach(clearTimeout)
  },[last?.finishedAt])
  const item=active[0] ?? (last && Date.now()-last.finishedAt<5500 ? last : undefined)
  if(!item)return null
  const p=item.total?percent(item.received,item.total):undefined
  const finished=item.state==='completed'
  return <div className="transfer-pill" data-exiting={item.done && Date.now()-item.finishedAt>=5300 || undefined} data-state={item.state}>
    <button type="button" className="transfer-main" title={item.canReveal?'Show in Finder':'View downloads'} onClick={()=>item.canReveal?onReveal(item.id):onList()}>
      {item.done?<span className="transfer-result"><Icon name={finished?'check':'stop'} size={17}/></span>:<DownloadRing items={[item]}/>}
      <span className="transfer-copy"><strong>{item.filename}</strong><small>{progressLabel(item)}</small></span>
    </button>{active.length>1&&<button className="transfer-more" onClick={onList} aria-label={'View all '+active.length+' downloads'}>+{active.length-1}</button>}
    {!item.done && <span className="island-progress" role="progressbar" aria-label={'Downloading '+item.filename} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p}>
      <i style={{width:p===undefined?'22%':p+'%'}}/></span>}
    {item.done&&<span className="visually-hidden" role="status">{item.filename} · {progressLabel(item)}</span>}
  </div>
}

export function DownloadControls({open,quiet,onToggle,onClose,onReveal,onManage,onActivity}:{onActivity(active:boolean):void;onManage():void;open:boolean;quiet:boolean;onToggle():void;onClose():void;onReveal(id:string):void}) {
  const items=useDownloads(),anchor=useRef<HTMLButtonElement>(null)
  const transferring=items.some(item=>!item.done && item.state==='progressing')
  useEffect(()=>{onActivity(transferring)},[transferring,onActivity])
  const shell=anchor.current?.closest('.browser-shell')
  return <><button ref={anchor} className="tool" title="Downloads" aria-label="Downloads" aria-haspopup="dialog" aria-expanded={open} onClick={onToggle}><DownloadRing items={items}/></button>
    {shell&&createPortal(open?<ToolbarPopover title="Downloads" anchor={anchor.current} onClose={onClose}><DownloadList items={items} onReveal={onReveal}/><button className="pop-link" onClick={onManage}>Show all downloads<Icon name="forward" size={13}/></button></ToolbarPopover>:
      quiet?null:<DownloadPill items={items} onReveal={onReveal} onList={onToggle}/>,shell)}</>
}
