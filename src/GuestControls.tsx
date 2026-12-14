import {useEffect,useRef,useState,type RefObject} from 'react'
import Icon from './Icons'
import {passwordError} from './BrowserTools'

interface Guest extends HTMLElement {
  getWebContentsId():number
  getURL():string
  canGoBack():boolean
  canGoForward():boolean
  goBack():void
  goForward():void
  send(channel:string,...args:unknown[]):Promise<void>
}
type Anchor={token:number;origin:string;x:number;top:number;bottom:number}
type Menu=Anchor&{rows:SavedLogin[];method:string}
type Message=Event&{channel:string;args:unknown[]}

type ImageAnchor={token:string;left:number;top:number;right:number;bottom:number}
function ImageCopyButton({host}:{host:RefObject<HTMLDivElement|null>}){
  const [anchor,setAnchor]=useState<ImageAnchor>(),[status,setStatus]=useState('')
  const button=useRef<HTMLButtonElement>(null)
  const pending=useRef<string|undefined>(undefined)
  const leaveTimer=useRef<number|undefined>(undefined)
  function close(){
    window.clearTimeout(leaveTimer.current)
    pending.current=undefined
    setAnchor(undefined)
    setStatus('')
  }
  function leave(){
    window.clearTimeout(leaveTimer.current)
    leaveTimer.current=window.setTimeout(()=>{
      if(!button.current?.matches(':hover,:focus-visible'))close()
    },180)
  }
  useEffect(()=>{
    const view=host.current?.querySelector<Guest>('webview')
    if(!view)return
    const receive=(event:Event)=>{
      const {channel,args}=event as Message
      if(channel==='image-hover'){
        close()
        const data=args[0] as ImageAnchor|null
        if(data&&typeof data.token==='string'&&data.left<data.right&&data.top<data.bottom&&
          [data.left,data.top,data.right,data.bottom].every(n=>Number.isFinite(n)&&n>=0&&n<=1))setAnchor(data)
      }else if(channel==='image-exit'){
        if(args[0]===button.current?.dataset.token)leave()
      }else if(channel==='image-copy-result'){
        const result=args[0] as {token:string;ok:boolean}
        if(pending.current&&pending.current===result?.token){
          pending.current=undefined
          setStatus(result.ok?'Copied':'Try again')
        }
      }
    }
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')close()}
    view.addEventListener('ipc-message',receive)
    view.addEventListener('did-start-navigation',close)
    view.addEventListener('destroyed',close)
    window.addEventListener('blur',close)
    window.addEventListener('keydown',escape)
    return ()=>{
      window.clearTimeout(leaveTimer.current)
      view.removeEventListener('ipc-message',receive)
      view.removeEventListener('did-start-navigation',close)
      view.removeEventListener('destroyed',close)
      window.removeEventListener('blur',close)
      window.removeEventListener('keydown',escape)
    }
  },[host])
  useEffect(()=>{
    if(!status)return
    const timer=window.setTimeout(()=>setStatus(''),1500)
    return ()=>window.clearTimeout(timer)
  },[status])
  const slot=host.current
  if(!anchor||!slot)return null
  const width=slot.clientWidth*(anchor.right-anchor.left),height=slot.clientHeight*(anchor.bottom-anchor.top)
  if(width<40||height<40)return null
  const label=status||'Copy Image'
  // Respect the floating toolbar and tab strip without leaving the visible image.
  const top=slot.clientHeight*anchor.top+6
  const right=slot.clientWidth*(1-anchor.right)+6
  const maxTop=slot.clientHeight*anchor.bottom-34
  const maxRight=slot.clientWidth*(1-anchor.left)-(width<130?34:120)
  return <button type="button" ref={button} className="np-copy-image" data-token={anchor.token}
    style={{top:`max(${top}px, min(var(--island-top-clearance,0px), ${maxTop}px))`,
      right:`max(${right}px, min(var(--pane-right-clearance,0px), ${maxRight}px))`}}
    title={label} aria-label={label} aria-live="polite"
    onPointerEnter={()=>window.clearTimeout(leaveTimer.current)} onPointerLeave={leave} onBlur={leave}
    onMouseDown={e=>e.preventDefault()} onClick={async e=>{
      if(!e.nativeEvent.isTrusted||pending.current)return
      const view=slot.querySelector<Guest>('webview')
      if(!view)return close()
      pending.current=anchor.token
      setStatus('')
      try{await view.send('copy-hovered-image',anchor.token)}
      catch{if(pending.current===anchor.token)close()}
    }}>
    <Icon name={status==='Copied'?'check':'copy'} size={14}/>
    {width>=130&&<span>{label}</span>}
  </button>
}

export default function GuestControls({host,favicon,onSwipe}:{host:RefObject<HTMLDivElement|null>;favicon?:string;onSwipe?(dir:'back'|'forward'):boolean}){
  const [menu,setMenu]=useState<Menu>(),[offer,setOffer]=useState<InlineOffer>(),[active,setActive]=useState(-1)
  const [message,setMessage]=useState(''),[direction,setDirection]=useState('')
  const guest=useRef<Guest|null>(null),current=useRef<Menu|undefined>(undefined),index=useRef(-1),busy=useRef(false)
  const swipe=useRef(onSwipe);swipe.current=onSwipe
  function select(i:number){index.current=i;setActive(i)}
  function closeMenu(){
    const old=current.current
    if(old)try{guest.current?.send('login-menu-state',old.token,false)}catch{}
    current.current=undefined;setMenu(undefined);select(-1)
  }
  async function fill(i:number){
    const model=current.current, view=guest.current, row=model?.rows[i]
    if(!model||!row||!view||busy.current)return
    closeMenu();busy.current=true
    try{
      const result=await window.nativeBrowser!.passwords.fill(row.id,view.getWebContentsId(),model.token)
      if(view===guest.current)setMessage(result==='filled'||result==='username-filled'?'Login filled.':'The sign-in form changed.')
    }catch(e){if(view===guest.current)setMessage(passwordError(e))}
    finally{busy.current=false}
  }
  useEffect(()=>{
    if(!message)return
    const timer=setTimeout(()=>setMessage(''),3000);return ()=>clearTimeout(timer)
  },[message])
  useEffect(()=>{
    const view=host.current?.querySelector<Guest>('webview'),api=window.nativeBrowser?.passwords
    if(!view||!api)return
    guest.current=view
    let revision=0,alive=true,timer:ReturnType<typeof setTimeout>,pending:InlineOffer|undefined
    function reset(){revision++;closeMenu()}
    function resetNavigation(){
      reset()
      try{if(pending && new URL(view!.getURL()).origin!==pending.origin){pending=undefined;setOffer(undefined)}}catch{setOffer(undefined)}
    }
    const receive=async(event:Event)=>{
      const {channel,args}=event as Message, data=args[0]
      if(channel==='login-anchor'){
        reset()
        const anchor=data as Anchor|null
        if(!anchor||!Number.isInteger(anchor.token)||![anchor.x,anchor.top,anchor.bottom].every(Number.isFinite))return
        const request=revision
        try{
          const found=await api.matches(view.getWebContentsId(),anchor.origin)
          if(!alive||request!==revision||!found?.rows.length)return
          const next={...anchor,...found}
          current.current=next;setMenu(next);view.send('login-menu-state',anchor.token,true)
        }catch{/* Site or key store is unavailable. */}
      }else if(channel==='login-key'){
        const key=data as {token:number;key:string}, m=current.current
        if(!m||key?.token!==m.token)return
        if(key.key==='Escape')reset()
        else if(key.key==='Enter'&&index.current>=0)void fill(index.current)
        else if(key.key==='ArrowDown'||key.key==='ArrowUp')select(index.current<0?(key.key==='ArrowUp'?m.rows.length-1:0):(index.current+m.rows.length+(key.key==='ArrowDown'?1:-1))%m.rows.length)
      }else if(channel==='history-swipe'&&(data==='back'||data==='forward')){
        if(swipe.current?.(data)){
          setDirection(data);clearTimeout(timer);timer=setTimeout(()=>setDirection(''),420)
        }
      }
    }
    const unsubscribe=api.onOffer(value=>{
      try{if(value.guestId!==view.getWebContentsId())return}catch{return}
      if(value.expired){if(pending?.token===value.token){pending=undefined;setOffer(undefined)}return}
      closeMenu();pending=value;setOffer(value)
    })
    view.addEventListener('ipc-message',receive)
    view.addEventListener('did-start-navigation',reset)
    view.addEventListener('did-navigate',resetNavigation)
    const resized=new ResizeObserver(reset);resized.observe(view)
    return ()=>{alive=false;reset();guest.current=null;unsubscribe();clearTimeout(timer);resized.disconnect();view.removeEventListener('ipc-message',receive);view.removeEventListener('did-start-navigation',reset);view.removeEventListener('did-navigate',resetNavigation)}
  },[host])
  async function decide(action:'save'|'never'|'dismiss'){
    if(!offer||busy.current)return
    busy.current=true
    try{const ok=await window.nativeBrowser!.passwords.decide(offer.guestId,offer.token,action)
      if(ok||action==='dismiss')setOffer(prev=>prev?.token===offer.token?undefined:prev)
      else setMessage('This password suggestion expired.')
    }catch(e){setMessage(passwordError(e))}
    finally{busy.current=false}
  }
  useEffect(()=>{if(active>=0)host.current?.parentElement?.querySelector('.inline-logins [aria-selected=true]')?.scrollIntoView({block:'nearest'})},[active,host])
  const h=host.current?.clientHeight??0,w=host.current?.clientWidth??0
  const above=menu && h*(1-menu.bottom)<75 && menu.top>.5
  return <>
    {!menu&&!offer&&<ImageCopyButton host={host}/>}
    {menu&&<div className="inline-logins" role="listbox" aria-label="Saved logins for this site"
      style={{left:Math.max(4,Math.min(w*menu.x,w-264)),...(above?{bottom:h*(1-menu.top)+4,maxHeight:Math.min(200,h*menu.top-8)}:{top:Math.max(0,h*menu.bottom)+4,maxHeight:Math.max(40,Math.min(200,h*(1-menu.bottom)-8))})}}>
      {menu.rows.map((row,i)=><button key={row.id} role="option" aria-selected={i===active} onMouseDown={e=>e.preventDefault()} onClick={()=>void fill(i)}>
        {favicon&&/^https?:\/\//i.test(favicon)?<img alt="" src={favicon} referrerPolicy="no-referrer"/>:<Icon name="key" size={16}/>}
        <span>{row.username||'Saved password'}</span><small>{menu.method}</small></button>)}
    </div>}
    {offer&&<div className="login-offer" role="region" aria-label="Save sign-in"><strong>{offer.mode==='update'?'Update password?':'Save password?'}</strong><span>{offer.username} · {offer.origin}</span>
      <div><button onClick={()=>void decide('save')}>{offer.mode==='update'?'Update':'Save'}</button><button onClick={()=>void decide('never')}>Never</button><button aria-label="Dismiss password suggestion" onClick={()=>void decide('dismiss')}>×</button></div></div>}
    {direction&&<div className={'swipe-indicator '+direction} aria-hidden="true"><Icon name={direction==='back'?'back':'forward'} size={20}/></div>}
    {message&&<div className="guest-feedback" role="status">{message}</div>}
  </>
}
