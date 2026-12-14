const { SaxesParser } = require('saxes');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const publishers = {
  bbc: { name: 'BBC', sites: ['bbc.co.uk', 'bbc.com'], images: ['ichef.bbci.co.uk'] },
  guardian: { name: 'The Guardian', sites: ['theguardian.com'], images: ['i.guim.co.uk'] },
  ars: { name: 'Ars Technica', sites: ['arstechnica.com'], images: ['cdn.arstechnica.net', 'arstechnica.com'] },
  pcgamer: { name: 'PC Gamer', sites: ['pcgamer.com'], images: ['cdn.mos.cms.futurecdn.net'] },
};
const feeds = [
  ['bbctech','bbc','Tech & AI','https://feeds.bbci.co.uk/news/technology/rss.xml'],
  ['ars','ars','Tech & AI','https://arstechnica.com/information-technology/feed/'],
  ['bbcsport','bbc','Sports','https://feeds.bbci.co.uk/sport/rss.xml'],
  ['guardiansport','guardian','Sports','https://www.theguardian.com/sport/rss'],
  ['guardiangames','guardian','Gaming','https://www.theguardian.com/games/rss'],
  ['pcgamer','pcgamer','Gaming','https://www.pcgamer.com/rss/'],
  ['bbcworld','bbc','World','https://feeds.bbci.co.uk/news/world/rss.xml'],
  ['guardianworld','guardian','World','https://www.theguardian.com/world/rss'],
].map(([id, source, topic, url]) => ({ id, source, topic, url }));
const refreshInterval = 15 * 60_000;
const digest = value => createHash('sha256').update(value).digest('hex').slice(0,32);

function checkedURL(value, domains) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    return domains.some(domain => url.hostname === domain || url.hostname.endsWith('.'+domain)) ? url : null;
  } catch { return null; }
}

function parseFeed(xml, feed) {
  const publisher = publishers[feed.source], stories = [], seen = new Set(), stack = [];
  let item, field = '', buffer = '';
  const parser = new SaxesParser();
  parser.on('doctype', () => { throw new Error('Unexpected feed declaration'); });
  parser.on('opentag', tag => {
    const name = tag.name.toLowerCase(), parent=stack.at(-1);
    stack.push(name);
    if (name === 'item' && parent === 'channel') { item = { tags: [], images: [] }; return; }
    if (!item) return;
    if (parent === 'item' && ['title','link','pubdate','category'].includes(name)) { field=name; buffer=''; }
    if (['media:thumbnail','media:content','enclosure'].includes(name)) {
      const a=tag.attributes;
      if (name==='enclosure' && !String(a.type || '').startsWith('image/')) return;
      if (a.medium && a.medium!=='image') return;
      const image=checkedURL(a.url,publisher.images);
      if (image) item.images.push({url:image.href, width:Number(a.width) || (name==='media:thumbnail'?160:600)});
    }
  });
  const append = value => { if (field && buffer.length<4000) buffer+=value.slice(0,4000-buffer.length); };
  parser.on('text',append); parser.on('cdata',append);
  parser.on('closetag',tag=>{
    const name=tag.name.toLowerCase();
    stack.pop();
    if (!item) return;
    if (name===field && stack.at(-1)==='item') {
      if (field==='category') item.tags.push(buffer.trim().slice(0,70)); else item[field]=buffer.trim();
      field='';buffer='';
    }
    if (name!=='item') return;
    const url=checkedURL(item.link,publisher.sites), stamp=Date.parse(item.pubdate);
    if (url && item.title && Number.isFinite(stamp) && stamp>0 && stories.length<32) {
      url.hash='';
      for (const key of [...url.searchParams.keys()]) if (/^(utm_|at_campaign$|at_medium$)/i.test(key)) url.searchParams.delete(key);
      const id=digest(url.href);
      if (!seen.has(id)) {
        seen.add(id);
        const picture=item.images.sort((a,b)=>b.width-a.width)[0]?.url;
        const image=picture?.replace(/^(https:\/\/ichef\.bbci\.co\.uk\/ace\/standard\/)240\//,(_match,prefix)=>prefix+'640/')
          .replace(/^(https:\/\/cdn\.mos\.cms\.futurecdn\.net\/[\w-]+)-1920-80\.jpg$/,'$1-970-80.jpg');
        stories.push({id,url:url.href,title:item.title.replace(/\s+/g,' ').slice(0,380), published:stamp, source:feed.source,
          publisher:publisher.name, topic:feed.topic, tags:item.tags.slice(0,10), image:image || ''});
      }
    }
    item=null;field='';
  });
  parser.write(xml).close();
  if (!stories.length) throw new Error('Feed contains no dated stories');
  return stories;
}

async function readBytes(response, limit) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length'))>limit) {
    await response.body?.cancel().catch(()=>{});
    throw new Error('Response unavailable');
  }
  const reader=response.body.getReader(), chunks=[];
  let length=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      length+=value.byteLength;
      if (length>limit) { await reader.cancel(); throw new Error('Response too large'); }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks,length);
}

async function writeAtomic(file, contents) {
  const temporary=file+'.'+randomUUID()+'.tmp';
  try { await fs.writeFile(temporary,contents,{mode:0o600}); await fs.rename(temporary,file); }
  finally { await fs.rm(temporary,{force:true}).catch(()=>{}); }
}

function createNews({directory, fetchURL, makeThumbnail, now=Date.now}) {
  const cacheFile=path.join(directory,'feeds.json'), photos=path.join(directory,'photos');
  let collection={}, opening, pending, lastAttempt=0, online=false;
  const loadingPhotos=new Map();
  function snapshot() {
    const stories=new Map();
    for(const feed of feeds) for(const story of collection[feed.id]?.stories || []) if(!stories.has(story.id))stories.set(story.id,story);
    return {stories:[...stories.values()], checkedAt:Math.max(0,...Object.values(collection).map(f=>f.updated)), online};
  }
  function load(){
    if(!opening)opening=(async()=>{
      try {
        const data=JSON.parse(await fs.readFile(cacheFile,'utf8'));
        for(const feed of feeds){
          const entry=data[feed.id], publisher=publishers[feed.source];
          if(!entry || !Number.isFinite(entry.updated) || !Array.isArray(entry.stories))continue;
          const stories=entry.stories.filter(s=>s && typeof s.title==='string' && Number.isFinite(s.published) &&
            s.source===feed.source && s.topic===feed.topic && Array.isArray(s.tags) && checkedURL(s.url,publisher.sites) &&
            s.id===digest(s.url) && (!s.image || checkedURL(s.image,publisher.images))).slice(0,32);
          if(stories.length)collection[feed.id]={updated:entry.updated,stories};
        }
      } catch { /* A first launch or missing cache starts with the bundled edition. */ }
    })();
    return opening;
  }
  async function cached(){await load();return snapshot();}
  async function update(){
    await load();
    const time=now();
    if(lastAttempt && time-lastAttempt<(online?refreshInterval:60_000))return snapshot();
    lastAttempt=time;
    const results=await Promise.all(feeds.map(async feed=>{
      try{
        const response=await fetchURL(feed.url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8500),cache:'no-cache'});
        const xml=(await readBytes(response,3*1024*1024)).toString('utf8');
        return [feed.id,{updated:time,stories:parseFeed(xml,feed)}];
      }catch{return null;}
    }));
    online=results.some(Boolean);
    for(const row of results)if(row)collection[row[0]]=row[1];
    if(online) {
      try {await fs.mkdir(directory,{recursive:true});await writeAtomic(cacheFile,JSON.stringify(collection));} catch { /* Use memory if storage is unavailable. */ }
      // Current feed membership bounds the thumbnail cache across launches.
      const keep=new Set(snapshot().stories.filter(s=>s.image).map(s=>digest(s.image)+'.jpg'));
      try {await Promise.all((await fs.readdir(photos)).filter(n=>/^[a-f0-9]{32}\.jpg$/.test(n) && !keep.has(n)).map(n=>fs.unlink(path.join(photos,n)).catch(()=>{})));} catch {}
    }
    return snapshot();
  }
  function refresh(){return pending ??= update().finally(()=>{pending=null;});}
  async function getPhoto(story) {
    const file=path.join(photos,digest(story.image)+'.jpg');
    try {return (await fs.readFile(file)).toString('base64');}catch{}
    try {
      const response=await fetchURL(story.image,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
        headers:{Accept:'image/jpeg,image/png;q=0.9'},signal:AbortSignal.timeout(15000)});
      if(!/^image\/(jpeg|png|webp|avif)(;|$)/i.test(response.headers.get('content-type') || '')) return null;
      const bytes=await readBytes(response,4*1024*1024), thumb=await makeThumbnail(bytes);
      if(!thumb?.length)return null;
      try{await fs.mkdir(photos,{recursive:true});await writeAtomic(file,thumb);}catch{}
      return thumb.toString('base64');
    } catch {return null;}
  }
  async function image(id){
    if(typeof id!=='string' || !/^[a-f0-9]{32}$/.test(id))return null;
    await load();
    const story=snapshot().stories.find(s=>s.id===id);
    if(!story?.image)return null;
    if(!loadingPhotos.has(story.image))loadingPhotos.set(story.image,getPhoto(story).finally(()=>loadingPhotos.delete(story.image)));
    return loadingPhotos.get(story.image);
  }
  return {cached,refresh,image};
}
module.exports={createNews, parseFeed, feeds};
