import {useEffect,useId,useMemo,useRef,useState,type RefObject} from 'react'
import {useVisits} from './browsingHistory'
import {googleSearch,searchSuggestions} from './searchSuggestions'
import SiteIcon,{BrandMark} from './SiteIcon'
import type {Site} from './startSites'
import Icon from './Icons'

export default function SpotlightSearch({pins,favorites,remoteEnabled,onNavigate,inputRef,onTyping}:{inputRef:RefObject<HTMLInputElement|null>;onTyping(active:boolean):void;pins:Site[];favorites:Site[];remoteEnabled:boolean;onNavigate(url:string):void}){
  const [value,setValue]=useState(''),[open,setOpen]=useState(false),[active,setActive]=useState(-1),[composing,setComposing]=useState(false)
  const [remote,setRemote]=useState<{term:string;rows:string[]}>({term:'',rows:[]})
  const idle=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  useEffect(()=>()=>clearTimeout(idle.current),[])
  function inputChanged(text:string){
    setValue(text);setOpen(true);setActive(-1)
    onTyping(true)
    clearTimeout(idle.current)
    idle.current=setTimeout(()=>onTyping(false),350)
  }
  const visits=useVisits(),id=useId(),term=value.trim()
  const choices=useMemo(()=>searchSuggestions(term,pins,favorites,visits,remoteEnabled&&remote.term===term?remote.rows:[]),[term,pins,favorites,visits,remote,remoteEnabled])
  const shown=open&&!composing&&choices.length>0
  useEffect(()=>{
    const api=window.nativeBrowser
    if(!api||!remoteEnabled||!open||composing||term.length<2||term.length>120||/[/:@]/.test(term))return
    let live=true
    const timer=setTimeout(()=>{void api.suggest(term).then(rows=>{if(live)setRemote({term,rows})}).catch(()=>{})},190)
    return ()=>{live=false;clearTimeout(timer)}
  },[term,composing,open,remoteEnabled])
  function go(url:string){setOpen(false);setActive(-1);onNavigate(url)}
  return <div className="spotlight">
    <form className="start-search" role="search" aria-label="Google search" onSubmit={e=>{
      e.preventDefault();if(term&&!composing)go(shown&&active>=0&&choices[active]?choices[active].url:googleSearch(term))
    }}>
      <BrandMark name="Google"/><input ref={inputRef} type="search" role="combobox" aria-label="Search Google" aria-expanded={shown} aria-autocomplete="list"
        aria-controls={shown?id:undefined} aria-activedescendant={shown&&active>=0?id+'-'+active:undefined} placeholder="Search Google" autoComplete="off" autoCapitalize="none" spellCheck={false}
        value={value} onChange={e=>inputChanged(e.target.value)} onFocus={()=>setOpen(true)} onBlur={()=>{clearTimeout(idle.current);onTyping(false);setOpen(false);setActive(-1)}}
        onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)} onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==='Escape'&&shown){e.preventDefault();e.stopPropagation();setOpen(false);setActive(-1)}
          if((e.key==='ArrowUp'||e.key==='ArrowDown')&&choices.length){
            e.preventDefault();setOpen(true);setActive(i=>e.key==='ArrowDown'?(i+1)%choices.length:(i<=0?choices.length-1:i-1))
          }
        }}/>
      <kbd aria-hidden="true">⌘ K</kbd>
    </form>
    {shown&&<div id={id} role="listbox" aria-label="Search suggestions" className="suggestion-list">{choices.map((row,i)=>
      <div role="option" key={row.url} id={id+'-'+i} aria-selected={i===active} className="suggestion-option"
        onMouseDown={e=>e.preventDefault()} onClick={()=>go(row.url)} onMouseMove={()=>setActive(i)}>
        {row.kind==='site'?<SiteIcon site={{url:row.url,title:row.label}} localOnly={false}/>:<Icon name="search" size={16}/>}
        <span>{row.label}</span><small>{row.detail}</small></div>)}</div>}
  </div>
}
