import {useEffect,useRef,useState} from 'react'
import {PageFrame,Empty,Confirm,type PageCategory} from './PageFrame'
import {passwordError,originOf} from './BrowserTools'
import {passwords,enrollDevice,deviceAvailable,hasDevice,recoveryUnlock} from './webVault'
import Icon from './Icons'
import {passwordsCSV,openImporter} from './ChromeImport'
import SiteIcon from './SiteIcon'
import type {BrowserTab} from './session'

const categories:PageCategory[]=[['All Items','workspaces'],['Passkeys','fingerprint'],['Passwords','key']]
type Draft={id?:string;origin:string;username:string;password:string;passkey?:boolean}
interface Props {sites:BrowserTab[];source?:string;visible:boolean;onFill(id:string,origin:string,tab:string):Promise<string>}
function domain(origin:string){try{return new URL(origin).hostname}catch{return origin}}
export default function PasswordPage({sites,source,onFill,visible}:Props){
  const [group,setGroup]=useState('All Items'),[query,search]=useState('')
  const [status,setStatus]=useState({open:false,method:''}),[items,setItems]=useState<SavedLogin[]>([])
  const [selected,select]=useState<string>(),[draft,edit]=useState<Draft>(),[secret,reveal]=useState<{id:string;text:string}>()
  const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[message,notice]=useState(''),[canEnroll,setCanEnroll]=useState(false),[target,setTarget]=useState(source||'')
  const generation=useRef(0), mounted=useRef(false), pending=useRef(false), sequence=useRef(0)
  const web=!window.nativeBrowser
  function reset(){generation.current++;select(undefined);edit(undefined);reveal(undefined);setConfirm(false);notice('')}
  async function refresh(){
    const seq=++sequence.current, state=await passwords.status()
    if(!mounted.current || seq!==sequence.current)return
    setStatus(state)
    if(!state.open){setItems([]);reset();return}
    const rows=await passwords.list()
    if(mounted.current && seq===sequence.current)setItems(rows)
  }
  useEffect(()=>{
    mounted.current=true
    const sync=()=>{void refresh().catch(e=>{if(mounted.current)notice(passwordError(e))})}
    const off=passwords.subscribe(open=>{
      if(!open){sequence.current++;reset();setItems([]);setStatus(state=>({...state,open:false}))}
      else sync()
    })
    window.addEventListener("deepsearch-imported-passwords",sync)
    sync()
    if(web)void deviceAvailable().then(value=>{if(mounted.current)setCanEnroll(value)})
    const hide=()=>{if(document.hidden){generation.current++;reveal(undefined);edit(undefined)}}
    document.addEventListener('visibilitychange',hide)
    return ()=>{window.removeEventListener("deepsearch-imported-passwords",sync);mounted.current=false;generation.current++;off();document.removeEventListener('visibilitychange',hide)}
  },[])
  useEffect(()=>{if(!visible)reset()},[visible])
  useEffect(()=>{if(!secret)return;const t=setTimeout(()=>reveal(undefined),20000);return()=>clearTimeout(t)},[secret])
  const row=items.find(r=>r.id===selected)
  const allowedGroup=(r:SavedLogin)=>group==='All Items' || (group==='Passkeys')===(r.kind==='passkey')
  const results=items.filter(r=>allowedGroup(r)&&(r.origin+' '+r.username+' '+(r.rp||'')).toLowerCase().includes(query.toLowerCase())).sort((a,b)=>a.origin.localeCompare(b.origin)||a.username.localeCompare(b.username))
  const sitesForRow=sites.filter(s=>row?.origin===originOf(s.url))
  const tab=sitesForRow.find(s=>s.id===target) || sitesForRow[0]
  async function act(task:()=>Promise<void>){
    if(pending.current)return
    pending.current=true;setBusy(true);notice('')
    try{await task()}catch(e){if(mounted.current)notice(passwordError(e))}
    finally{pending.current=false;if(mounted.current)setBusy(false)}
  }
  const unlock=()=>act(async()=>{await passwords.unlock();await refresh()})
  function showRow(id:string){reset();select(id)}
  function changeGroup(g:string){reset();setGroup(g)}
  const action=status.open?<button className="ip-button" disabled={busy} onClick={()=>{reset();setGroup('All Items');search('');edit({origin:'',username:'',password:''})}}><Icon name="plus" size={13}/>Add Password</button>:
    <button className="ip-button" disabled={busy||!status.method||status.method==='Unavailable'} onClick={()=>void unlock()}>{status.method==='Create vault'?'Create Vault':'Unlock Vault'}</button>
  return <PageFrame title="Passwords" categories={categories} group={group} choose={changeGroup} query={query} search={v=>{search(v);reset()}} searchDisabled={!status.open}
    action={<>{window.nativeBrowser?.chromeImport&&<button className="ip-button" disabled={busy} onClick={()=>void act(async()=>notice(await passwordsCSV()))}>Import Passwords CSV</button>}{action}</>} extra={<>{window.nativeBrowser?.chromeImport&&<button onClick={openImporter}>Import from Chrome</button>}<button className="ip-lock" disabled={!status.open} onClick={()=>void passwords.lock()}><Icon name="lock" size={16}/>Lock Vault</button></>}>
    {!status.open?<><Empty icon="lock" title="Vault locked" detail={status.method==='Unavailable'?'Device verification is unavailable on this computer.':status.method==='Create vault'?'Create a passphrase to protect passwords on this device.':status.method?'Verify with '+status.method+' to view your saved items.':undefined}/>
      {web&&hasDevice()&&<button className="ip-button recovery" disabled={busy} onClick={()=>void act(async()=>{await recoveryUnlock();await refresh()})}>Use vault passphrase</button>}</>:
      <div className="ip-vault" data-detail={!!row||!!draft}>
        <div className="ip-logins">{results.map(item=><button className="ip-login" key={item.id} aria-pressed={item.id===selected} onClick={()=>showRow(item.id)}>
          <span className="ip-favicon"><SiteIcon site={{url:item.origin,title:domain(item.origin)}} localOnly/></span><span className="ip-row-copy"><strong>{domain(item.origin)}</strong><small>{item.username||'Password only'}</small></span>
          {item.kind==='passkey'&&<span className="ip-badge" title="Passkey"><Icon name="fingerprint" size={15}/><span className="visually-hidden">Passkey</span></span>}</button>)}
          {!results.length&&<Empty icon={group==='Passkeys'?'fingerprint':'key'} title={query?'No matching items':group==='Passkeys'?'No passkeys':'No saved items'} detail={!query&&group==='Passkeys'&&!web?'Passkeys selected in the browser’s account chooser appear here.':undefined}/>}
          {web && canEnroll && !hasDevice()&&<button className="ip-button enroll" disabled={busy} onClick={()=>void act(async()=>{await enrollDevice();await refresh();notice('Device passkey enabled.')})}>Set up device passkey</button>}
        </div>
        {(draft||row)&&<aside className="ip-inspector" aria-label="Item details"><button className="ip-back" onClick={reset}><Icon name="back" size={14}/>All items</button>
          {draft?<form className="ip-edit" onSubmit={e=>{e.preventDefault();void act(async()=>{
            const result=draft.passkey&&draft.id?await passwords.rename(draft.id,draft.username):await passwords.save(draft)
            if(!mounted.current)return
            edit(undefined);reveal(undefined);await refresh();select(result.id);notice('Saved.')
          })}}>
            <h2>{draft.id?'Edit item':'Add password'}</h2>
            {!draft.passkey&&<label>Website<input required autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} value={draft.origin} placeholder="example.com" onChange={e=>edit({...draft,origin:e.target.value})}/></label>}
            <label>{draft.passkey?'Account label':'Username'}<input maxLength={1024} autoComplete="off" value={draft.username} onChange={e=>edit({...draft,username:e.target.value})}/></label>
            {!draft.passkey&&<label>Password<input type="password" autoComplete="new-password" required={!draft.id} maxLength={8192} placeholder={draft.id?'Leave blank to keep password':undefined} value={draft.password} onChange={e=>edit({...draft,password:e.target.value})}/></label>}
            <div className="ip-actions"><button className="ip-button" type="button" onClick={()=>{edit(undefined);notice('')}}>Cancel</button><button className="ip-button" disabled={busy}>Save</button></div>
          </form>:row&&<><h2>{domain(row.origin)}</h2><dl className="ip-fields"><dt>Username</dt><dd>{row.username||'—'}</dd>
            {row.kind==='passkey'?<><dt>Passkey</dt><dd><Icon name="fingerprint" size={16}/> {web?'Device vault key':'WebAuthn'}</dd><dt>Relying party</dt><dd>{row.rp}</dd><dt>{web?'Added':'Last selected'}</dt><dd>{row.selectedAt?new Date(row.selectedAt).toLocaleString():'—'}</dd></>:<><dt>Password</dt>
              <dd className="ip-password"><span>{secret?.id===row.id?secret.text:'••••••••••'}</span>
                <button className="ip-icon" aria-label={secret?'Hide password':'Reveal password'} disabled={busy} onClick={()=>{if(secret){reveal(undefined);return}const rev=generation.current;void act(async()=>{const text=await passwords.reveal(row.id);if(mounted.current&&generation.current===rev)reveal({id:row.id,text})})}}><Icon name={secret?'eyeOff':'eye'} size={16}/></button>
                <button className="ip-icon" aria-label="Copy password" disabled={busy} onClick={()=>void act(async()=>{await passwords.copy(row.id);notice('Password copied.')})}><Icon name="copy" size={16}/></button></dd></>}
          </dl><div className="ip-actions"><button className="ip-button" disabled={busy} onClick={()=>{reveal(undefined);setConfirm(false);edit({...row,password:'',passkey:row.kind==='passkey'})}}>Edit</button>
          <button className="ip-button danger" disabled={busy} onClick={()=>setConfirm(true)}>{row.kind==='passkey'?'Forget reference':'Delete'}</button></div>
          {confirm&&<Confirm title={row.kind==='passkey'?'Forget this reference? The authenticator keeps its credential.':'Delete this saved password?'} accept={row.kind==='passkey'?'Forget':'Delete'} onClose={()=>setConfirm(false)} onAccept={()=>void act(async()=>{await passwords.remove(row.id);reset();await refresh()})}/>}
          {!web&&row.kind!=='passkey'&&<div className="ip-fill">{sitesForRow.length>1&&<select aria-label="Autofill website" value={tab?.id||''} onChange={e=>setTarget(e.target.value)}>{sitesForRow.map(s=><option key={s.id} value={s.id}>{s.title||s.url}</option>)}</select>}
            <button className="ip-button" disabled={busy||!tab} title={tab?'Fill the sign-in form':'Open a matching sign-in page first'} onClick={()=>tab&&void act(async()=>notice(await onFill(row.id,row.origin,tab.id)))}>Autofill login</button></div>}
          </>}
        </aside>}
      </div>}
    {message&&<p className="ip-notice" role="status">{message}</p>}
  </PageFrame>
}
