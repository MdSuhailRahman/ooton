import {useEffect,useState} from 'react'
import ToolDialog from './ToolDialog'
import {mergeChromeSites} from './startSites'
import {mergeChromeHistory} from './browsingHistory'
import type {Workspace} from './session'

const key='deepsearch.chrome.mirror', changed='deepsearch-mirror-change'
const api=()=>window.nativeBrowser?.chromeImport
export function openImporter(){window.dispatchEvent(new Event('deepsearch-import'))}
export async function passwordsCSV(){
  const message=await api()!.run('csv')
  window.dispatchEvent(new Event('deepsearch-imported-passwords'))
  return message
}
export function useMirror(workspace:Workspace){
  useEffect(()=>{
    const bridge=api()
    if(!bridge)return
    let alive=true,revision=0
    async function refresh(profile:string){
      const seq=++revision
      if(profile!==localStorage.getItem(key))return
      try{
        const {sites}=await bridge!.run('read',profile,{bookmarks:true,history:false,mirror:true})
        if(alive && seq===revision && profile===localStorage.getItem(key))mergeChromeSites(sites,profile,workspace,false)
      }catch{/* Keep cached bookmarks during a failed read. */}
    }
    function setup(){
      const profile=localStorage.getItem(key)
      if(profile)void bridge!.run('watch',profile).then(()=>refresh(profile)).catch(()=>{})
      else void bridge!.run('unwatch')
    }
    const off=bridge.subscribe(profile=>void refresh(profile))
    setup();window.addEventListener(changed,setup)
    return ()=>{alive=false;off();window.removeEventListener(changed,setup);void bridge.run('unwatch')}
  },[workspace])
}
export default function ChromeImport({workspace,close}:{workspace:Workspace;close():void}){
  const [profiles,list]=useState<string[]>([]),[profile,select]=useState('')
  const [bookmarks,mark]=useState(true),[history,visit]=useState(true),[fill,pin]=useState(false)
  const [mirror,setMirror]=useState(()=>localStorage.getItem(key)||'')
  const [busy,setBusy]=useState(false),[message,say]=useState('Finding Chrome profiles…')
  useEffect(()=>{
    let live=true
    api()!.run('profiles').then(rows=>{
      if(!live)return
      const active=localStorage.getItem(key)
      const choices=active && !rows.includes(active)?[active,...rows]:rows
      list(choices);select(active || choices[0] || '')
      say(choices.length?'':'Choose the Chrome profile folder you want to import.')
    }).catch(()=>{
      if(!live)return
      const active=localStorage.getItem(key)
      if(active){list([active]);select(active)}
      say('Automatic profile detection failed. Choose your Chrome profile folder.')
    })
    return ()=>{live=false}
  },[])
  async function choose(){
    const selected=await api()!.run('chooseProfile')
    if(!selected)return 'Selection cancelled.'
    list(rows=>rows.includes(selected)?rows:[...rows,selected])
    select(selected)
    return 'Selected '+selected+'.'
  }
  async function run(task:()=>Promise<string>){setBusy(true);say('');try{say(await task())}catch(e){say(e instanceof Error?e.message:'Import failed.')}finally{setBusy(false)}}
  async function sync(enabled:boolean){
    await api()!.run(enabled?'watch':'unwatch',profile)
    const next=enabled?profile:''
    localStorage.setItem(key,next);setMirror(next);window.dispatchEvent(new Event(changed))
    return enabled?'Bookmark sync enabled.':'Bookmark sync disabled.'
  }
  return <ToolDialog kind="chrome-import" label="Import from Google Chrome" close={()=>{if(!busy)close()}}>
    <h2>Import from Google Chrome</h2>
    <button className="ip-button" disabled={busy} onClick={()=>void run(choose)}>Choose Chrome Profile…</button>
    <fieldset disabled={busy||!profile}><label>Chrome profile <select value={profile} onChange={e=>select(e.target.value)}>{profiles.map(p=><option key={p}>{p}</option>)}</select></label>
    <label><input type="checkbox" checked={bookmarks} onChange={e=>mark(e.target.checked)}/>Bookmarks to Favorites</label>
    <label><input type="checkbox" disabled={!bookmarks} checked={fill} onChange={e=>pin(e.target.checked)}/>Fill empty Speed Dial slots in {workspace}</label>
    <label><input type="checkbox" checked={history} onChange={e=>visit(e.target.checked)}/>History · latest 350 sites</label>
    <label><input type="checkbox" checked={!!profile && mirror===profile} onChange={e=>{const value=e.target.checked;void run(()=>sync(value))}}/>Auto-sync Chrome bookmarks</label>
    <button className="ip-button" disabled={!bookmarks&&!history} onClick={()=>void run(async()=>{
      const data=await api()!.run('read',profile,{bookmarks,history})
      if(bookmarks)mergeChromeSites(data.sites,profile,workspace,fill)
      if(history)mergeChromeHistory(data.visits)
      return 'Merged '+data.sites.length+' bookmark URLs and '+data.visits.length+' history URLs.'
    })}>Import selected data</button></fieldset>
    {mirror && !profiles.includes(mirror) && <button disabled={busy} onClick={()=>void run(()=>sync(false))}>Disable sync for {mirror}</button>}
    <p>Chrome → Passwords → Export passwords</p><button className="ip-button" disabled={busy} onClick={()=>void run(passwordsCSV)}>Import Passwords CSV</button>
    <p role="status">{message}</p><button className="ip-button" disabled={busy} onClick={close}>Done</button>
  </ToolDialog>
}
