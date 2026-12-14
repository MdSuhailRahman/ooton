import {Component,lazy,Suspense,useEffect,useRef,useState,type ReactNode} from 'react'
import {ProfileIcon} from './Profiles'
import Icon,{type Glyph} from './Icons'
import type {Prefs} from './Overlays'
import {openImporter} from './ChromeImport'
import {focusPresets,type FocusPreset} from './welcomePresets'
import TutorialClover from './TutorialClover'
import './welcome.css'

const Glass=lazy(()=>import('./WelcomeGlass'))
const steps=[
  ['Profile','Make OOton yours.','Choose how your browser looks on this device.'],
  ['Focus','What brings you here?','Choose a starter set for your Speed Dial, favorites and workspace tabs.'],
  ['Browsing','Two pages, one view.','Try the tab beads on the right, then open Split View to see both pages side by side.'],
  ['Visual Tutor','See how it works.','On a webpage, press ⌘ ⇧ E to have Qwen mark up a concept as it explains.']
] as const
const themes:[Prefs['theme'],string,Glyph][]=[['system','Auto','settings'],['daylight','Light','sun'],['obsidian','Dark','moon']]
const icons:Record<FocusPreset,Glyph>={'Study & ICT':'study','Coding & 3D':'work','Everyday Web':'globe'}
const fallback=<img className="setup-brand-image" src="./art/ooton-glass.png" alt=""/>
class GlassBoundary extends Component<{children:ReactNode},{failed:boolean}>{
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?fallback:this.props.children}
}
function SpatialDemo({spotlight}:{spotlight():void}){
  const [active,select]=useState(0),[split,setSplit]=useState(false)
  const pages=[['Garden','garden.jpg'],['Waterfront','waterfront.jpg']]
  return <><div className={'setup-demo'+(split?' is-split':'')} aria-label="Tab and Split View preview">
    {pages.map(([title,file],i)=>(split||active===i)&&<div key={title} className="demo-photo" style={{backgroundImage:'url(./wallpapers/'+file+')'}}><span>{title}</span></div>)}
    <div className="demo-spine" role="group" aria-label="Preview tabs">{pages.map(([title],i)=><button key={title} aria-pressed={active===i} aria-label={'Show '+title} onClick={()=>{select(i);setSplit(false)}}/>)}</div>
    </div><div className="setup-pills"><button aria-pressed={split} onClick={()=>setSplit(!split)}><Icon name="split" size={15}/>Split View</button><button onClick={spotlight}><Icon name="search" size={15}/>Spotlight <kbd>⌘ K</kbd></button></div></>
}
function TutorDemo(){
  return <div className="setup-note"><span><Icon name="notes" size={15}/>Geometry</span>
    <svg viewBox="0 0 280 74" role="img" aria-label="Qwen circles the radius of a circle"><g fill="none" stroke="currentColor" strokeWidth="1.4"><circle cx="54" cy="37" r="29"/><path d="M54 37h29"/><circle cx="54" cy="37" r="1.5"/></g><text x="108" y="44">radius</text><path className="setup-ink" pathLength="1" d="M186 25C169 10 106 14 99 32C91 54 137 63 171 51C194 44 199 23 174 19"/></svg>
  </div>
}
type Props={profile?:OotonProfile;visible:boolean;theme:Prefs['theme'];changeTheme(t:Prefs['theme']):void;spotlight():void;finish(preset?:FocusPreset):void}
export default function Welcome({profile,visible,theme,changeTheme,spotlight,finish}:Props){
  const [step,advance]=useState(0),[preset,pick]=useState<FocusPreset>(),[leaving,leave]=useState(false),[error,setError]=useState('')
  const [foreground,setForeground]=useState(!document.hidden),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),alive=useRef(true)
  const heading=useRef<HTMLHeadingElement>(null),previous=useRef(step)
  useEffect(()=>{alive.current=true;const changed=()=>setForeground(!document.hidden);document.addEventListener('visibilitychange',changed);return()=>{alive.current=false;clearTimeout(timer.current);document.removeEventListener('visibilitychange',changed)}},[])
  useEffect(()=>{if(previous.current!==step)heading.current?.focus({preventScroll:true});previous.current=step},[step])
  async function done(skip:boolean){
    if(leaving)return
    leave(true)
    try{await window.nativeBrowser?.profiles?.run('complete');if(alive.current)timer.current=setTimeout(()=>finish(skip?undefined:preset),matchMedia('(prefers-reduced-motion: reduce)').matches?0:200)}
    catch{if(alive.current){leave(false);setError('Could not save setup. Please try again.')}}
  }
  return <section className={'welcome-page'+(leaving?' leaving':'')} aria-label="Welcome to OOton">
    <div className="setup-layout"><div className="setup-studio">
      <TutorialClover>{visible&&foreground&&<GlassBoundary><Suspense fallback={fallback}><Glass step={step}/></Suspense></GlassBoundary>}</TutorialClover>
    </div>
    <div className="setup-card" inert={leaving}>
      <header><nav aria-label="Setup progress">{steps.map(([name],i)=><button key={name} aria-label={'Step '+(i+1)+': '+name} aria-current={i===step?'step':undefined} data-filled={i<=step} onClick={()=>advance(i)}/>)}</nav><button className="setup-skip" onClick={()=>void done(true)}>Skip</button></header>
      <div className="setup-content" key={step}>
        <p className="setup-step">{String(step+1).padStart(2,'0')} / 04 <span>{steps[step][0]}</span></p>
        <h1 tabIndex={-1} ref={heading}>{steps[step][1]}</h1><p className="setup-copy">{steps[step][2]}</p>
        {step===0&&<><div className="setup-person"><ProfileIcon profile={profile??{name:'Default',accent:'slate',icon:'initial'}}/><strong>{profile?.name??'Default'}</strong></div>
          <div className="setup-pills" role="group" aria-label="Appearance">{themes.map(([value,label,icon])=><button key={value} aria-pressed={theme===value} onClick={()=>changeTheme(value)}><Icon name={icon} size={15}/>{label}</button>)}</div></>}
        {step===1&&<><div className="setup-pills" role="group" aria-label="Focus preset">{(Object.keys(focusPresets) as FocusPreset[]).map(name=><button key={name} aria-pressed={preset===name} onClick={()=>pick(preset===name?undefined:name)}><Icon name={icons[name]} size={15}/>{name}</button>)}</div>
          <p className="setup-sites" aria-live="polite">{preset?focusPresets[preset].map(s=>s.title).join(' · '):'Continue without a preset to keep your current sites.'}</p></>}
        {step===2&&<SpatialDemo spotlight={spotlight}/>}
        {step===3&&<><TutorDemo/>{window.nativeBrowser?.chromeImport&&<button className="setup-import" onClick={openImporter}><Icon name="download" size={16}/>Import from Chrome</button>}</>}
      </div>
      <footer>{step>0&&<button aria-label="Back" className="setup-back" onClick={()=>advance(step-1)}><Icon name="back" size={16}/></button>}<button className="setup-next" onClick={()=>step<3?advance(step+1):void done(false)}>{step===3?'Start Browsing':'Continue'}<Icon name="forward" size={14}/></button></footer>
      {error&&<p role="alert">{error}</p>}
    </div></div></section>
}
