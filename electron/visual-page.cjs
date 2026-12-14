// Injected into a private Electron world in the selected guest, on demand.
function installVisualPage(css) {
  if (globalThis.__deepsearchVisualTutor) return globalThis.__deepsearchVisualTutor;
  const svgNS = 'http://www.w3.org/2000/svg';
  const semantic = 'h1,h2,h3,h4,h5,h6,[role=heading],math,.katex,mjx-container,[data-formula],.formula,.equation,figure,svg,canvas,img,[role=img],pre,code,p,li,blockquote,figcaption,td,th';
  let session;
  const normalize = value => (value || '').replace(/\s+/g,' ').trim();
  const bounded = (value, min, max) => Math.max(min, Math.min(max, value));
  const viewport = () => ({width:innerWidth, height:innerHeight});
  function box(left, top, right, bottom) {
    return {x:Math.round(left), y:Math.round(top), width:Math.max(0,Math.round(right)-Math.round(left)), height:Math.max(0,Math.round(bottom)-Math.round(top))};
  }
  function measure(el, kind) {
    if (!el?.isConnected || el.getClientRects().length === 0) return null;
    if (el.checkVisibility && !el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) return null;
    const original = el.getBoundingClientRect();
    let bounds = original;
    if (['heading','paragraph','formula'].includes(kind) && el.textContent?.trim()) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const content = range.getBoundingClientRect();
      if (content.width > 3 && content.height > 3 && content.width < original.width && content.height <= original.height*1.5+4) bounds = content;
    }
    let l = Math.max(0, bounds.left), t = Math.max(0, bounds.top);
    let r = Math.min(innerWidth, bounds.right), b = Math.min(innerHeight, bounds.bottom);
    for (let parent=el.parentElement; parent && parent!==document.documentElement; parent=parent.parentElement) {
      const style=getComputedStyle(parent);
      if ((style.overflowX !== 'visible' || style.overflowY !== 'visible') && parent!==document.body) {
        const frame=parent.getBoundingClientRect();
        if (style.overflowX !== 'visible') {l=Math.max(l,frame.left); r=Math.min(r,frame.right);}
        if (style.overflowY !== 'visible') {t=Math.max(t,frame.top); b=Math.min(b,frame.bottom);}
      }
      if (r-l<4 || b-t<4) return null;
    }
    if (r-l<4 || b-t<4) return null;
    return {bounds:box(l,t,r,b), elementBounds:box(original.left,original.top,original.right,original.bottom)};
  }
  function textFor(el,kind) {
    const annotation=kind==='formula' ? el.querySelector('annotation[encoding*="tex"]')?.textContent : '';
    const caption=kind==='diagram' ? el.querySelector('figcaption,title,img[alt]') : null;
    const value=normalize(annotation || el.getAttribute('aria-label') || el.getAttribute('alt') ||
      caption?.getAttribute('alt') || caption?.textContent || el.innerText || el.textContent || el.getAttribute('title'));
    return (value || (kind==='diagram'?'Unlabelled visible diagram':'')).slice(0,300);
  }
  function describe(el) {
    if (el.closest('nav,header nav,footer,[aria-hidden=true],[hidden],input,textarea,select,[contenteditable=true]')) return null;
    const kind = el.matches('h1,h2,h3,h4,h5,h6,[role=heading]') ? 'heading' :
      el.matches('math,.katex,mjx-container,[data-formula],.formula,.equation') ? 'formula' :
      el.matches('figure,svg,canvas,img,[role=img]') ? 'diagram' : el.matches('pre,code') ? 'code' : 'paragraph';
    if ((kind === 'code' && el.parentElement?.closest('pre')) ||
        (el.matches('svg,img,canvas,figcaption') && el.parentElement?.closest('figure')) ||
        (el.matches('math') && el.parentElement?.closest('.katex,mjx-container'))) return null;
    const measured=measure(el,kind);
    if (!measured || (kind==='diagram' && (measured.bounds.width<36 || measured.bounds.height<24))) return null;
    const value=textFor(el,kind);
    if (!value) return null;
    const b=measured.bounds;
    const visible=[[.5,.5],[.12,.18],[.85,.8]].some(([u,v])=>{
      const hit=document.elementFromPoint(b.x+b.width*u,b.y+b.height*v);
      return hit && (el.contains(hit) || hit.contains(el));
    });
    return visible ? {el,kind,text:value,...measured} : null;
  }
  function collect(token, question) {
    clear();
    const words=normalize(question).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
    const terms = new Set(words.filter(w=>!['explain','visually','what','this','page','please','show','does','the','with'].includes(w)));
    const candidates=[], seen=new Set();
    function add(el) {
      const item=describe(el);
      if (!item) return;
      const key=item.kind+':'+item.text;
      if (seen.has(key)) return;
      seen.add(key);
      const weight={heading:5,formula:8,diagram:6,code:7,paragraph:2}[item.kind];
      const hits=[...terms].filter(w=>item.text.toLowerCase().includes(w)).length;
      candidates.push({...item,score:weight+hits*8+(el.closest('main,article')?2:0),order:candidates.length});
    }
    for (const el of Array.from(document.querySelectorAll(semantic)).slice(0,2200)) add(el);
    // Samples also find the current section of very long or virtualized documents.
    for(const y of [.05,.18,.31,.45,.58,.72,.88,.96]) for(const x of [.11,.35,.62,.86]) {
      const el=document.elementFromPoint(innerWidth*x,innerHeight*y)?.closest(semantic);
      if(el)add(el);
    }
    if (!candidates.length) {
      for (const el of Array.from(document.querySelectorAll('main div,article div,body div,body span')).slice(0,1600)) {
        if (!el.childElementCount) add(el);
      }
    }
    const chosen = candidates.sort((a,b)=>b.score-a.score||a.order-b.order).slice(0,12).sort((a,b)=>a.bounds.y-b.bounds.y || a.bounds.x-b.bounds.x);
    const anchors=new Map(), targets=[];
    for (const [index,v] of chosen.entries()) {
      const id=String.fromCharCode(65+index);
      anchors.set(id,v);
      targets.push({id,kind:v.kind,text:v.text,bounds:v.bounds,elementBounds:v.elementBounds});
    }
    session={token,anchors,steps:[],index:0,cleanup:[],host:null,raf:0};
    return {...viewport(),targets};
  }
  function element(tag, attrs, parent, ns) {
    const el=ns ? document.createElementNS(ns,tag) : document.createElement(tag);
    for (const [key,value] of Object.entries(attrs || {})) el.setAttribute(key,String(value));
    if (parent) parent.appendChild(el);
    return el;
  }
  function clear(token) {
    if (!session || (token && session.token!==token)) return false;
    const old=session;
    session=null;
    cancelAnimationFrame(old.raf);
    for (const fn of old.cleanup) fn();
    old.host?.remove();
    return true;
  }
  function listen(s, node, type, fn, options) {
    if (!node) return;
    node.addEventListener(type,fn,options);
    s.cleanup.push(()=>node.removeEventListener(type,fn,options));
  }
  function mount(s) {
    if (s.host) return;
    const host=element('div',{'data-deepsearch-ink':'',popover:'manual'});
    for (const [key,value] of Object.entries({all:'initial',position:'fixed',inset:'0',width:'100%',height:'100%',margin:'0',padding:'0',border:'0',
      'max-width':'none','max-height':'none',background:'transparent',overflow:'visible','pointer-events':'none','z-index':'2147483647','color-scheme':'light'})) host.style.setProperty(key,value,'important');
    const root=host.attachShadow({mode:'closed'});
    const sheet = new CSSStyleSheet(); sheet.replaceSync(css); root.adoptedStyleSheets=[sheet];
    const stage=element('div',{class:'stage'},root);
    const svg=element('svg',{'aria-hidden':'true'},stage,svgNS);
    const halo=element('path',{class:'halo',pathLength:1},svg,svgNS);
    const pen=element('path',{class:'pen',pathLength:1},svg,svgNS);
    const tip=element('path',{class:'tip',pathLength:1},svg,svgNS);
    const badge=element('aside',{class:'badge','aria-live':'polite'},stage);
    const label=element('strong',{},badge), copy=element('span',{},badge);
    const controls=element('div',{class:'controls',role:'group','aria-label':'Visual walkthrough'},stage);
    const button=(text,name,action)=>{const e=element('button',{'aria-label':name,type:'button'},controls);e.textContent=text;e.addEventListener('click',action);return e;};
    const prev=button('← Prev','Previous step',()=>step(s,s.index-1));
    const count=element('span',{class:'count','aria-live':'polite'},controls);
    const next=button('Next →','Next step',()=>step(s,s.index+1));
    const close=button('Clear','Clear visual explanation',()=>clear(s.token));
    element('kbd',{},close).textContent='Esc';
    Object.assign(s,{host,stage,svg,halo,pen,tip,badge,label,copy,controls,prev,count,next});
    document.documentElement.appendChild(host);
    try { host.showPopover(); } catch { /* Fixed positioning also works on older guests. */ }
    const schedule=()=>{if (!s.raf && session===s) s.raf=requestAnimationFrame(()=>{s.raf=0;paint(s);});};
    listen(s,window,'scroll',schedule,{capture:true,passive:true});
    listen(s,window,'resize',schedule,{passive:true});
    listen(s,window.visualViewport,'resize',schedule,{passive:true});
    listen(s,window.visualViewport,'scroll',schedule,{passive:true});
    const observer=new ResizeObserver(schedule);
    observer.observe(document.documentElement);
    observer.observe(s.badge);
    for (const a of s.anchors.values()) observer.observe(a.el);
    s.cleanup.push(()=>observer.disconnect());
    const mutations=new MutationObserver(schedule);
    mutations.observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:true});
    s.cleanup.push(()=>mutations.disconnect());
    listen(s,window,'pagehide',()=>clear(s.token),{once:true});
    listen(s,window,'keydown',event=>{
      if (event.key==='Escape') {clear(s.token);return;}
      if (!s.steps.length || event.altKey || event.metaKey || event.ctrlKey || event.target?.closest?.('input,textarea,select,[contenteditable=true]')) return;
      if (event.key==='ArrowRight'||event.key==='ArrowLeft') {event.preventDefault();step(s,s.index+(event.key==='ArrowRight'?1:-1));}
    },true);
  }
  function busy(token, text) {
    const s=session;
    if (s?.token!==token) return false;
    mount(s);
    s.stage.className='stage pending';
    s.count.textContent=text;
    return true;
  }
  function geometry(a) {
    if (!a) return null;
    if (!a.el.isConnected || textFor(a.el,a.kind)!==a.text) {
      const replacement=Array.from(document.querySelectorAll(semantic)).slice(0,2200).map(describe).find(v=>v && v.kind===a.kind && v.text===a.text);
      if (!replacement) return null;
      a.el=replacement.el;
    }
    return measure(a.el,a.kind)?.bounds || null;
  }
  function draw(mark, b, origin) {
    const x=b.x, y=b.y, w=b.width, h=b.height, right=x+w, bottom=y+h, cx=x+w/2, cy=y+h/2;
    if (mark==='circle') {
      const rx=Math.max(10,w/2+5), ry=Math.max(8,h/2+5);
      return ['M '+(cx-rx)+' '+cy+' C '+(cx-rx)+' '+(cy-ry*1.36)+' '+(cx+rx)+' '+(cy-ry*1.28)+' '+(cx+rx)+' '+cy+' C '+(cx+rx)+' '+(cy+ry*1.34)+' '+(cx-rx)+' '+(cy+ry*1.28)+' '+(cx-rx)+' '+cy,''];
    }
    if (mark==='underline') return ['M '+x+' '+(bottom+3)+' Q '+cx+' '+(bottom+6)+' '+right+' '+(bottom+1),''];
    if (mark==='highlight') return ['M '+(x+2)+' '+(cy+1)+' Q '+cx+' '+(cy-1)+' '+(right-2)+' '+cy,''];
    if (mark==='arrow' && origin) {
      const sx=origin.x+origin.width/2, sy=origin.y+origin.height/2, dx=cx-sx, dy=cy-sy;
      const edge = (hw,hh) => Math.min(hw/Math.max(.001,Math.abs(dx)),hh/Math.max(.001,Math.abs(dy)));
      const u=edge(origin.width/2+3,origin.height/2+3), v=edge(w/2+3,h/2+3);
      const x1=sx+dx*u,y1=sy+dy*u,x2=cx-dx*v,y2=cy-dy*v;
      const length=Math.max(1,Math.hypot(x2-x1,y2-y1)), bend=Math.min(50,length*.30);
      const qx=(x1+x2)/2-(y2-y1)*bend/length, qy=(y1+y2)/2+(x2-x1)*bend/length;
      const angle=Math.atan2(y2-qy,x2-qx);
      const wing=offset=>[x2-11*Math.cos(angle+offset),y2-11*Math.sin(angle+offset)].join(' ');
      return ['M '+x1+' '+y1+' Q '+qx+' '+qy+' '+x2+' '+y2,'M '+wing(-.47)+' L '+x2+' '+y2+' L '+wing(.47)];
    }
    return ['M '+(x+13)+' '+(y-3)+' L '+(x-3)+' '+(y-3)+' L '+(x-3)+' '+(bottom+3)+' L '+(x+13)+' '+(bottom+3),''];
  }
  function placeBadge(s,b,source) {
    const {width,height}=viewport(), margin=9, gap=13;
    const w=s.badge.offsetWidth, h=s.badge.offsetHeight, cx=b.x+b.width/2, cy=b.y+b.height/2;
    const pill=s.controls.getBoundingClientRect();
    const positions=[[b.x+b.width+gap,cy-h/2],[b.x, b.y+b.height+gap],[b.x,b.y-h-gap],[b.x-w-gap,cy-h/2],[cx-w/2,margin]];
    function overlap(x,y,r) {return r?Math.max(0,Math.min(x+w,r.x+r.width)-Math.max(x,r.x))*Math.max(0,Math.min(y+h,r.y+r.height)-Math.max(y,r.y)):0;}
    const options=positions.map(([px,py],i)=>{
      const x=bounded(px,margin,Math.max(margin,width-w-margin)), y=bounded(py,margin,Math.max(margin,height-h-margin));
      return {x,y,score:overlap(x,y,b)*3+overlap(x,y,pill)*5+overlap(x,y,source)+Math.abs(px-x)+Math.abs(py-y)+i};
    }).sort((a,b)=>a.score-b.score);
    s.badge.style.transform='translate('+Math.round(options[0].x)+'px,'+Math.round(options[0].y)+'px)';
  }
  function paint(s) {
    if (session!==s || !s.steps.length) return;
    const current=s.steps[s.index], b=geometry(s.anchors.get(current.target));
    s.svg.style.visibility=s.badge.style.visibility=b?'visible':'hidden';
    s.count.title=b?'':'This step is outside the visible area. Scroll back to its target.';
    if (!b) return;
    const from=geometry(s.anchors.get(current.from));
    const [path,head]=draw(current.drawType,b,from);
    s.pen.setAttribute('d',path);s.halo.setAttribute('d',path);s.tip.setAttribute('d',head);
    s.pen.style.strokeWidth=current.drawType==='highlight'?String(Math.max(8,Math.min(30,b.height*.76))):'2.8';
    placeBadge(s,b,current.drawType==='arrow'?from:null);
  }
  function step(s,n) {
    if (n<0 || n>=s.steps.length || session!==s) return;
    s.index=n;
    const item=s.steps[n];
    const anchor=s.anchors.get(item.target);
    if (!geometry(anchor) && anchor?.el.isConnected && textFor(anchor.el,anchor.kind)===anchor.text) anchor.el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    s.stage.className='stage '+item.drawType;
    s.stage.style.setProperty('--ink',item.color);
    s.label.textContent=item.label;
    s.copy.textContent=item.explanation;
    s.prev.disabled=n===0;
    s.next.disabled=n===s.steps.length-1;
    s.count.textContent='Step '+(n+1)+'/'+s.steps.length;
    s.controls.title=s.source;
    paint(s);
    s.stage.classList.remove('trace');
    void s.stage.getBoundingClientRect();
    s.stage.classList.add('trace');
  }
  function show(token,steps,source) {
    const s=session;
    if (s?.token!==token || !steps.length) return false;
    mount(s);
    s.steps=steps;s.source=source;
    step(s,0);
    return true;
  }
  function whenCleared(token) {
    if (session?.token!==token) return Promise.resolve();
    return new Promise(resolve=>session.cleanup.push(()=>resolve()));
  }
  const api={collect,busy,show,clear,whenCleared,active:token=>session?.token===token,
    aligned:(token,old)=>session?.token===token && old.width===innerWidth && old.height===innerHeight && old.targets.every(t=>{
      const b=geometry(session.anchors.get(t.id));
      return b && ['x','y','width','height'].every(k=>Math.abs(b[k]-t.bounds[k])<=2);
    })};
  globalThis.__deepsearchVisualTutor=api;
  return api;
}
module.exports = {installVisualPage};
