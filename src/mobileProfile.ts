// Keep an open window on its original profile until its final pagehide write.
const fallback={id:'Default',name:'Personal'}
export type PhoneProfile=typeof fallback
export function phoneProfiles():PhoneProfile[]{
  const rows:PhoneProfile[]=[fallback]
  try{
    for(const p of JSON.parse(localStorage.getItem('ooton.phone.profiles')||'[]')){
      if(typeof p?.name==='string'&&p.name.trim()&&/^[0-9a-f-]{36}$/.test(p.id)&&!rows.some(r=>r.id===p.id))
        rows.push({name:p.name.slice(0,30),id:p.id})
    }
  }catch{}
  return rows
}
export const phoneProfile=(()=>{
  try{
    if(!window.nativeBrowser){
      const selected=localStorage.getItem('ooton.phone.current')
      return phoneProfiles().find(p=>p.id===selected)||fallback
    }
  }catch{}
  return fallback
})()
export function phoneKey(key:string){return phoneProfile.id==='Default'?key:key+'.'+phoneProfile.id}
export function switchPhoneProfile(id:string){
  if(!phoneProfiles().some(p=>p.id===id))throw Error('This profile no longer exists.')
  localStorage.setItem('ooton.phone.current',id)
  location.reload()
}
export function addPhoneProfile(name:string){
  const rows=phoneProfiles()
  name=name.trim().slice(0,30)
  if(!name||rows.some(p=>p.name.toLowerCase()===name.toLowerCase()))throw Error('Choose a different profile name.')
  const id=crypto.randomUUID()
  localStorage.setItem('ooton.phone.profiles',JSON.stringify([...rows.slice(1),{id,name}]))
  switchPhoneProfile(id)
}
