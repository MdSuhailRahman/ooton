const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const {isIP}=require('node:net');
function iconSources(raw,hint) {
  const u=new URL(raw);
  if (!['https:','http:'].includes(u.protocol)||u.username||u.password)return [];
  const urls=[u.origin+'/apple-touch-icon.png',u.origin+'/apple-touch-icon-precomposed.png'];
  if(hint){try{const h=new URL(hint);if(h.origin===u.origin&&!h.username&&!h.password)urls.push(h.href)}catch{}}
  if(u.hostname.includes('.')&&!isIP(u.hostname)&&!/(^|\.)(?:local|localhost|internal|test)$/.test(u.hostname))
    urls.push('https://www.google.com/s2/favicons?domain='+encodeURIComponent(u.hostname)+'&sz=128');
  urls.push(u.origin+'/favicon.ico');
  return [...new Set(urls)];
}
function iconCache({directory,fetchImage,decode}){
  const active=new Map(),recent=new Map(),day=86400000;
  async function fetchOne(url){
    const r=await fetchImage(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(3000)});
    if(!r.ok||Number(r.headers.get('content-length'))>524288){await r.body?.cancel();return null}
    const chunks=[];let length=0;
    for await(const chunk of r.body){length+=chunk.length;if(length>524288)return null;chunks.push(chunk)}
    const image=decode(Buffer.concat(chunks)),{width,height}=image.getSize();
    if(image.isEmpty()||Math.min(width,height)<16||Math.max(width,height)>2048)return null;
    return image.resize(width>=height?{width:128}:{height:128}).toPNG();
  }
  async function trim(){
    const files=(await fs.readdir(directory)).filter(f=>/^[0-9a-f]{64}\.png$/.test(f));
    if(files.length<=256)return;
    const rows=await Promise.all(files.map(async name=>[name,(await fs.stat(path.join(directory,name))).mtimeMs]));
    for(const [name] of rows.sort((a,b)=>a[1]-b[1]).slice(0,-256))await fs.rm(path.join(directory,name),{force:true});
  }
  async function resolve(origin,urls){
    const file=directory&&path.join(directory,createHash('sha256').update(origin).digest('hex')+'.png');
    let stale=null;
    if(file){try{const info=await fs.stat(file);if(info.size<=524288){stale=await fs.readFile(file);if(Date.now()-info.mtimeMs<30*day)return stale}}catch{}}
    for(const url of urls){
      let bytes;try{bytes=await fetchOne(url)}catch{continue}
      if(!bytes)continue;
      if(file){
        const tmp=file+'.'+randomUUID();
        try{await fs.mkdir(directory,{recursive:true});await fs.writeFile(tmp,bytes,{mode:0o600});await fs.rename(tmp,file);await trim()}
        catch{/* The current session can still use the downloaded icon. */}
        finally{await fs.rm(tmp,{force:true}).catch(()=>{})}
      }
      return bytes;
    }
    return stale;
  }
  return function get(raw,hint){
    let urls;try{urls=iconSources(raw,hint)}catch{return null}
    if(!urls.length)return null;
    const origin=new URL(raw).origin,hit=recent.get(origin);
    if(hit&&hit.expiry>Date.now())return hit.value;
    if(active.has(origin))return active.get(origin);
    const result=resolve(origin,urls).then(bytes=>{
      const value=bytes?'data:image/png;base64,'+bytes.toString('base64'):null;
      recent.set(origin,{value,expiry:Date.now()+(value?day:300000)});
      if(recent.size>256)recent.delete(recent.keys().next().value);
      return value;
    }).finally(()=>active.delete(origin));
    active.set(origin,result);return result;
  }
}
module.exports={iconCache,iconSources};
