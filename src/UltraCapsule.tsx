import {useEffect,useState} from 'react'
import {BrandMark} from './SiteIcon'
import {internalRoute} from './internalRoutes'
import {resolveAddress} from './session'
import {googleSearch} from './searchSuggestions'
import './ultra-capsule.css'

const dialKey='ooton.ultra-v3.dial'
function website(value:string) {
  try {
    const url=new URL(/^[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:[/?#]|$)/.test(value)?'https://'+value:value)
    if (['https:','http:'].includes(url.protocol) && !url.username && !url.password) return url
  } catch { /* Incomplete addresses stay in the editor. */ }
}
function savedDial():string[] {
  try {
    const urls:unknown=JSON.parse(localStorage.getItem(dialKey)||'[]')
    return Array.isArray(urls)?urls.filter((u):u is string=>typeof u==='string' && !!website(u)):[]
  } catch { return [] }
}
function DockIcon({kind}:{kind:'home'|'phone'|'instagram'|'school'}) {
  if(kind==='instagram')return <span aria-hidden="true" className="ultra-ig"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17" cy="7" r="1" fill="white" stroke="none"/></svg></span>
  return <svg aria-hidden="true" viewBox="0 0 24 24">{kind==='home'?<path d="M1 11 12 2l5 4V3h3v6l3 2-2 2-9-7-9 7zm3 2 8-6 8 6v9h-6v-6h-4v6H4z"/>:kind==='phone'?<><path fill="#4bad50" d="M12 0a12 12 0 0 0-10 18l-1 5 5-1A12 12 0 1 0 12 0Z"/><path fill="white" d="M7 5c-3 2-2 5 0 8 3 4 9 7 11 4l1-2-4-2-1.5 2c-2-1-4-2.7-5-4.5l1.3-1.7L8 5z"/></>:<><path fill="#242942" d="m1 8 11-6 11 6-11 6zM5 12l7 4 7-4v6l-7 4-7-4z"/></>}</svg>
}

interface Props {
  url:string; back:boolean; forward:boolean
  go(direction:'past'|'future'):void; open(url:string):void; reload():void
}
export default function UltraCapsule({url,back,forward,go,open,reload}:Props){
  const home=internalRoute(url)==='v3'
  const [address,setAddress]=useState(''),[query,setQuery]=useState('')
  const [adding,setAdding]=useState(false),[shortcut,setShortcut]=useState(''),[error,setError]=useState('')
  const [sites,setSites]=useState(savedDial)
  useEffect(()=>{setAddress(home?'':url);setQuery('');setAdding(false);setError('')},[url,home])
  useEffect(()=>{const sync=(e:StorageEvent|Event)=>{if(!('key' in e)||e.key===dialKey)setSites(savedDial())}
    window.addEventListener('storage',sync);window.addEventListener('ultra-dial-changed',sync)
    return ()=>{window.removeEventListener('storage',sync);window.removeEventListener('ultra-dial-changed',sync)}
  },[])
  function save(){
    const u=website(shortcut.trim())
    if(!u){setError('Enter a website address.');return}
    const next=[...new Set([...savedDial(),u.href])]
    try{localStorage.setItem(dialKey,JSON.stringify(next))}catch{setError('This shortcut could not be saved.');return}
    setSites(next);window.dispatchEvent(new Event('ultra-dial-changed'));setAdding(false)
  }
  const dial=(label:string,target:string,icon:string)=><button type="button" title={label} aria-label={label} onClick={()=>open(target)}><BrandMark name={icon}/></button>
  return <section className="ultra-stage" aria-label="Ultra Browser v3" data-home={home}>
    <nav className="ultra-side" aria-label="Ultra dock">
      <button title="Ultra Home" aria-label="Ultra Home" onClick={()=>{if(home){setQuery('');setAddress('');setAdding(false);setError('')}else open('ooton://v3')}}><DockIcon kind="home"/></button>
      <button title="WhatsApp" aria-label="WhatsApp" onClick={()=>open('https://web.whatsapp.com/')}><DockIcon kind="phone"/></button>
      <button title="Instagram" aria-label="Instagram" onClick={()=>open('https://www.instagram.com/')}><DockIcon kind="instagram"/></button>
      <button title="Australian International School" aria-label="Australian International School" onClick={()=>open('https://ausisdhaka.edu.bd/')}><DockIcon kind="school"/></button>
    </nav>
    <form aria-label="Ultra navigation" className="ultra-nav" onSubmit={e=>{e.preventDefault();if(!address.trim())return;try{open(resolveAddress(address));setError('')}catch{setError('Check the address and try again.')}}}>
      <button type="button" aria-label="Ultra Back" disabled={!back} onClick={()=>go('past')}>◀</button>
      <button type="button" aria-label="Ultra Forward" disabled={!forward} onClick={()=>go('future')}>▶</button>
      <button type="button" aria-label="Ultra Reload" onClick={reload}>⟳</button>
      <label><input aria-label="Search or URL" placeholder="Search or URL" value={address} onChange={e=>setAddress(e.target.value)}/></label>
    </form>
    {home && <div className="ultra-launcher">
      <form aria-label="Ultra web search" onSubmit={e=>{e.preventDefault();if(query.trim())open(googleSearch(query))}}>
        <input aria-label="Search the web" placeholder="Search the web" value={query} onChange={e=>setQuery(e.target.value)}/>
        {dial('YouTube','https://www.youtube.com/','YouTube')}{dial('Google','https://www.google.com/','Google')}
      </form>
      <div className="ultra-dial">{dial('Google Search','https://www.google.com/','Google')}{dial('Bing','https://www.bing.com/','Google')}
        <button aria-label="Add Ultra shortcut" title="Add shortcut" onClick={()=>{setShortcut('');setError('');setAdding(!adding)}}><span className="ultra-plus">+</span></button>
        <button aria-label="Twinkl" title="Twinkl" onClick={()=>open('https://www.twinkl.com/')}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="#26373b" strokeWidth="1.6"><path d="M12 5V2m-2 0h4M4 18v-5m16 5v-5"/><rect x="5" y="5" width="14" height="14" rx="5" fill="#cddde2"/><rect x="7" y="8" width="10" height="5" rx="2"/><path d="M9 10h1m4 0h1m-5 6h4"/></svg></button>
        {sites.map(u=><button key={u} title={u} aria-label={'Open '+new URL(u).hostname} onClick={()=>open(u)}>{new URL(u).hostname.replace(/^www\./,'')[0].toUpperCase()}</button>)}
      </div>
      {adding && <form className="ultra-add" onSubmit={e=>{e.preventDefault();save()}} onKeyDown={e=>{if(e.key==='Escape'){setAdding(false);setError('')}}}>
        <input autoFocus aria-label="Shortcut website" placeholder="Website address" value={shortcut} onChange={e=>setShortcut(e.target.value)}/><button>Save</button>
      </form>}
    </div>}
    {error && <p role="alert" className="ultra-error">{error}</p>}
    <button className="ultra-return" onClick={()=>open('')}>Ultra Browser v3 (2025 Exhibition) → Return to OOton</button>
  </section>
}
