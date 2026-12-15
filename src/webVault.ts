import {phoneKey} from './mobileProfile'
// Origin-local PWA vault. Only encrypted records and wrapped keys are written to storage.
const storageName = phoneKey('deepsearch.web-vault.v1')
const utf8 = new TextEncoder()
const phraseContext = utf8.encode('Deepsearch vault recovery 1')
const deviceContext = utf8.encode('Deepsearch vault device 1')
const payloadContext = utf8.encode('Deepsearch vault entries 1')
const random = (length:number) => crypto.getRandomValues(new Uint8Array(length))
type Sealed = { iv:string; data:string }
type Device = { id:string; label:string; created:number; wrap:Sealed }
type File = { salt:string; recovery:Sealed; payload:Sealed; device?:Device }
type LocalLogin = SavedLogin & {password:string}
type Client = Omit<NonNullable<Window['nativeBrowser']>['passwords'],'matches'|'onOffer'|'decide'>
function b64(value:ArrayBuffer|Uint8Array) {
  const data = value instanceof Uint8Array ? value : new Uint8Array(value)
  let result = ''
  for (let i=0;i<data.length;i+=8192) result += String.fromCharCode(...data.subarray(i,i+8192))
  return btoa(result)
}
function decode(s:string) { return Uint8Array.from(atob(s), c=>c.charCodeAt(0)) }
function keyFrom(data:BufferSource) { return crypto.subtle.importKey('raw',data,'AES-GCM',false,['encrypt','decrypt']) }
async function derive(phrase:string, salt:string) {
  const material=await crypto.subtle.importKey('raw',utf8.encode(phrase),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt:decode(salt)},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
async function seal(key:CryptoKey, data:BufferSource, context:BufferSource):Promise<Sealed> {
  const iv=random(12)
  return {iv:b64(iv),data:b64(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context},key,data))}
}
function open(key:CryptoKey, value:Sealed, context:BufferSource) {
  return crypto.subtle.decrypt({name:'AES-GCM',iv:decode(value.iv),additionalData:context},key,decode(value.data))
}
function read():File|null { const v=localStorage.getItem(storageName); return v ? JSON.parse(v) : null }
let activeKey:CryptoKey|null=null, epoch=0, busy=false, recoveryMode=false, timer:ReturnType<typeof setTimeout>|undefined
const listeners=new Set<(open:boolean)=>void>()
let dismiss:undefined|(()=>void)
function setKey(key:CryptoKey|null) {
  clearTimeout(timer); activeKey=key
  if(key) timer=setTimeout(lock,300000)
  listeners.forEach(fn=>fn(!!key))
}
function lock() { epoch++; recoveryMode=false; dismiss?.(); setKey(null) }
function current(rev:number) { if(rev!==epoch) throw Error('The vault was locked.') }
async function commit(previous:File|null,next:File,rev:number) {
  const write=()=>{
    current(rev)
    if(JSON.stringify(read())!==JSON.stringify(previous)) throw Error('The vault changed in another tab. Unlock it again.')
    localStorage.setItem(storageName,JSON.stringify(next))
  }
  if(navigator.locks) await navigator.locks.request(storageName, write)
  else write()
}
function requestPhrase(create:boolean):Promise<string> {
  return new Promise((resolve,reject)=>{
    const dialog=document.createElement('dialog'), form=document.createElement('form')
    dialog.className='vault-prompt'; form.method='dialog'
    const title=document.createElement('h2'); title.textContent=create?'Create a local vault':'Verify your vault passphrase'
    const label=document.createElement('label'); label.textContent=create?'Choose a passphrase of at least 12 characters.':'Vault passphrase'
    const input=document.createElement('input'); input.type='password'; input.required=true; input.minLength=create?12:1
    input.maxLength=1024; input.autocomplete=create?'new-password':'current-password'; label.append(input)
    const cancel=document.createElement('button'),submit=document.createElement('button')
    cancel.type='button';cancel.textContent='Cancel'; submit.type='submit';submit.textContent=create?'Create vault':'Verify'
    const actions=document.createElement('div');actions.append(cancel,submit)
    form.append(title,label,actions);dialog.append(form);document.body.append(dialog)
    const finish=(value?:string)=>{dismiss=undefined;input.value='';dialog.close();dialog.remove();value===undefined?reject(Error('Verification cancelled.')):resolve(value)}
    dismiss=()=>finish();cancel.onclick=()=>finish();dialog.oncancel=e=>{e.preventDefault();finish()}
    form.onsubmit=e=>{e.preventDefault();if(form.reportValidity())finish(input.value)}
    dialog.showModal();input.focus()
  })
}
type PrfResult = {prf?:{enabled?:boolean;results?:{first?:ArrayBuffer}}}
const extensions = {prf:{eval:{first:utf8.encode('Deepsearch local vault 1')}}} as AuthenticationExtensionsClientInputs
async function deviceKey(id:string) {
  const c=await navigator.credentials.get({publicKey:{challenge:random(32),rpId:location.hostname,allowCredentials:[{type:'public-key',id:decode(id)}],userVerification:'required',extensions,timeout:60000}}) as PublicKeyCredential|null
  if(!c || b64(c.rawId)!==id) throw Error('Device verification cancelled.')
  const flags=new Uint8Array((c.response as AuthenticatorAssertionResponse).authenticatorData)[32]
  const secret=(c.getClientExtensionResults() as PrfResult).prf?.results?.first
  if((flags&5)!==5 || !secret || secret.byteLength!==32) throw Error('This device cannot unlock the local vault with a passkey.')
  try{return await keyFrom(secret)}finally{new Uint8Array(secret).fill(0)}
}
async function verify<T>(task:(file:File,key:CryptoKey,rev:number,raw:Uint8Array)=>Promise<T>,useRecovery=false) {
  if(busy)throw Error('Finish the current verification first.')
  if(!window.isSecureContext || !crypto.subtle)throw Error('Open Deepsearch over HTTPS or localhost to use Passwords.')
  busy=true
  const rev=epoch
  let raw:Uint8Array|undefined
  try {
    let file=read()
    if(!file){
      const pass=await requestPhrase(true),salt=b64(random(16));raw=random(32)
      const key=await keyFrom(raw)
      file={salt,recovery:await seal(await derive(pass,salt),raw,phraseContext),payload:await seal(key,utf8.encode('[]'),payloadContext)}
      await commit(null,file,rev)
    }else if(file.device && !useRecovery && !recoveryMode){
      raw=new Uint8Array(await open(await deviceKey(file.device.id),file.device.wrap,deviceContext))
    }else{
      const pass=await requestPhrase(false), wrapping=await derive(pass,file.salt)
      try{raw=new Uint8Array(await open(wrapping,file.recovery,phraseContext))}catch{throw Error('Incorrect vault passphrase.')}
    }
    const key=await keyFrom(raw)
    current(rev);setKey(key)
    const result=await task(file,key,rev,raw)
    current(rev);return result
  }finally{raw?.fill(0);busy=false}
}
async function records(file:File,key:CryptoKey):Promise<LocalLogin[]> {
  const plain=new Uint8Array(await open(key,file.payload,payloadContext))
  try{return JSON.parse(new TextDecoder().decode(plain))}finally{plain.fill(0)}
}
async function change(action:(items:LocalLogin[],file:File)=>void) {
  return verify(async(file,key,rev)=>{
    const before=structuredClone(file), list=await records(file,key)
    action(list,file)
    const plain=utf8.encode(JSON.stringify(list))
    try{file.payload=await seal(key,plain,payloadContext)}finally{plain.fill(0)}
    await commit(before,file,rev)
  })
}
function summary({id,origin,username}:SavedLogin){return {id,origin,username}}
function ownerURL(input:string) {
  const url=new URL(input.includes('://')?input:'https://'+input)
  if(url.username || url.password || (url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))))throw Error('Enter an HTTPS website.')
  return url.origin
}
const deviceID='local-device'
export async function enrollDevice() {
  return verify(async(file,_key,rev,raw)=>{
    if(!window.PublicKeyCredential || !navigator.credentials)throw Error('Device passkeys are unavailable here.')
    const c=await navigator.credentials.create({publicKey:{rp:{id:location.hostname,name:'Deepsearch Passwords'},
      user:{id:random(32),name:'Deepsearch vault',displayName:'Deepsearch vault'},challenge:random(32),
      pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
      authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'required',userVerification:'required'},attestation:'none',extensions,timeout:60000}}) as PublicKeyCredential|null
    if(!c || !(c.getClientExtensionResults() as PrfResult).prf?.enabled)throw Error('Your authenticator does not support encrypted-vault passkeys. Continue with your passphrase.')
    const id=b64(c.rawId), wrap=await seal(await deviceKey(id),raw,deviceContext)
    await commit(file,{...file,device:{id,label:'Deepsearch vault',created:Date.now(),wrap}},rev)
    recoveryMode=false
  },true)
}
export function recoveryUnlock(){return verify(async()=>{recoveryMode=true},true)}
export function hasDevice(){return !!read()?.device}
export async function deviceAvailable(){return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(()=>false)}
async function withSecret<T>(id:string,action:(value:string)=>T|Promise<T>) {
  return verify(async(file,key,rev)=>{
    const row=(await records(file,key)).find(item=>item.id===id)
    if(!row)throw Error('This password is no longer available.')
    current(rev);if(document.hidden)throw Error('Return to the active vault before revealing a password.');return action(row.password)
  })
}
export const webVault:Client={
  status:async()=>({open:!!activeKey,method:hasDevice()?'Device passkey':read()?'Vault passphrase':'Create vault'}),
  lock:async()=>lock(), unlock:()=>verify(async()=>{}),
  subscribe(fn){listeners.add(fn);return ()=>{listeners.delete(fn)}},
  async list(){
    const file=read(), key=activeKey, rev=epoch
    if(!file || !key)throw Error('Unlock the vault first.')
    const rows:SavedLogin[]=(await records(file,key)).map(summary);current(rev)
    if(file.device)rows.push({kind:'passkey',id:deviceID,origin:location.origin,rp:location.hostname,username:file.device.label,selectedAt:file.device.created})
    return rows
  },
  async save(input){
    let saved:SavedLogin
    await change(items=>{
      const origin=ownerURL(input.origin),username=input.username.trim()
      const previous=items.find(i=>i.id===input.id),same=items.find(i=>i.origin===origin && i.username===username)
      if((input.id&&!previous)||(previous&&same&&previous.id!==same.id))throw Error('The login changed or another login already uses that name.')
      const row=previous || same, password=input.password || row?.password
      if(!password || password.length>8192 || username.length>1024)throw Error('Enter a valid login.')
      const value={id:row?.id || crypto.randomUUID(),origin,username,password}
      if(row)Object.assign(row,value);else items.push(value)
      saved=summary(value)
    });return saved!
  },
  async rename(id,username){
    await change((_list,file)=>{if(id!==deviceID || !file.device)throw Error('Unknown passkey.');file.device.label=username.trim().slice(0,1024)})
    return (await webVault.list()).find(r=>r.id===id)!
  },
  remove:id=>change((items,file)=>{
    if(id===deviceID){delete file.device;return}
    const index=items.findIndex(i=>i.id===id);if(index<0)throw Error('This login has already been removed.');items.splice(index,1)
  }),
  reveal:id=>withSecret(id,value=>value), copy:id=>withSecret(id,value=>navigator.clipboard.writeText(value)),
  fill:async()=>{throw Error('Use your system password manager to autofill in the phone browser.')}
}
if(!window.nativeBrowser){
  window.addEventListener('pagehide',lock)
  document.addEventListener('visibilitychange',()=>{if(document.hidden && !busy)lock()})
  window.addEventListener('storage',e=>{if(e.key===storageName || e.key===null)lock()})
}
export const passwords=window.nativeBrowser?.passwords ?? webVault
