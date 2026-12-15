const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript')
const {EventEmitter}=require('node:events')
require.extensions['.ts']=require.extensions['.tsx']=(m,file)=>m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}
}).outputText,file)
require.extensions['.css']=()=>{}
const {newTab,removeTab,restoreClosed,saveSession,restoreSession,assignGroup,updateGroup,readTabGroup,groupColors}=require('../src/session.ts')
const {recentTabs}=require('../src/recentTabs.ts')
const {railTimer,edgeAt}=require('../src/railPeek.ts')
const {projectRail}=require('../src/railOverlap.ts')
const {bindKeyboard}=require('../electron/shortcuts.cjs')
const storage=()=>{const values=new Map();return {getItem:key=>values.get(key)??null,setItem:(key,val)=>values.set(key,val),values}}
const profile={id:'study',guest:false}
const group={id:'g1',name:'Classes',color:'Emerald',collapsed:false}
const tab=i=>({...newTab('Work','https://example.org/'+i),title:'Page '+i,favicon:'https://example.org/icon.png'})
const state=(...tabs)=>({workspace:'Work',selected:{Work:tabs[0].id},splits:{},tabs})

test('recent tabs keep 15 per profile in LIFO order across restarts, including icon and scroll',()=>{
  const db=storage(),a=recentTabs(profile,db),b=recentTabs({...profile,id:'home'},db)
  for(let i=0;i<18;i++){
    const t=tab(i)
    a.push({tab:t,index:i,bookmarks:[[t.id+':',{scroll:{x:2,y:600,url:t.url}}]],trail:'private trail'})
  }
  assert.equal(b.count(),0)
  assert.equal(a.count(),15)
  assert.ok(![...db.values.values()][0].includes('private trail'))
  const reopened=recentTabs(profile,db)
  for(let i=17;i>=3;i--){
    const next=reopened.pop()
    assert.equal(next.index,i)
    assert.equal(next.tab.title,'Page '+i)
    assert.equal(next.tab.favicon,tab(i).favicon)
    assert.deepEqual(next.bookmarks[0][1].scroll,{x:2,y:600,url:tab(i).url})
  }
  assert.equal(a.count(),0)
})
test('guest has memory only, transient URLs stay off disk, clearing history clears closed tabs',()=>{
  const db=storage(),guest=recentTabs({...profile,guest:true},db)
  guest.push({tab:tab(1),index:0,bookmarks:[]})
  assert.equal(guest.count(),1)
  assert.equal(db.values.size,0)
  const a=recentTabs(profile,db)
  a.push({tab:{...tab(2),url:'blob:https://example.org/transient'},index:0,bookmarks:[]})
  assert.ok(![...db.values.values()][0].includes('transient'))
  a.push({tab:tab(3),index:1,bookmarks:[]})
  a.clear(0,Infinity)
  assert.equal(a.pop(),undefined)
})
test('restore replaces only an untouched last-tab placeholder',()=>{
  const t=tab(1),blank=newTab('Work'),closed={tab:t,index:0,placeholder:blank.id}
  const s=removeTab(state(t),t.id,blank)
  assert.deepEqual(restoreClosed(s,closed).tabs.map(t=>t.id),[t.id])
  assert.equal(restoreClosed(state({...blank,url:tab(2).url}),closed).tabs.length,2)
})
test('restoring the secondary tab keeps its workspace index and Split View',()=>{
  const a=tab(1),b=tab(2),c=tab(3),other=newTab('Study')
  const s=state(a,other,b,c)
  s.splits.Work=b.id
  const result=restoreClosed(removeTab(s,b.id),{tab:b,index:1,partner:a.id,secondary:true})
  assert.deepEqual(result.tabs.map(t=>t.id),[a.id,other.id,b.id,c.id])
  assert.equal(result.selected.Work,a.id)
  assert.equal(result.splits.Work,b.id)
})
test('group membership is contiguous, persists with collapse state and expands on reopen',()=>{
  const a=tab(1),b=tab(2),c=tab(3)
  const s=updateGroup(assignGroup(assignGroup(state(a,b,c),a.id,group),c.id,group),{...group,collapsed:true})
  global.window={};global.localStorage=storage()
  try{
    saveSession(s)
    const loaded=restoreSession()
    assert.deepEqual(loaded.tabs.map(t=>t.id),[a.id,c.id,b.id])
    assert.equal(loaded.tabs[1].group.collapsed,true)
    const restored=restoreClosed(removeTab(loaded,c.id),{tab:loaded.tabs[1],index:1})
    assert.deepEqual(restored.tabs.map(t=>t.group?.collapsed),[false,false,undefined])
    assert.equal(assignGroup(restored,c.id).tabs.find(t=>t.id===c.id).group,undefined)
  }finally{delete global.window;delete global.localStorage}
})
test('group colors and names are validated',()=>{
  assert.deepEqual(Object.keys(groupColors),['Blue','Emerald','Amber','Rose','Violet'])
  for(const invalid of [{id:'../'},{name:' '},{color:'toString'},{color:'red'}])
    assert.equal(readTabGroup({...group,...invalid}),undefined)
})
test('collapsed header and top-right pin toggle render accessible states',()=>{
  const {renderToStaticMarkup}=require('react-dom/server'),{createElement:h}=require('react')
  const spine=require('../src/TabSpine.tsx').default,pin=require('../src/PinChrome.tsx').default
  const t={...tab(2),group:{...group,collapsed:true}}
  const markup=renderToStaticMarkup(h(spine,{tabs:[t],selected:t.id,splitIds:[],canReopen:()=>true,peek:false}))
  assert.match(markup,/aria-expanded="false" aria-label="Classes, 1 tab"/)
  assert.match(markup,/group-fold" inert/)
  assert.match(renderToStaticMarkup(h(pin,{pinned:true})),/Auto-hide Chrome/)
  assert.match(renderToStaticMarkup(h(pin,{pinned:false})),/Pin Chrome/)
})
test('horizontal glass keeps site tints, group controls and labelled tab actions',()=>{
  const {renderToStaticMarkup}=require('react-dom/server'),{createElement:h}=require('react')
  const spine=require('../src/TabSpine.tsx').default
  const tabs=[1,2,3,4,5].map(tab)
  tabs[0].group={...group,name:'Study',color:'Rose'}
  tabs[4].tint='#4488cc'
  tabs[4].playing=true
  const render=horizontal=>renderToStaticMarkup(h(spine,{tabs,horizontal,selected:tabs[4].id,splitIds:[],peek:false}))
  const colors=markup=>Array.from(markup.matchAll(/--tab-color:([^";]+)/g),m=>m[1])
  const markup=render(true)
  assert.deepEqual(colors(markup),['#ff749f','#9490ff','#43d6a2','#dde5f1','#4488cc'])
  assert.match(markup,/aria-expanded="true" aria-label="Study, 1 tab"/)
  assert.ok(markup.indexOf('Study, 1 tab')<markup.indexOf('Switch to Page 1'))
  assert.ok(markup.indexOf('Close Page 5')<markup.indexOf('class="spine-new"'))
  for(const label of ['spine-color','spine-logo','spine-name','spine-close'])assert.equal(markup.split('class="'+label+'"').length-1,5)
  assert.equal(markup.split('aria-current="page"').length-1,1)
  assert.match(markup,/aria-label="Mute tab"/)
  const vertical=render(false)
  assert.match(colors(vertical)[0],/^hsl/)
  assert.equal(colors(vertical)[4],'#4488cc')
  assert.doesNotMatch(vertical,/class="spine-name"/)
})
test('physical Option keys and Command or Control shortcuts dispatch once',()=>{
  for(const mac of [true,false]){
    const guest=new EventEmitter(),sent=[]
    bindKeyboard(guest,x=>sent.push(x),mac)
    const key=input=>guest.emit('before-input-event',{preventDefault(){}},{type:'keyDown',...input})
    key({key:'T',meta:mac,control:!mac,shift:true})
    key({key:'t',meta:mac,control:!mac})
    key({key:'¡',alt:true,code:'Digit1'})
    key({key:'ª',alt:true,code:'Digit9'})
    key({key:'«',alt:true,code:'Backslash'})
    key({key:'«',alt:true,code:'Backslash',isAutoRepeat:true})
    assert.deepEqual(sent,['reopen-tab','new-tab','tab-number-1','tab-number-9','pin-chrome'])
  }
})
test('16px edges, 350ms leave delay, re-entry cancellation and shortcut reveal',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const log=[],timer=railTimer((side,value)=>log.push([side,value]))
  assert.deepEqual([-1,16,17,983,984,1001].map(x=>edgeAt(x,1000)),[null,'left',null,null,'right',null])
  timer.point('left');timer.point(null);t.mock.timers.tick(349)
  timer.point('left');t.mock.timers.tick(10)
  assert.deepEqual(log,[['left',true]])
  timer.point(null);t.mock.timers.tick(200);timer.point(null);t.mock.timers.tick(150)
  timer.flash();t.mock.timers.tick(350)
  assert.deepEqual(log.slice(1),[['left',false],['right',true],['right',false]])
  timer.dispose()
})
test('guest mouse tracking uses window edges, never split seams',()=>{
  const src=fs.readFileSync(require.resolve('../electron/main.cjs'),'utf8')
  const guest=new EventEmitter(),sent=[]
  const win={isDestroyed:()=>false,getContentBounds:()=>({x:100,width:1000})}
  vm.runInNewContext(src.slice(src.indexOf('function watchSideEdges'),src.indexOf('function configureGuests'))+
    '\nwatchSideEdges(guest,host,send)',{guest,host:win,send:x=>sent.push(x),BrowserWindow:{fromWebContents:()=>win}})
  for(const globalX of [116,115,600,601,1084])guest.emit('before-mouse-event',{}, {type:'mouseMove',globalX})
  assert.deepEqual(sent,['rail-left','rail-off','rail-right'])
})
test('split projection clips each resting footprint and scales with guest zoom',()=>{
  const dock={left:10,right:54,top:90,bottom:350},rail={left:952,right:988,top:150,bottom:310}
  const a={left:0,right:500,top:100,bottom:600},b={...a,left:500,right:1000}
  assert.deepEqual(projectRail(dock,a),{left:.02,right:.108,top:0,bottom:.5})
  assert.equal(projectRail(dock,b),undefined)
  assert.equal(projectRail(rail,a),undefined)
  assert.deepEqual(projectRail(rail,b),{left:.904,right:.976,top:.1,bottom:.42})
})

function fixture(t){
  const handlers={},events=[],controls={},listeners={}
  const source=fs.readFileSync(require.resolve('../electron/guest.cjs'),'utf8')
  const win={innerWidth:1000,innerHeight:500,addEventListener(type,fn){const prev=listeners[type];listeners[type]=()=>{prev?.();fn()}}}
  const doc={hidden:false,createRange:()=>({selectNodeContents(){},getClientRects:()=>doc.lines}),
    lines:[],elementFromPoint:x=>x<500?doc.left:doc.right}
  const context={process:{isMainFrame:false},require:()=>({ipcRenderer:{on:(k,fn)=>handlers[k]=fn}}),
    window:win,document:doc,location:{href:'https://example.org/'},emit:(channel,p)=>{if(channel!=="page-scroll"||win.scrollX!==undefined)events.push({channel,...p})},
    MutationObserver:class{constructor(fn){controls.refresh=fn}observe(){}disconnect(){delete controls.refresh}},
    performance:{now:()=>Date.now()},setTimeout,clearTimeout,requestAnimationFrame:fn=>setTimeout(fn,1)}
  vm.runInNewContext(source+'\nwatchRailOverlap(emit);watchTabScroll(emit)',context)
  const region={left:.01,right:.054,top:.1,bottom:.8}
  const regions={left:region,right:{...region,left:.95,right:.99}}
  const start=()=>handlers['rail-regions']({},regions)
  const probe=()=>context.railHitsContent(doc,region,win.innerWidth,win.innerHeight)
  const element=(tag,visible=true,text='')=>({checkVisibility:()=>visible,
    closest:selector=>selector.split(',').includes(tag),childNodes:[{nodeType:3,length:text.length,data:text}]})
  return {doc,win,handlers,events,controls,listeners,start,probe,element}
}
test('empty margins and whitespace stay clear, rendered text must cross the footprint',()=>{
  const f=fixture()
  f.doc.left=f.element('div')
  assert.equal(f.probe(),false)
  f.doc.left=f.element('p',true,'Title')
  const box={left:100,right:350,width:250,top:100,bottom:130}
  f.doc.lines=[box]
  assert.equal(f.probe(),false)
  f.doc.lines=[{...box,left:50}]
  assert.equal(f.probe(),true)
  f.doc.left=f.element('div',true,'   ')
  assert.equal(f.probe(),false)
})
test('visible media, links and controls count, hidden elements do not',()=>{
  const f=fixture()
  for(const tag of ['video','img','button','input','a[href]','textarea','iframe']){
    f.doc.left=f.element(tag)
    assert.equal(f.probe(),true,tag)
    f.doc.left=f.element(tag,false)
    assert.equal(f.probe(),false,tag)
  }
})
test('independent 120ms checks on load, scroll, resize and dynamic content stop when pinned',t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000})
  const f=fixture()
  f.doc.left=f.element('input')
  f.start();f.listeners.load();t.mock.timers.tick(0)
  assert.deepEqual(f.events,[{channel:'rail-overlap',left:true,right:false}])
  f.doc.right=f.element('video');f.doc.left=f.element('div')
  f.listeners.scroll();t.mock.timers.tick(90);f.listeners.scroll();t.mock.timers.tick(29)
  assert.equal(f.events.length,1)
  t.mock.timers.tick(1)
  assert.deepEqual(f.events.at(-1),{channel:'rail-overlap',left:false,right:true})
  f.doc.left=f.element('button');f.listeners.resize();t.mock.timers.tick(120)
  assert.deepEqual(f.events.at(-1),{channel:'rail-overlap',left:true,right:true})
  f.controls.refresh();t.mock.timers.tick(120)
  assert.equal(f.events.length,3)
  f.doc.right=null;f.controls.refresh();t.mock.timers.tick(120)
  assert.equal(f.events.at(-1).right,false)
  f.handlers['rail-regions']({},{});f.doc.left=null;f.listeners.scroll();t.mock.timers.tick(120)
  assert.equal(f.events.length,4)
  assert.equal(f.controls.refresh,undefined)
})
test('scroll restoration checks the destination, retries late layout, and yields to user input',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const f=fixture(),pos={url:'https://example.org/',x:2,y:840}
  let height=100,calls=0
  f.win.scrollTo=({left,top})=>{calls++;f.win.scrollX=left;f.win.scrollY=Math.min(height,top)}
  const restore=p=>f.handlers['restore-tab-scroll']({},p)
  restore({...pos,url:'https://elsewhere.org/'})
  assert.equal(calls,0)
  restore(pos)
  height=900;t.mock.timers.tick(100)
  assert.deepEqual(f.events.at(-1),{channel:'page-scroll',...pos})
  height=0;restore(pos);f.listeners.wheel();height=900;t.mock.timers.tick(100)
  assert.equal(f.win.scrollY,0)
})

test('top-right island uses its resting grid slot when translated, clipped to the right split',()=>{
  const {actionBox}=require('../src/railOverlap.ts')
  const box=actionBox({offsetLeft:750,offsetTop:9,offsetWidth:238,offsetHeight:34},{left:0,top:0})
  assert.deepEqual(box,{left:750,right:988,top:9,bottom:43})
  assert.equal(projectRail(box,{left:0,top:0,right:500,bottom:500}),undefined)
  assert.deepEqual(projectRail(box,{left:500,top:0,right:1000,bottom:500}),{left:.5,right:.976,top:.018,bottom:.086})
})
test('top island alone detects text, pictures, videos and controls, then clears over blank margins',t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000})
  const f=fixture()
  f.handlers['rail-regions']({},{top:{left:.75,right:.988,top:.018,bottom:.086}})
  t.mock.timers.tick(0)
  assert.deepEqual(f.events.at(-1),{channel:'rail-overlap',left:false,right:false,top:false})
  for(const tag of ['img','button','video','p']){
    f.doc.lines=[{left:775,right:931,top:15,bottom:32,width:156}]
    f.doc.right=f.element(tag,true,tag==='p'?'Heading':'')
    f.listeners.scroll();t.mock.timers.tick(119)
    assert.equal(f.events.at(-1).top,false)
    t.mock.timers.tick(1)
    assert.equal(f.events.at(-1).top,true)
    f.doc.right=f.element('div')
    f.listeners.resize();t.mock.timers.tick(120)
    assert.equal(f.events.at(-1).top,false)
  }
})
test('upper-right edge takes precedence only within the 16px band and releases in 350ms',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const log=[],timer=railTimer((side,value)=>log.push([side,value]))
  assert.equal(edgeAt(995,1000,16),'top')
  assert.equal(edgeAt(995,1000,17),'right')
  assert.equal(edgeAt(600,1000,0),null)
  timer.point('top');timer.point(null);t.mock.timers.tick(349)
  assert.deepEqual(log,[['top',true]])
  t.mock.timers.tick(1)
  assert.deepEqual(log.at(-1),['top',false])
})
