const { ipcRenderer, webUtils } = require('electron');

// A bounded prose check in the isolated guest. Only the page URL and a boolean leave it.
function hasReaderContent(doc) {
  const paragraphs = doc.getElementsByTagName('p');
  const counts = new Map();
  const excluded = 'nav,aside,footer,form,dialog,[hidden],[aria-hidden="true"],[role="navigation"],[role="complementary"],[contenteditable="true"]';
  for (let i = 0; i < Math.min(paragraphs.length, 100); i++) {
    const p = paragraphs[i];
    if (p.closest(excluded) || !p.checkVisibility({visibilityProperty: true, opacityProperty: true})) continue;
    const length = p.textContent.trim().length;
    if (length < 48) continue;
    const links = p.getElementsByTagName('a');
    if (links.length > 24) continue;
    let linked = 0;
    for (let j = 0; j < links.length && linked < length / 2; j++) linked += links[j].textContent.length;
    if (linked >= length / 2) continue;
    const article = p.closest('article,[itemprop~="articleBody"]');
    const container = article || p.closest('main,[role="main"]') || p.parentElement;
    if (!container) continue;
    const total = (counts.get(container) || 0) + Math.min(length, 1000);
    counts.set(container, total);
    if (article && (total >= 220 || article.querySelector('h1'))) return true;
    if (total >= 320 && doc.querySelector('h1')) return true;
  }
  return false;
}

function watchReader(emit) {
  let visible = true, observer, timer, lastURL, lastResult;
  const report = () => {
    timer = undefined;
    const available = hasReaderContent(document);
    if (location.href === lastURL && available === lastResult) return;
    lastURL = location.href;
    lastResult = available;
    emit('reader-availability', {url: lastURL, available});
  };
  const schedule = () => {
    if (observer && timer === undefined) timer = setTimeout(report, 450);
  };
  function stop() {
    clearTimeout(timer);
    timer = undefined;
    observer?.disconnect();
    observer = undefined;
  }
  function observe() {
    if (!visible || document.hidden || !document.body) { stop(); return; }
    if (observer) return;
    observer = new MutationObserver(records => {
      if (timer !== undefined) return;
      const relevant = node => node.nodeType === 1 && (node.matches('p,h1') || node.querySelector('p,h1'));
      for (const record of records) {
        const el = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        if (el?.closest('p,h1') || (record.type === 'attributes' && relevant(el)) ||
            Array.from(record.addedNodes).some(relevant) || Array.from(record.removedNodes).some(relevant)) {
          schedule(); break;
        }
      }
    });
    observer.observe(document.documentElement, {childList:true, subtree:true, characterData:true, attributeFilter:['hidden','aria-hidden']});
    report();
  }
  ipcRenderer.on('reader-visibility', (_event, shown) => {
    visible = shown === true;
    if (visible && observer) { lastURL = undefined; schedule(); }
    else observe();
  });
  document.addEventListener('visibilitychange', observe);
  window.addEventListener('pageshow', observe);
  window.addEventListener('pagehide', stop);
  window.navigation?.addEventListener('currententrychange', schedule);
  if (document.body) observe();
  else window.addEventListener('DOMContentLoaded', observe, {once: true});
}

// Only the shell draws the button. The page keeps its own click and link behavior.
function watchImageCopy(emit) {
  let current, timer, serial = 0;
  function reset() {
    if (!current) return;
    clearTimeout(timer);
    if (current.token) emit('image-hover', null);
    current = undefined;
  }
  function stillMatches(hit) {
    const {image, source, x, y} = hit;
    if (document.hidden || !image.isConnected || !image.complete || !image.naturalWidth ||
        (image.currentSrc || image.src) !== source) return false;
    let node = document.elementFromPoint(x,y);
    while (node?.shadowRoot) {
      const child = node.shadowRoot.elementFromPoint(x,y);
      if (!child || child === node) break;
      node = child;
    }
    return node === image;
  }
  function show() {
    if (!current || !stillMatches(current) || !innerWidth || !innerHeight) return reset();
    const rect = current.image.getBoundingClientRect();
    const left = Math.max(0,rect.left), top = Math.max(0,rect.top);
    const right = Math.min(innerWidth,rect.right), bottom = Math.min(innerHeight,rect.bottom);
    if (right-left < 44 || bottom-top < 44) return reset();
    current.token = performance.timeOrigin + '-' + (++serial);
    emit('image-hover', {token:current.token, left:left/innerWidth, top:top/innerHeight,
      right:right/innerWidth, bottom:bottom/innerHeight});
  }
  window.addEventListener('pointermove', event => {
    if (!event.isTrusted) return;
    if (event.buttons || event.pointerType !== 'mouse' || event.altKey || event.ctrlKey ||
        event.metaKey || event.shiftKey) return reset();
    const image = event.composedPath()[0];
    if (!(image instanceof HTMLImageElement) || !image.complete || !image.naturalWidth) return reset();
    const source = image.currentSrc || image.src;
    const x = event.clientX, y = event.clientY;
    if (current?.image === image && current.source === source && !current.exited) {
      current.x = x;
      current.y = y;
      return;
    }
    reset();
    current = {image, source, x, y};
    timer = setTimeout(show, 200);
  }, {capture:true, passive:true});
  window.addEventListener('pointerout', event => {
    if (!event.isTrusted || !current) return;
    if (!current.token || event.relatedTarget) return reset();
    // Entering a shell control leaves the guest. Retain the hit until a
    // different target is hovered, so moving to the button can complete.
    current.exited = true;
    emit('image-exit', current.token);
  }, true);
  for (const type of ['scroll','resize','pointerdown','pointercancel','pagehide','dragstart']) {
    window.addEventListener(type, reset, {capture:true, passive:true});
  }
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' || event.key === 'Alt') reset();
  }, true);
  document.addEventListener('visibilitychange', reset);
  ipcRenderer.on('copy-hovered-image', async (_event, token) => {
    const hit = current;
    if (!hit?.token || hit.token !== token) return;
    let ok = false;
    try {
      if (stillMatches(hit)) ok = await ipcRenderer.invoke('copy-guest-image', hit.x, hit.y);
    } catch { /* A detached tab cannot copy. */ }
    if (hit === current) emit('image-copy-result', {token,ok});
  });
}

// Keep a scroll checkpoint for the tab even when it closes in the foreground.
function watchTabScroll(emit) {
  let frame=0, pending, retry
  function report() {
    frame=0
    if(!pending)emit('page-scroll',{url:location.href,x:window.scrollX,y:window.scrollY})
  }
  function stop() {
    if(!pending)return
    clearTimeout(retry);pending=null
    report()
  }
  window.addEventListener('scroll',()=>{
    if(!frame)frame=requestAnimationFrame(report)
  },{passive:true})
  for(const type of ['wheel','touchstart','pointerdown','keydown','pagehide'])
    window.addEventListener(type,stop,{capture:true,passive:true})
  ipcRenderer.on('restore-tab-scroll',(_event,pos)=>{
    if(!pos || pos.url!==location.href || !Number.isFinite(pos.x) || !Number.isFinite(pos.y))return
    clearTimeout(retry)
    pending=pos
    let attempts=0
    function apply(){
      if(!pending||location.href!==pos.url)return stop()
      window.scrollTo({left:pos.x,top:pos.y,behavior:'instant'})
      if((Math.abs(window.scrollY-pos.y)<1 && Math.abs(window.scrollX-pos.x)<1)||++attempts>=25)return stop()
      retry=setTimeout(apply,100)
    }
    apply()
  })
}

// Hit-test only the two narrow footprints in the guest's own viewport. A
// full-width paragraph can have a large empty margin, so use its line boxes.
function railHitsContent(doc,region,width,height) {
  if(!region)return false;
  const x0=region.left*width,x1=region.right*width,y0=region.top*height,y1=region.bottom*height;
  if(!(x1>x0&&y1>y0))return false;
  const controls='img,video,a[href],button,input,textarea,select,summary,iframe,canvas,audio[controls],[contenteditable="true"],[role="button"],[role="link"],[role="slider"],[role="textbox"],[role="checkbox"]';
  const seen=new Set();
  const range=doc.createRange();
  const cols=Math.min(48,1+Math.ceil((x1-x0)/10)),rows=Math.min(96,1+Math.ceil((y1-y0)/10));
  const sample=(lo,hi,i,n)=>hi-lo<2?(lo+hi)/2:lo+1+i*(hi-lo-2)/(n-1);
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const x=sample(x0,x1,i,cols),y=sample(y0,y1,j,rows);
    let el=doc.elementFromPoint(x,y);
    for(let depth=0;depth<4&&el?.shadowRoot;depth++){
      const child=el.shadowRoot.elementFromPoint(x,y);
      if(!child||child===el)break;
      el=child;
    }
    if(!el||seen.has(el))continue;
    seen.add(el);
    if(!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;
    if(el.closest(controls))return true;
    // Avoid traversing whole subtrees (or large feeds) at every point.
    const nodes=el.childNodes;
    for(let n=0;n<Math.min(nodes.length,64);n++){
      const text=nodes[n];
      if(text.nodeType!==3||!text.length||!text.data.trim())continue;
      range.selectNodeContents(text);
      for(const box of range.getClientRects()){
        if(box.bottom<=y0||box.top>=y1||box.right<=x0||box.left>=x1||!box.width)continue;
        const hit=doc.elementFromPoint((Math.max(x0,box.left)+Math.min(x1,box.right))/2,
          (Math.max(y0,box.top)+Math.min(y1,box.bottom))/2);
        if(hit===el||hit===el.getRootNode().host)return true;
      }
    }
  }
  return false;
}

function watchRailOverlap(emit){
  let regions,timer,observer,previous,last=-Infinity;
  function inspect(){
    timer=undefined;
    if(!regions||document.hidden)return;
    last=performance.now();
    const left=railHitsContent(document,regions.left,window.innerWidth,window.innerHeight);
    const right=railHitsContent(document,regions.right,window.innerWidth,window.innerHeight);
    const top=regions.top?railHitsContent(document,regions.top,window.innerWidth,window.innerHeight):undefined;
    if(previous?.left===left&&previous.right===right&&previous.top===top)return;
    previous=top===undefined?{left,right}:{left,right,top};
    emit('rail-overlap',previous);
  }
  function schedule(){
    if(!regions||document.hidden||timer!==undefined)return;
    timer=setTimeout(inspect,Math.max(0,Math.ceil(120-(performance.now()-last))));
  }
  ipcRenderer.on('rail-regions',(_event,boxes)=>{
    regions=boxes?.left||boxes?.right||boxes?.top?boxes:null;
    if(!regions){
      clearTimeout(timer);timer=undefined;previous=undefined;
      observer?.disconnect();observer=undefined;
      return;
    }
    if(!observer){
      observer=new MutationObserver(schedule);
      observer.observe(document,{subtree:true,childList:true,characterData:true});
    }
    schedule();
  });
  for(const type of ['load','scroll','resize','pageshow','visibilitychange'])
    window.addEventListener(type,schedule,{capture:true,passive:true});
}

// Runs only in the isolated world of the main frame of a guest. No APIs are exported to pages.
if (process.isMainFrame) {
  const emit = (channel, value) => ipcRenderer.sendToHost(channel, value);
  watchTabScroll(emit)
  watchRailOverlap(emit)
  watchReader(emit);
  watchImageCopy(emit);
  let position = null;
  let link = null;
  let atEdge = false;
  let swipeAt = -Infinity;
  let wheelTotal = 0;
  let wheelAt = -Infinity;

  // MediaStream players and muted videos do not always raise Chromium's audible event.
  const playing = new Set();
  const reportMedia = event => {
    const player = event.target;
    if (!(player instanceof HTMLMediaElement)) return;
    if (event.type === 'playing') playing.add(player);
    else playing.delete(player);
    for (const item of playing) if (item.paused || item.ended) playing.delete(item);
    ipcRenderer.send('guest-media-update',playing.size > 0);
  };
  for (const kind of ['playing','pause','ended','emptied']) document.addEventListener(kind, reportMedia, true);
  function dismissPeek() {
    if (link) emit('link-peek', null);
    link = null;
  }
  function reportLink(anchor) {
    if (!position || !anchor || !/^https?:$/.test(anchor.protocol)) { dismissPeek(); return; }
    if (anchor === link) return;
    link = anchor;
    emit('link-peek', { url: anchor.href, label: (anchor.innerText || anchor.title || '').trim().slice(0, 160), x: position.x, y: position.y });
  }
  window.addEventListener('pointermove', event => {
    if (!event.isTrusted) return;
    const now = performance.now();
    const speed = position ? Math.max(0, (event.clientY - position.y) / Math.max(1, now - position.t)) : 0;
    position = { x: event.clientX, y: event.clientY, t: now };
    const bottom = position.y >= innerHeight - 4;
    if (bottom && !atEdge) emit('ghost-edge', { gesture: 'edge', velocity: Math.min(4, speed) });
    atEdge = bottom;
    if (!event.altKey) { dismissPeek(); return; }
    reportLink(event.composedPath().find(node => node instanceof HTMLAnchorElement));
  }, { capture: true, passive: true });
  window.addEventListener('dragover', event => {
    if (event.isTrusted && event.dataTransfer?.types.includes('Files')) event.preventDefault();
  });
  window.addEventListener('drop', event => {
    if (!event.isTrusted) return;
    const paths = Array.from(event.dataTransfer?.files || []).map(file=>webUtils.getPathForFile(file)).filter(file=>/\.(?:html?|xhtml)$/i.test(file));
    if (paths.length) {
      event.preventDefault();
      for (const file of paths) ipcRenderer.send('open-dropped-html',file);
    }
  }, true);
  window.addEventListener('click', event=>{
    if(!event.isTrusted||!event.altKey||event.metaKey||event.ctrlKey||event.shiftKey||event.button!==0)return;
    const anchor=event.composedPath().find(node=>node instanceof Element && node.matches('a[href],area[href],a[xlink\\:href]'));
    if(!anchor)return;let url;
    try{url=new URL(anchor.getAttribute('href')||anchor.getAttribute('xlink:href'),anchor.baseURI)}catch{return;}
    if(!/^https?:$/.test(url.protocol)||url.username||url.password)return;
    event.preventDefault();event.stopImmediatePropagation();ipcRenderer.send('guest-glance-link',url.href);
  },true);
  function openLinkedTab(event) {
    if (!event.isTrusted || event.defaultPrevented || event.altKey) return;
    const anchor = event.composedPath().find(node => node instanceof HTMLAnchorElement);
    if (!anchor || anchor.hasAttribute('download') || !/^https?:$/.test(anchor.protocol)) return;
    const separate = event.button === 1 || (event.button === 0 && (event.metaKey || event.ctrlKey || event.shiftKey || anchor.target.toLowerCase() === '_blank'));
    if (!separate) return;
    event.preventDefault();
    ipcRenderer.send('open-linked-tab', anchor.href);
  }
  window.addEventListener('click', openLinkedTab);
  window.addEventListener('auxclick', openLinkedTab);
  window.addEventListener('keyup', event => { if (event.key === 'Alt') dismissPeek(); }, true);
  window.addEventListener('keydown', event => {
    if (!event.isTrusted || !position || event.key !== 'Alt' || event.repeat) return;
    reportLink(document.elementFromPoint(position.x, position.y)?.closest('a[href]'));
  }, true);
  window.addEventListener('pointerout', event => {
    if (!event.relatedTarget) { atEdge = false; position = null; dismissPeek(); }
  }, true);
  window.addEventListener('blur', dismissPeek);
  window.addEventListener('scroll', dismissPeek, { capture: true, passive: true });
  window.addEventListener('pointerdown', event => { if (event.isTrusted) emit('guest-mouse-focus', null); }, { capture: true, passive: true });
  window.addEventListener('wheel', event => {
    if (!event.isTrusted || event.ctrlKey || event.deltaMode !== 0 || event.clientY < innerHeight - 70 || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const now = performance.now();
    if (now - wheelAt > 160 || Math.sign(event.deltaY) !== Math.sign(wheelTotal)) wheelTotal = 0;
    wheelAt = now;
    wheelTotal += event.deltaY;
    if (Math.abs(wheelTotal) >= 48 && now - swipeAt > 700) {
      emit('ghost-edge', { gesture: 'swipe', velocity: Math.min(3, Math.abs(event.deltaY) / 16) });
      swipeAt = now;
      wheelTotal = 0;
    }
  }, { capture: true, passive: true });

  // Prefer site-authored theme color, then the most frequent chromatic surface in the viewport.
  function sampleTint() {
    const theme = Array.from(document.querySelectorAll('meta[name="theme-color" i]')).find(element =>
      (!element.media || matchMedia(element.media).matches) && CSS.supports('color', element.content));
    if (theme) {
      const ctx = document.createElement('canvas').getContext('2d');
      if (ctx) { ctx.fillStyle = theme.content; emit('page-tint', ctx.fillStyle); return; }
    }
    const palette = new Map();
    for (const y of [.06, .25, .55, .82]) {
      for (const x of [.12, .36, .64, .88]) {
        for (let node = document.elementFromPoint(innerWidth*x, innerHeight*y); node; node = node.parentElement) {
          const color = getComputedStyle(node).backgroundColor;
          const parts = color.match(/[\d.]+/g)?.map(Number);
          if (!parts || parts.length < 3 || (parts[3] ?? 1) < .65) continue;
          const [r,g,b] = parts;
          const chroma = Math.max(r,g,b) - Math.min(r,g,b);
          const weight = chroma > 28 ? 6 : 1;
          palette.set(color, (palette.get(color) || 0) + weight);
          break;
        }
      }
    }
    let best = '', votes = -1;
    for (const [color, score] of palette) if (score > votes) { votes = score; best = color; }
    emit('page-tint', best || '#87948c');
  }
  window.addEventListener('DOMContentLoaded', () => {
    sampleTint();
    const head = document.head;
    if (!head) return;
    let timer;
    const observer = new MutationObserver(events => {
      if (events.some(event => event.target instanceof HTMLMetaElement || Array.from(event.addedNodes).some(node => node instanceof HTMLMetaElement))) {
        clearTimeout(timer);
        timer = setTimeout(sampleTint, 160);
      }
    });
    observer.observe(head, { subtree: true, childList: true, attributes: true, attributeFilter: ['content', 'media'] });
  }, { once: true });
  window.addEventListener('load', sampleTint, { once: true });
}

// This handler lives in the guest preload’s isolated world. Nothing is exported to the page.
let loginField=null, fieldSerial=0, menuActive=false;
if(process.isMainFrame){
  const edited=new WeakSet();
  function identity(input){return input instanceof HTMLInputElement && (input.type==='email'||input.autocomplete.split(/\s+/).includes('username'))}
  function clearField(){
    if(loginField)ipcRenderer.sendToHost('login-anchor',null);
    loginField=null;menuActive=false;
  }
  document.addEventListener('focusin',event=>{
    clearField();
    const input=event.target;
    if(!(input instanceof HTMLInputElement) || input.disabled || input.readOnly || (!identity(input)&&input.type!=='password') ||
      /(?:^|\s)(new-password|one-time-code)(?:\s|$)/.test(input.autocomplete))return;
    const rect=input.getBoundingClientRect();
    if(rect.width<3 || rect.height<3 || rect.bottom<0 || rect.top>innerHeight)return;
    loginField=input;
    ipcRenderer.sendToHost('login-anchor',{token:++fieldSerial,origin:location.origin,x:rect.left/innerWidth,
      top:rect.top/innerHeight,bottom:rect.bottom/innerHeight});
  },true);
  document.addEventListener('focusout',event=>{if(event.target===loginField && event.relatedTarget)clearField()},true);
  window.addEventListener('scroll',clearField,{capture:true,passive:true});
  window.addEventListener('resize',clearField);
  window.addEventListener('pagehide',clearField);
  document.addEventListener('pointerdown',event=>{if(event.target!==loginField)clearField()},true);
  ipcRenderer.on('login-menu-state',(_,token,open)=>{if(token===fieldSerial)menuActive=open});
  document.addEventListener('keydown',event=>{
    if(!event.isTrusted || !menuActive || event.target!==loginField || event.isComposing || event.metaKey || event.ctrlKey || event.altKey)return;
    if(!['ArrowDown','ArrowUp','Escape','Enter'].includes(event.key))return;
    if(event.key==='Enter'&&!keyboardChoice)return;
    event.preventDefault();event.stopImmediatePropagation();
    keyboardChoice=event.key!=='Escape';
    ipcRenderer.sendToHost('login-key',{token:fieldSerial,key:event.key});
  },true);
  let keyboardChoice=false;
  document.addEventListener('focusin',()=>{keyboardChoice=false},true);
  document.addEventListener('input',event=>{if(event.isTrusted && event.target instanceof HTMLInputElement)edited.add(event.target)},true);
  document.addEventListener('submit',event=>{
    if(!event.isTrusted || !(event.target instanceof HTMLFormElement))return;
    const form=event.target;
    if(new URL(form.action,document.baseURI).origin!==location.origin ||
       (event.submitter?.hasAttribute('formaction') && new URL(event.submitter.formAction,document.baseURI).origin!==location.origin))return;
    const fields=Array.from(form.elements).filter(el=>el instanceof HTMLInputElement && !el.disabled && el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));
    const passwords=fields.filter(el=>el.type==='password');
    if(passwords.length!==1 || !edited.has(passwords[0]) || /new-password|one-time-code/.test(passwords[0].autocomplete))return;
    const name=fields.find(identity) || fields.find(el=>el.type==='text'&&/user|email|login/i.test(el.name+' '+el.id)) || fields.find(el=>el.type==='text');
    if(name?.value.trim() && passwords[0].value)ipcRenderer.send('inline-submitted',{username:name.value.trim(),password:passwords[0].value});
  },true);

  if(process.platform==='darwin'){
    let last=0, dx=0, consumed=false;
    window.addEventListener('wheel',event=>{
      if(!event.isTrusted || event.ctrlKey || event.shiftKey || event.deltaMode!==0)return;
      const now=performance.now();
      if(now-last>220){dx=0;consumed=false}
      last=now;
      if(consumed)return;
      if(!event.deltaX || Math.abs(event.deltaX)<Math.abs(event.deltaY)*1.6){dx=0;return}
      if(dx===0){
        // Leave horizontal galleries, editors and explicitly contained scroll regions to the site.
        if(event.composedPath().some(el=>el instanceof Element && (el.scrollWidth>el.clientWidth+2 &&
          (el===document.scrollingElement || /auto|scroll/.test(getComputedStyle(el).overflowX)) ||
          /contain|none/.test(getComputedStyle(el).overscrollBehaviorX)))){consumed=true;return}
      }
      if(Math.sign(dx)!==Math.sign(event.deltaX))dx=0;
      dx+=event.deltaX;
      if(Math.abs(dx)>=85){consumed=true;ipcRenderer.sendToHost('history-swipe',dx<0?'back':'forward')}
    },{passive:true});
  }
}

function fillLogin(origin, username, password, fieldToken) {
  if (location.origin !== origin || window !== window.top) return 'wrong-site';
  const visible = input => input.isConnected && !input.disabled && !input.readOnly &&
    input.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}) &&
    input.getBoundingClientRect().width > 2 && input.getBoundingClientRect().height > 2;
  const all = Array.from(document.querySelectorAll('input'));
  const anchored = fieldToken!==undefined;
  if(anchored && (!loginField || fieldSerial!==fieldToken || !visible(loginField)))return 'no-form';
  const inputs = all.filter(input=>visible(input) && (!anchored || input.form===loginField.form));
  const token = (input, value) => input.autocomplete.split(/\s+/).includes(value);
  const eligible = input => input.type === 'password' && !token(input,'new-password') && !token(input,'one-time-code');
  const fields = inputs.filter(eligible);
  const field = fields.find(input => input === (anchored ? loginField : document.activeElement)) ||
    fields.find(input => input.form && input.form === document.activeElement?.form && token(input,'current-password')) ||
    fields.find(input => token(input,'current-password')) ||
    fields.find(input => !inputs.some(other => other.form === input.form && other !== input && other.type === 'password'));
  const identity = input => ['text','email','tel'].includes(input.type) && !token(input,'one-time-code');
  const candidates = inputs.filter(input => identity(input) && (field ? input.form === field.form :
    (token(input,'username') || (anchored && input.type==='email')) && !all.some(other => other.form === input.form && other.type === 'password')));
  const name = (anchored && candidates.includes(loginField) ? loginField : undefined) || candidates.find(input => token(input,'username')) ||
    candidates.find(input => input.type === 'email' || /user|login|email/i.test(input.name + ' ' + input.id)) ||
    (field && candidates.filter(input => input.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1));
  if (!field && (!name || candidates.length !== 1)) return 'no-form';
  function safeTarget(value) {
    try { return new URL(value, document.baseURI).origin === origin; } catch { return false; }
  }
  const form = (field || name).form;
  const safeForm = () => !form || (safeTarget(form.action) &&
    !Array.from(form.elements).some(el => el.hasAttribute('formaction') && !safeTarget(el.formAction)));
  if (!safeForm()) return 'wrong-site';
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  function set(input, value) {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (name) set(name, username);
  if (!field) return 'username-filled';
  if (!visible(field) || !eligible(field) || field.form !== form || location.origin !== origin || !safeForm()) return 'no-form';
  set(field, password);
  return 'filled';
}

if (process.isMainFrame) {
  ipcRenderer.on('fill-login', (_event, request) => {
    let result = 'no-form';
    try { result = fillLogin(request.origin, request.username, request.password, request.fieldToken); } catch { /* Page was replaced. */ }
    ipcRenderer.send('fill-login-result', request.ticket, result);
  });
}
