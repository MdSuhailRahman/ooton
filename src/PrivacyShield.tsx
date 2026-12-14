import { useEffect, useState } from 'react'
import { ToolbarPopover } from './ToolbarPopovers'
import {activitySummary,privacyOptions, type PackKey} from './privacyOptions'
import './privacy-shield.css'

const permissionLabels:Record<SitePermission,string> = {
  ask:'Ask', 'allowed-once':'Allowed this visit', blocked:'Blocked', 'system-blocked':'Blocked by macOS'
}

interface Props {
  prefs:Record<PackKey,boolean>
  toggle(key:PackKey):void
  url:string
  guestId?:number
  shield:boolean
  onShield():void
  onClose():void
}

export default function PrivacyShield({url,guestId,shield,onShield,onClose,prefs,toggle}:Props) {
  const [snapshot,setSnapshot] = useState<SiteShieldSnapshot|null>(null)
  const [notice,setNotice] = useState('')
  const [busy,setBusy] = useState(false)
  const [generation,setGeneration] = useState(0)
  const api = window.nativeBrowser?.siteShield
  useEffect(()=>{
    if (!api || guestId===undefined) return
    let live=true, timer:ReturnType<typeof setTimeout>
    const read=async()=>{
      const result=await api.read(guestId,url).catch(()=>null)
      if(live){setSnapshot(result);timer=setTimeout(read,1200)}
    }
    void read()
    return ()=>{live=false;clearTimeout(timer)}
  },[api,guestId,url,generation])

  const change=async(type:'audio'|'video',block:boolean)=>{
    if(!api || guestId===undefined)return
    setBusy(true)
    try{
      if(!await api.block(guestId,url,type,block)) throw Error()
      setGeneration(v=>v+1)
      const previous=type==='video'?snapshot?.camera:snapshot?.microphone
      setNotice(block && previous==='allowed-once'?'Reload this page to end any active capture.':'')
    }catch{setNotice('The permission could not be changed for this page.')}
    finally{setBusy(false)}
  }
  const web=/^https?:\/\//i.test(url)
  const connection=snapshot
    ? (snapshot.origin.startsWith('https:')?'HTTPS connection':'Unencrypted HTTP connection')
    : web?'Connection details unavailable':url.startsWith('file:')?'Local file':/^(data:|blob:|about:blank)/i.test(url)?'Local preview':'Built-in OOton page'
  return <ToolbarPopover anchor={document.querySelector('.address-shield')} align="start" title="Privacy Shield" onClose={onClose}>
    <div className="site-shield">
      {snapshot && <strong className="shield-origin">{new URL(snapshot.origin).host}</strong>}
      <p>{connection}</p>
      {snapshot&&<p className="shield-summary">{activitySummary(snapshot.blocked,snapshot.rejected??0,shield)}</p>}
      <button type="button" className="pop-link" role="switch" aria-label="Browser shield" aria-checked={shield} onClick={onShield}>
        Browser shield <span>{shield?'On':'Off'}</span>
      </button>
      {privacyOptions.map(({key,label,detail})=><button type="button" key={key} title={detail} className="pop-link" role="switch" aria-checked={prefs[key]} onClick={()=>toggle(key)}>{label}<span>{prefs[key]?'On':'Off'}</span></button>)}
      {snapshot && <>
        <h3>Site permissions</h3>
        {(['camera','microphone'] as const).map(key=>{
          const type=key==='camera'?'video':'audio', name=key==='camera'?'Camera':'Microphone', state=snapshot[key]
          return <label key={key} className="shield-row">{name}
            {snapshot.editable && state!=='system-blocked'?<select aria-label={name+' permission'} value={state} disabled={busy}
              onChange={e=>void change(type,e.currentTarget.value==='blocked')}>
              {state==='allowed-once'&&<option value="allowed-once" disabled>Allowed this visit</option>}
              {state!=='allowed-once'&&<option value="ask">Ask</option>}<option value="blocked">Blocked</option>
            </select>:<span>{permissionLabels[state]}</span>}
          </label>
        })}
        <div className="shield-row"><span>Location</span><span>{permissionLabels[snapshot.location]}</span></div>
      </>}
      {notice&&<p role="status">{notice}</p>}
    </div>
  </ToolbarPopover>
}
