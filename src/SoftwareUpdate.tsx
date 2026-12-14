import {useEffect,useState} from 'react'
import Icon from './Icons'

export function UpdateView({state,run}:{state:UpdateStatus;run:(action:'install'|'automatic'|'check',value?:boolean)=>void}){
  const busy=['checking','installing','restarting'].includes(state.phase)
  const available=state.phase==='available'
  return <section className="software-update" aria-label="Software Update">
    <h2>Software Update</h2>
    <div className="update-card">
      <img src="./art/deepsearch-192.png" draggable={false} width="56" height="56" alt=""/>
      <div className="update-version">
        <strong>OOton {state.current}</strong>
        <span>Apple silicon · Local builds</span>
      </div>
      <button type="button" className="ip-button" disabled={busy} onClick={()=>run('check')}>
        <Icon name="reload" size={14}/>{state.phase==='checking'?'Checking…':'Check for Updates'}
      </button>
      <div className="update-result">
        <div role="status" aria-live="polite">
          <div className="update-message" data-phase={state.phase}>
            {state.phase==='current'&&<Icon name="check" size={16}/>}
            {available&&<Icon name="download" size={16}/>}
            {state.message}
          </div>
          {state.checked>0&&<small>Last checked {new Date(state.checked).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}</small>}
        </div>
        {available&&<button type="button" className="ip-button install-update" onClick={()=>run('install')}>Restart and Update…</button>}
      </div>
    </div>
    <div className="opt-switch-row">
      <div><strong>Check automatically</strong>
        <p>Check this Mac’s OOton project at launch and every 15 minutes. You choose when to restart.</p>
      </div>
      <button type="button" className="opt-switch" role="switch" aria-label="Check automatically" aria-checked={state.automatic}
        disabled={busy} onClick={()=>run('automatic',!state.automatic)}><i/></button>
    </div>
    <p className="update-detail">OOton verifies each new build before installing it. Keep the project folder on this Mac so OOton can find updates without downloading another disk image.</p>
  </section>
}

export default function SoftwareUpdate(){
  const api=window.nativeBrowser?.updates
  const [state,setState]=useState<UpdateStatus>()
  const [error,setError]=useState(false)
  useEffect(()=>{
    if(!api)return
    let active=true,received=false
    const off=api.subscribe(next=>{received=true;setError(false);setState(next)})
    api.run('state').then(next=>{if(active&&!received)setState(next)},()=>{if(active)setError(true)})
    return ()=>{active=false;off()}
  },[api])
  if(!api)return null
  async function run(action:'install'|'check'|'automatic'|'state',value?:boolean){
    setError(false)
    try{const next=await api?.run(action,value);if(next)setState(next)}
    catch{setError(true)}
  }
  return <>
    {error&&<div role="alert">Couldn’t reach Software Update. <button className="ip-button" onClick={()=>void run('state')}>Retry</button></div>}
    {state?<UpdateView state={state} run={run}/>:!error&&<div role="status">Loading Software Update…</div>}
  </>
}
