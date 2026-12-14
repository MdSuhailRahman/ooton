// Each function runs in the guest document. Its return value contains only plain data.
function waitForQuickPeek() {
  return new Promise(resolve => {
    function finish(value) {
      window.removeEventListener('click', click, true);
      window.removeEventListener('pagehide', hide);
      resolve(value);
    }
    function hide(event) { if (!event.persisted) finish(null); }
    function click(event) {
      if (!event.isTrusted || event.button !== 0 || !event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const link=event.composedPath().find(node=>node instanceof Element && node.matches('a[href],area[href],a[xlink\\:href]'));
      if (!link) return;
      let url;
      try { url=new URL(link.getAttribute('href') || link.getAttribute('xlink:href'),link.baseURI); } catch { return; }
      if (!['https:','http:'].includes(url.protocol) || url.username || url.password) return;
      event.preventDefault();event.stopImmediatePropagation();finish(url.href);
    }
    window.addEventListener('click', click, true);
    window.addEventListener('pagehide', hide);
  });
}

function extractArticle() {
  const excluded='nav,aside,footer,form,dialog,[hidden],[aria-hidden="true"],[role="navigation"],[role="complementary"],[role="banner"],script,style,noscript,template,button,menu';
  const clean=text=>(text||'').replace(/\s+/g,' ').trim();
  function paragraphs(el) {return Array.from(el.querySelectorAll('p')).filter(p=>!p.closest(excluded)).slice(0,250);}
  function score(el) {
    const p=paragraphs(el);let n=0;
    for(const item of p){const len=clean(item.textContent).length;if(len>24)n+=Math.min(len,1200);}
    return n+Math.min(300,p.length*10);
  }
  let candidates=Array.from(document.querySelectorAll('article,main,[role="main"],[itemprop="articleBody"]')).filter(el=>!el.closest(excluded)).slice(0,80);
  const articles=candidates.filter(el=>el.matches('article,[itemprop="articleBody"]'));
  if(articles.some(el=>score(el)>120))candidates=articles;
  if(!candidates.length){const parents=new Set(paragraphs(document).filter(p=>clean(p.textContent).length>65).map(p=>p.parentElement));candidates=Array.from(parents).filter(Boolean);}
  const root=candidates.map(el=>({el,score:score(el)})).sort((a,b)=>b.score-a.score)[0]?.el || document.body;
  if(!root)return null;
  const title=clean(root.querySelector('h1')?.innerText||document.querySelector('h1')?.innerText||document.querySelector('meta[property="og:title"]')?.content||document.title).slice(0,320);
  const byline=clean(root.querySelector('[rel="author"], [itemprop="author"], .byline')?.textContent||document.querySelector('meta[name="author"]')?.content).slice(0,180);
  const blocks=[];let total=0,inlineBytes=0;
  function text(kind,value){value=(kind==='code'?(value||'').trim():clean(value)).slice(0,12000);if(!value||value===title||value===byline)return;blocks.push({kind,text:value});total+=value.length;}
  function addImage(el){
    let url;
    const lazy=el.getAttribute('data-src')||el.getAttribute('data-lazy-src');
    const raw=(!el.currentSrc||el.currentSrc.startsWith('data:'))&&lazy?lazy:el.currentSrc||el.getAttribute('src');if(!raw)return;
    try {url=new URL(raw,document.baseURI);}catch{return;}
    if(url.protocol==='data:'){
      if(!/^data:image\/(?:png|jpe?g|gif|webp|avif);base64,/i.test(raw)||raw.length>900000||inlineBytes+raw.length>2500000)return;
      inlineBytes+=raw.length;
    }else if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.href.length>4000)return;
    if((el.naturalWidth && el.naturalWidth<48)||(el.width && el.width<32)||!el.getAttribute('src')&&!el.currentSrc&&!el.dataset.src&&!el.dataset.lazySrc)return;
    blocks.push({kind:'image',url:url.href,text:clean(el.alt).slice(0,300)});
  }
  const atomic='h1,h2,h3,h4,h5,h6,p,blockquote,pre,li,figcaption';
  for(const el of root.querySelectorAll(atomic+',img')){
    if(blocks.length>=260||total>=110000)break;
    if(el.closest(excluded)||!el.getClientRects().length||getComputedStyle(el).visibility==='hidden')continue;
    if(el.tagName==='IMG'){addImage(el);continue;}
    const parent=el.parentElement?.closest(atomic);
    if(parent&&root.contains(parent))continue;
    const tag=el.tagName.toLowerCase();
    text(/^h\d$/.test(tag)?'heading':({blockquote:'quote',pre:'code',li:'item',figcaption:'caption'})[tag]||'paragraph',el.innerText||el.textContent);
  }
  if(!blocks.some(b=>b.kind!=='image'&&b.kind!=='caption')){
    const clone=root.cloneNode(true);for(const e of clone.querySelectorAll(excluded))e.remove();
    for(const line of (clone.textContent||'').split(/\n+/).slice(0,150))if(clean(line).length>28)text('paragraph',line);
  }
  return blocks.length?{title:title||location.hostname||'Reader',byline,site:location.hostname,blocks}:null;
}

// The native window follows the existing player. Returning to its tab closes only our automatic PiP.
async function videoAction(action) {
  function players(){
    const result=[],roots=[document];
    for(let i=0;i<roots.length;i++){
      const root=roots[i];result.push(...root.querySelectorAll('audio,video'));
      const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT);
      while(walker.nextNode())if(walker.currentNode.shadowRoot)roots.push(walker.currentNode.shadowRoot);
    }
    return result.filter(el=>!el.paused&&!el.ended&&el.readyState>=2);
  }
  if(action==='playing')return players().length>0;
  function largestVideo(){
    const area=v=>{const r=v.getBoundingClientRect();return r.width*r.height;};
    const list=players().filter(v=>v.localName==='video'&&v.videoWidth&&v.videoHeight&&!v.disablePictureInPicture);
    return list.sort((a,b)=>area(b)-area(a))[0];
  }
  const slot=Symbol.for('Deepsearch media session');
  const state=globalThis[slot] ||= {video:null,canvas:null,generation:0};
  if(action==='release'){
    const owned=state.video;state.generation++;state.video=null;state.canvas=null;
    if(owned&&document.pictureInPictureElement===owned)await document.exitPictureInPicture().catch(()=>{});
    return null;
  }
  if(action==='find'){
    const v=largestVideo();if(!v)return null;const b=v.getBoundingClientRect();
    return {area:b.width*b.height,width:v.videoWidth,height:v.videoHeight};
  }
  if(action==='enter'){
    const generation=++state.generation;
    if(document.pictureInPictureElement)return 'existing';
    const v=largestVideo();if(!v)return null;state.video=v;
    if(document.pictureInPictureEnabled&&v.requestPictureInPicture){
      try{
        await v.requestPictureInPicture();
        if(state.generation===generation)return 'native';
        if(document.pictureInPictureElement===v)await document.exitPictureInPicture().catch(()=>{});
        return null;
      }catch{/* Some Electron hosts do not provide system PiP. */}
    }
    if(state.generation!==generation)return null;
    if(v.mediaKeys){state.video=null;return null;}
    state.canvas=document.createElement('canvas');return 'window';
  }
  if(action==='frame'){
    const v=state.video,c=state.canvas;
    if(!v||!c||v.paused||v.ended||!v.isConnected||!v.videoWidth||v.mediaKeys||v.disablePictureInPicture)return null;
    const scale=Math.min(1,640/v.videoWidth,420/v.videoHeight),w=Math.max(1,Math.round(v.videoWidth*scale)),h=Math.max(1,Math.round(v.videoHeight*scale));
    if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
    try {c.getContext('2d',{alpha:false}).drawImage(v,0,0,w,h);return c.toDataURL('image/jpeg',.72);}catch{return null;}
  }
  return null;
}
module.exports={waitForQuickPeek,extractArticle,videoAction};
