import {phoneKey} from './mobileProfile'
type Photo={image:string;preview:string;id:string}
type Album={items:Photo[];active:string|null;revision:number}
const key=phoneKey('album')
const empty=():Album=>({items:[],active:null,revision:0})
function openStore(){
  return new Promise<IDBDatabase>((ok,fail)=>{
    const req=indexedDB.open('ooton.photos',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('albums')
    req.onerror=()=>fail(req.error)
    req.onsuccess=()=>ok(req.result)
  })
}
async function run(action:string,value?:string|null|Omit<Photo,'id'>[]):Promise<PersonalWallpaperState>{
  const db=await openStore()
  try{
    return await new Promise((ok,fail)=>{
      const tx=db.transaction('albums',action==='read'?'readonly':'readwrite')
      const store=tx.objectStore('albums'),req=store.get(key)
      let album=empty()
      tx.onabort=()=>fail(tx.error??Error('Could not save this wallpaper.'))
      tx.oncomplete=()=>ok({...album,items:album.items.map(({id,preview})=>({id,preview})),
        unavailable:false,photo:album.items.find(p=>p.id===album.active)?.image??null})
      req.onsuccess=()=>{
        album=req.result||empty()
        if(action==='read')return
        if(action==='add' && Array.isArray(value)){
          if(album.items.length+value.length>12){tx.abort();return}
          for(const item of value){
            album.active=crypto.randomUUID()
            album.items.push({...item,id:album.active})
          }
        }else if(action==='select' && (value===null||typeof value==='string'&&album.items.some(p=>p.id===value))){
          album.active=value
        }else if(action==='remove'){
          album.items=album.items.filter(p=>p.id!==value)
          if(value===album.active)album.active=null
        }else{tx.abort();return}
        album.revision++
        store.put(album,key)
      }
    })
  }finally{db.close()}
}
export const webWallpapers={run,subscribe(fn:(state:PersonalWallpaperState)=>void){
  const refresh=()=>void run('read').then(fn).catch(()=>{})
  window.addEventListener('focus',refresh)
  return ()=>window.removeEventListener('focus',refresh)
}}
