import {recordVisit} from './browsingHistory'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useVisits } from './browsingHistory'
import { chooseTopic, cutNews, topics, useNewsChoices, type Cut } from './newsPreferences'
import { bundledPhoto, loadPhoto, useNewsEdition } from './newsEdition'
import { rankNews, timeLabel } from './rankNews'
import type { Site } from './startSites'
import Icon, {More} from './Icons'

const covers:Record<NewsTopic,{file:string;credit:string}>={
  'Tech & AI':{file:'./discover/cover-tech.jpg',credit:'Jakub Pabis'},
  Sports:{file:'./discover/cover-sports.jpg',credit:'Kerem Taşer'},
  Gaming:{file:'./discover/cover-gaming.jpg',credit:'Cemrecan Yurtman'},
  World:{file:'./discover/cover-world.jpg',credit:'Marina Leonova'},
}
export function SourceIcon({id}:{id:string}){
  const paths:Record<string,string>={bbc:'./discover/bbc.png',guardian:'./discover/guardian.png',ars:'./discover/ars.png',pcgamer:'./discover/pcgamer.png'}
  return <img className="publisher-icon" alt="" aria-hidden="true" src={paths[id]} width="15" height="15"/>
}
function Card({story,now,firstRow,onOpen,onOpenTab,onCut}:{story:NewsStory;now:number;firstRow:boolean;onOpen(url:string):void;onOpenTab(url:string):void;onCut(cut:Cut,label:string):void}){
  const picture=useRef<HTMLSpanElement>(null), button=useRef<HTMLButtonElement>(null), menu=useRef<HTMLDivElement>(null)
  const menuId=useId(),[photo,setPhoto]=useState(()=>bundledPhoto(story)),[failed,setFailed]=useState(false)
  const cover=covers[story.topic]
  useEffect(()=>{
    const el=picture.current
    if(!el||photo||!story.image)return
    let live=true,visible=false,retry:ReturnType<typeof setTimeout>|undefined
    const request=(retryOnce:boolean)=>{
      if(!visible||!navigator.onLine)return
      void loadPhoto(story).then(url=>{
        if(!live)return
        if(url)setPhoto(url)
        else if(retryOnce){clearTimeout(retry);retry=setTimeout(()=>request(false),30000)}
      })
    }
    const reconnect=()=>request(true)
    const observer=new IntersectionObserver(entries=>{
      visible=entries.some(e=>e.isIntersecting)
      if(visible)request(true)
    },{rootMargin:'220px'})
    observer.observe(el);window.addEventListener('online',reconnect)
    return ()=>{live=false;clearTimeout(retry);observer.disconnect();window.removeEventListener('online',reconnect)}
  },[story,photo])
  function positionMenu(){
    if(!menu.current||!button.current)return
    const b=button.current.getBoundingClientRect()
    menu.current.style.left=Math.max(8,Math.min(window.innerWidth-202,b.right-190))+'px'
    menu.current.style.top=Math.min(window.innerHeight-135,b.bottom+5)+'px'
  }
  function cut(action:Cut,label:string){
    menu.current?.hidePopover()
    onCut(action,label)
  }
  return <article className="news-card">
    <a className="story-link" href={story.url} target="_blank" rel="noopener noreferrer" onClick={e=>{
      if(!window.nativeBrowser){recordVisit(story.url,story.title);return}
      e.preventDefault()
      if(e.metaKey||e.ctrlKey||e.shiftKey)onOpenTab(story.url);else onOpen(story.url)
    }} onAuxClick={e=>{if(window.nativeBrowser&&e.button===1){e.preventDefault();onOpenTab(story.url)}}}>
      <span className="story-picture" ref={picture}>{photo&&!failed?<img src={photo} alt="" loading={firstRow?'eager':'lazy'} decoding="async" onError={()=>setFailed(true)}/>:<>
        <img src={cover.file} alt="" loading={firstRow?'eager':'lazy'} decoding="async"/><span className="section-photo" title={cover.credit+' · Pexels'}>{story.topic} · Section photo</span>
      </>}</span>
      <div className="story-copy"><div className="story-byline"><SourceIcon id={story.source}/><span>{story.publisher}</span><i aria-hidden="true"/><time dateTime={new Date(story.published).toISOString()} title={new Date(story.published).toLocaleString()}>{timeLabel(story.published,now)}</time></div>
        <h3>{story.title}</h3></div>
    </a>
    <button ref={button} type="button" className="story-more" popoverTarget={menuId} aria-label={'Story options for '+story.title} onClick={positionMenu}><More/></button>
    <div id={menuId} ref={menu} popover="auto" className="story-menu" aria-label="Story options" onToggle={e=>{
      if(e.newState==='open')e.currentTarget.querySelector('button')?.focus({preventScroll:true})
    }} onKeyDown={e=>{
      const items=Array.from(e.currentTarget.querySelectorAll('button')), index=items.indexOf(document.activeElement as HTMLButtonElement)
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();items[(index+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus()}
    }}>
      <button onClick={()=>cut({kind:'hidden',value:story.id},'Story hidden')}><Icon name="eyeOff" size={15}/>Hide story</button>
      <button onClick={()=>cut({kind:'muted',value:story.source},story.publisher+' muted')}><Icon name="mute" size={15}/>Mute source</button>
      <button onClick={()=>cut({kind:'excluded',value:story.topic},story.topic+' cut out')}><Icon name="stop" size={14}/>Cut out topic</button>
    </div>
  </article>
}
export default function Discover({enabled,pins,favorites,onOpen,onOpenTab,onHide,onSettings}:{enabled:boolean;pins:Site[];favorites:Site[];onOpen(url:string):void;onOpenTab(url:string):void;onHide():void;onSettings():void}){
  const edition=useNewsEdition(enabled),choices=useNewsChoices(),visits=useVisits()
  const [now,setNow]=useState(Date.now),[limit,setLimit]=useState(9)
  const [undo,setUndo]=useState<{cut:Cut;label:string}>()
  const topicsRef=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(!enabled)return;setNow(Date.now());const timer=setInterval(()=>setNow(Date.now()),60000);return ()=>clearInterval(timer)},[enabled])
  useEffect(()=>{if(!undo)return;const timer=setTimeout(()=>setUndo(undefined),7000);return ()=>clearTimeout(timer)},[undo])
  const ranked=useMemo(()=>rankNews(edition.stories,pins,favorites,visits,choices,now),[edition,pins,favorites,visits,choices,now])
  function apply(cut:Cut,label:string){cutNews(cut);setUndo({cut,label});requestAnimationFrame(()=>topicsRef.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true}))}
  return <section className="discover" aria-label="Discover news">
    <div className="discover-head"><div><h2>Discover</h2><span className="edition-date">{!edition.online?'Saved edition · ':''}{new Date(edition.online?now:edition.checkedAt).toLocaleDateString(undefined,{month:'short',day:'numeric'})}</span></div>
    <div className="topic-strip" role="group" aria-label="News topics" ref={topicsRef}>{(['For You',...topics] as const).filter(t=>!choices.excluded.includes(t)).map(t=>
      <button key={t} aria-pressed={choices.filter===t} onClick={()=>{chooseTopic(t);setLimit(9)}}>{t}</button>)}</div>
      <button className="cut-all" type="button" onClick={onHide}>Collapse<Icon name="down" size={13}/></button>
    </div>
    <div className="news-grid">{ranked.slice(0,limit).map((s,i)=><Card key={s.id} story={s} now={now} firstRow={i<3} onOpen={onOpen} onOpenTab={onOpenTab} onCut={apply}/>)}</div>
    {!ranked.length && <div className="news-empty"><p>No stories match these preferences.</p><button onClick={onSettings}>News settings</button></div>}
    {ranked.length>limit && <button className="more-stories" onClick={()=>setLimit(n=>n+9)}>More stories<Icon name="down" size={12}/></button>}
    {undo && <div className="news-undo" role="status">{undo.label}<button onClick={()=>{cutNews(undo.cut,true);setUndo(undefined)}}>Undo</button></div>}
  </section>
}
