import {useEffect,useRef,useState,type CSSProperties} from 'react'
import Icon from './Icons'
import ToolDialog from './ToolDialog'
import {photoTypes,preparePortrait} from './personalPhotos'
import './profiles.css'

const accentColors: Record<string,string>={slate:'#798997',blue:'#5687ba',sage:'#799583',plum:'#a37899',amber:'#b99561'}
const symbols=['initial','work','study','star','globe','moon'] as const
export function ProfileIcon({profile}:{profile:Pick<OotonProfile,'name'|'accent'|'icon'|'photo'>}){
  return <span aria-hidden="true" className="profile-icon" style={{'--profile-color':accentColors[profile.accent]} as CSSProperties}>
    {profile.photo ? <img src={profile.photo} alt="" draggable={false}/> : profile.icon==='initial'?Array.from(profile.name)[0]?.toLocaleUpperCase():profile.icon==='guest'?<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="10" cy="6" r="3"/><path d="M3 17a7 7 0 0 1 14 0"/></svg>:<Icon name={profile.icon} size={14}/>}
  </span>
}
export function Profiles({profile,edit=false,manage,close}:{profile:OotonProfile;edit?:boolean;manage?():void;close?():void}){
  const api=window.nativeBrowser!.profiles!
  const [rows,setRows]=useState<OotonProfile[]>([]),[mode,setMode]=useState<'list'|'create'|'edit'>('list')
  const [name,setName]=useState(''),[icon,setIcon]=useState<OotonProfile['icon']>('initial'),[accent,setAccent]=useState('slate'),[wantImport,setImport]=useState(false)
  const fileInput=useRef<HTMLInputElement>(null)
  const [photo,setPhoto]=useState<string|null>()
  const preview = photo === undefined && mode==='edit' ? profile.photo : photo
  const [error,setError]=useState(''),[busy,setBusy]=useState(false)
  useEffect(()=>{let current=true;api.run('list').then(r=>{if(current)setRows(r)},()=>{if(current)setError('Profiles could not be loaded.')});return()=>{current=false}},[api,profile])
  function begin(editing:boolean){setPhoto(undefined);setName(editing?profile.name:'');setIcon(editing?profile.icon:'initial');setAccent(editing?profile.accent:'slate');setMode(editing?'edit':'create');setImport(false);setError('')}
  async function task(fn:()=>Promise<unknown>){
    setBusy(true)
    setError('')
    try { await fn() }
    catch (e) {
      const message = e instanceof Error ? e.message : 'Could not open this profile.'
      setError(message.startsWith('Error invoking remote method') && photo
        ? 'Could not save this photo. Check secure storage and try again.' : message)
    } finally { setBusy(false) }
  }
  async function saveProfile() {
    const data = {name,icon,accent,importRequested:wantImport,photo}
    if (mode==='create') {
      await api.run('create',data)
      return
    }
    const updated = await api.run('edit',data)
    setRows(previous=>previous.map(p=>p.id===updated.id?updated:p))
    setMode('list')
  }
  const contents=<div className="profile-panel"><h2>{mode==='list'?'Profiles':mode==='edit'?'Edit profile':'New profile'}</h2>
    {mode==='list'?<><div className="profile-list">{rows.map(p=><div key={p.id} className="profile-row">
      <button disabled={busy} aria-current={p.id===profile.id} onClick={()=>void task(async()=>{await api.run('switch',p.id);close?.()})}><ProfileIcon profile={p}/><span>{p.name}</span>{p.id===profile.id&&<Icon name="check" size={14}/>}</button>
      <button disabled={busy} title={'Open '+p.name+' in a new window'} aria-label={'Open '+p.name+' in a new window'} onClick={()=>void task(async()=>{await api.run('window',p.id);close?.()})}><Icon name="workspaces" size={16}/></button>
    </div>)}</div>
    <div className="profile-actions"><button onClick={()=>begin(false)}><Icon name="plus" size={15}/>New Profile</button>
    <button disabled={busy} onClick={()=>void task(async()=>{await api.run('window','Guest');close?.()})}>Open Guest Window</button>
    {!profile.guest&&<button disabled={busy} onClick={()=>begin(true)}>{edit?'Edit current profile':'Edit profile'}</button>}
    {manage&&<button onClick={manage}>Manage profiles…</button>}</div></>:
    <form onSubmit={event=>{event.preventDefault();if(!busy)void task(saveProfile)}}>
      {!profile.guest&&<div className="portrait-picker">
        <ProfileIcon profile={{name:name||'A',icon,accent,photo:preview||undefined}}/>
        <input hidden type="file" accept={photoTypes} aria-label="Profile photo file" ref={fileInput}
          onChange={event=>{
            const file=event.currentTarget.files?.[0]
            event.currentTarget.value=''
            if(file)void task(async()=>setPhoto(await preparePortrait(file)))
          }}/>
        <div className="profile-actions">
          <button type="button" disabled={busy} onClick={()=>fileInput.current?.click()}>
            <Icon name="photo" size={15}/>{preview?'Change photo…':'Choose photo…'}
          </button>
          {preview&&<button type="button" disabled={busy} onClick={()=>{setPhoto(null);setError('')}}>Remove photo</button>}
          {!preview&&<small>JPEG, PNG or WebP · up to 25 MB</small>}
        </div>
      </div>}
      {mode==='edit'&&profile.photoLocked&&photo===undefined&&<p role="status">Unlock secure storage to view your saved photo.</p>}
      <label>Profile name<input autoFocus required maxLength={40} value={name} onChange={e=>setName(e.target.value)} placeholder="Name"/></label>
      <fieldset><legend>Icon</legend>{symbols.map(s=><button key={s} type="button" aria-label={s==='initial'?'Monogram':s} disabled={busy} aria-pressed={!preview&&icon===s} onClick={()=>{setIcon(s);setPhoto(null);setError('')}}><ProfileIcon profile={{name:name||'A',icon:s,accent}}/></button>)}</fieldset>
      <fieldset><legend>Accent</legend>{Object.entries(accentColors).map(([key,color])=><button className="profile-swatch" key={key} type="button" aria-label={key} aria-pressed={accent===key} onClick={()=>setAccent(key)}><i style={{background:color}}/></button>)}</fieldset>
      {mode==='create'&&window.nativeBrowser?.chromeImport&&<label className="profile-check"><input type="checkbox" checked={wantImport} onChange={e=>setImport(e.target.checked)}/>Import from Chrome</label>}
      <div className="profile-actions"><button type="button" disabled={busy} onClick={()=>setMode('list')}>Cancel</button><button disabled={busy||!name.trim()} type="submit">{mode==='edit'?'Save':'Create profile'}</button></div>
    </form>}{error&&<p role="alert">{error}</p>}</div>
  return close?<ToolDialog label="Browser profiles" kind="profile-popover" close={close}>{contents}</ToolDialog>:contents
}
