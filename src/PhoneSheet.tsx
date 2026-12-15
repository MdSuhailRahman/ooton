import {useEffect,useRef,useState,type TouchEvent} from 'react'
import {WallpaperSettings} from './PersonalWallpapers'
import type {WallpaperTheme} from './wallpapers'
import {phoneProfiles,phoneProfile,switchPhoneProfile,addPhoneProfile} from './mobileProfile'
import {phonePages,android} from './MobilePage'
import {answerQuestion} from './mobileTutor'
import Icon from './Icons'

export type Sheet='Tools'|'Profiles'|'Wallpapers'|'AI Tutor'
type Props={sheet:Sheet;change(sheet:Sheet):void;close():void;split():void;splitActive:boolean;active:string;web:boolean;
  doodles:boolean;setDoodles(enabled:boolean):void;theme:WallpaperTheme;setTheme(theme:WallpaperTheme):void;switchProfile():void}

export function useThumbBar(phone:boolean,key:string,blocked:boolean,openTools:()=>void){
  const [slim,set]=useState(false)
  const origin=useRef<{clientX:number;clientY:number}|undefined>(undefined)
  useEffect(()=>{
    set(false)
    if(!phone||blocked)return
    const positions=new WeakMap<Element,number>()
    const scroll=(e:Event)=>{
      const el=e.target
      if(!(el instanceof Element)||!el.closest('.np-pane')||el.closest('.discover-sheet'))return
      const last=positions.get(el)||0
      if(el.scrollTop>6&&Math.abs(last-el.scrollTop)<12)return
      positions.set(el,el.scrollTop)
      set(el.scrollTop>6&&el.scrollTop>last)
    }
    const page=(e:Event)=>set(!!(e as CustomEvent<boolean>).detail)
    document.addEventListener('scroll',scroll,true)
    window.addEventListener('ooton-scroll',page)
    return ()=>{document.removeEventListener('scroll',scroll,true);window.removeEventListener('ooton-scroll',page)}
  },[phone,key,blocked])
  return {slim:phone&&!blocked&&slim,expand:()=>set(false),gestures:{
    onTouchStart(e:TouchEvent){if(phone)origin.current=e.touches.length===1?e.touches[0]:undefined},
    onTouchEnd(e:TouchEvent){
      const t=origin.current,u=e.changedTouches[0];origin.current=undefined
      if(t&&u&&t.clientY-u.clientY>36&&t.clientY-u.clientY>Math.abs(t.clientX-u.clientX)){
        if(e.cancelable)e.preventDefault()
        openTools()
      }
    }
  }}
}
function Tutor({web,active}:Pick<Props,'web'|'active'>){
  const [context,passage]=useState(''),[question,ask]=useState(''),[result,answer]=useState(''),[busy,working]=useState(false)
  return <form className="phone-editor" onSubmit={async e=>{
    e.preventDefault()
    if(busy)return
    working(true);answer('')
    try{answer(await answerQuestion(question,context))}
    catch(error){console.error('Tutor runtime',error instanceof Error?error.name:'initialization failure');answer('The offline model could not start. Use a current browser with WebAssembly and retry.')}
    finally{working(false)}
  }}>
    <p>Ask about a short passage. The model reads the beginning of the text on this device. Check its answer against the original.</p>
    {web&&android&&<button type="button" disabled={busy} onClick={async()=>{
      try{const {text}=await phonePages.passage({id:active});passage(text.slice(0,1600));answer(text?'':'Select and paste some text from the page.')}
      catch{answer('Copy a passage from the page and paste it below.')}
    }}>Use page text</button>}
    <label>Passage<textarea required maxLength={1600} rows={5} disabled={busy} placeholder="Paste a paragraph here" value={context} onChange={e=>{passage(e.target.value);answer('')}}/></label>
    <label>Question<input required maxLength={200} disabled={busy} placeholder="What would you like to know?" value={question} onChange={e=>{ask(e.target.value);answer('')}}/></label>
    <button className="phone-primary" disabled={busy||!question.trim()||!context.trim()}>{busy?'Reading…':'Find answer'}</button>
    <output aria-live="polite">{result}</output>
  </form>
}
export function PhoneSheet(p:Props){
  const ref=useRef<HTMLDialogElement>(null),start=useRef(0)
  const [name,setName]=useState(''),[error,setError]=useState('')
  useEffect(()=>{const d=ref.current!;d.showModal();return()=>d.close()},[])
  useEffect(()=>{ref.current!.scrollTop=0;setError('')},[p.sheet])
  function select(id?:string){
    try{p.switchProfile();if(id)switchPhoneProfile(id);else addPhoneProfile(name)}
    catch(e){setError(e instanceof Error?e.message:'Unable to store this profile.')}
  }
  return <dialog ref={ref} className="phone-sheet" aria-label={p.sheet} onCancel={e=>{e.preventDefault();p.close()}}
    onClick={e=>{if(e.target===ref.current&&e.clientY<ref.current!.getBoundingClientRect().top)p.close()}}>
    <header onTouchStart={e=>start.current=e.touches[0].clientY} onTouchEnd={e=>{if(e.changedTouches[0].clientY-start.current>38)p.close()}}>
      {p.sheet!=='Tools'&&<button onClick={()=>p.change('Tools')}>Back</button>}<h2>{p.sheet}</h2><button onClick={p.close}>Done</button>
    </header>
    {p.sheet==='Tools'?<div className="phone-editor">
      <button onClick={()=>p.change('Profiles')}><Icon name="workspaces"/> Multi-Profiles <small>{phoneProfile.name}</small></button>
      <button onClick={()=>p.change('Wallpapers')}><Icon name="settings"/> Custom Wallpapers</button>
      <button onClick={()=>{p.close();p.split()}}><Icon name="split"/> {p.splitActive?'Exit Split View':'Top/Bottom Split View'}</button>
      <button onClick={()=>p.change('AI Tutor')}><Icon name="spark"/> AI Tutor</button>
    </div>:p.sheet==='Profiles'?<form className="phone-editor" onSubmit={e=>{e.preventDefault();select()}}>
      {phoneProfiles().map(r=><button type="button" key={r.id} aria-pressed={r.id===phoneProfile.id} onClick={()=>{if(r.id!==phoneProfile.id)select(r.id)}}>
        {r.name}{r.id===phoneProfile.id&&<Icon name="check"/>}</button>)}
      <label>New profile<input maxLength={30} placeholder="Name" value={name} onChange={e=>setName(e.target.value)}/></label>
      <button className="phone-primary" disabled={!name.trim()}>Create and switch</button>
      {error&&<p role="alert">{error}</p>}
      <p>Profiles separate OOton tabs, history and preferences. Websites opened in your device browser use that browser’s cookies.</p>
    </form>:p.sheet==='Wallpapers'?<WallpaperSettings theme={p.theme} onTheme={p.setTheme} doodles={p.doodles} onDoodles={p.setDoodles}/>:<Tutor web={p.web} active={p.active}/>}
  </dialog>
}
