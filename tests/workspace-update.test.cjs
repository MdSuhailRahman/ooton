const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
require.extensions['.ts']=(module,filename)=>{
  const source=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  module._compile(source,filename);
};
const {historyEntries}=require('../src/browsingHistory.ts');
const {paletteHits}=require('../src/palette.ts');
const {restorePair,readPairs,reusablePage}=require('../src/splitPairs.ts');
const {freshSession,newTab}=require('../src/session.ts');
const {activitySummary}=require('../src/privacyOptions.ts');
const now=new Date(2026,11,9,14).getTime(), yesterday=new Date(2026,11,8,9).getTime();
const visits=[
  {title:'Lesson',url:'https://m.youtube.com/watch',time:now,times:[now,yesterday]},
  {title:'Yesterday only',url:'https://notyoutube.com/',time:yesterday},
  {title:'Today only',url:'https://youtube.com/today',time:now}
];
test('history scope intersects domain labels and local calendar dates across repeated visits',()=>{
  assert.deepEqual(paletteHits('@history youtube yesterday',[],[],[visits[0],visits[2]],[],now).map(r=>r.url),[visits[0].url]);
  const query='yesterday site:YouTube.com';
  assert.deepEqual(paletteHits('@history '+query,[],[],visits,[],now).map(r=>r.url),[visits[0].url]);
  const results=historyEntries(visits,'All History',query,now);
  assert.deepEqual(results.map(r=>r.time),[yesterday]);
  assert.equal(historyEntries(visits,'Today',query,now).length,0);
  assert.equal(historyEntries(visits,'All History','last week',now).length,0);
});
test('saved pairs preserve order, reuse tabs, and restore two distinct panes even when both URLs match',()=>{
  const s=freshSession(), left='https://classroom.test/',right='https://notes.test/';
  const other=newTab('Study',left),existing=newTab('Work',right);
  s.tabs.push(other,existing);
  const pair={id:'one',name:'Study',left,right,ratio:.65};
  const reopened=restorePair(s,pair);
  assert.equal(reopened.tabs.length,s.tabs.length+1);
  assert.equal(reopened.splits.Work,existing.id);
  assert.notEqual(reopened.selected.Work,other.id);
  assert.equal(restorePair(reopened,pair).tabs.length,reopened.tabs.length);
  const equal=restorePair(reopened,{...pair,right:left});
  assert.notEqual(equal.selected.Work,equal.splits.Work);
  assert.equal(equal.tabs.length,reopened.tabs.length+1);
});
test('invalid saved pairs and transient URLs are excluded',t=>{
  const pair={id:'one',name:'Study',left:'https://example.test/',right:'ooton://history',ratio:.6};
  const prior=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>JSON.stringify([pair,{...pair,right:'javascript:void(0)'},{...pair,ratio:5}])}});
  t.after(()=>{if(prior)Object.defineProperty(globalThis,'localStorage',prior);else delete globalThis.localStorage});
  assert.deepEqual(readPairs(),[pair]);
  assert.equal(reusablePage('https://user:secret@example.test'),false);
});
test('Shield summary uses observed counts and preserves previous activity when blocking is turned off',()=>{
  assert.match(activitySummary(0,0,true),/^No blocks or cookie rejections recorded/);
  assert.equal(activitySummary(1,2,true),'OOton blocked 1 ad or tracker request and rejected 2 cookie banners on this visit.');
  assert.match(activitySummary(3,0,false),/blocked 3 ad or tracker requests.*currently off/);
});
test('history recovery keeps usable visits and handles malformed timestamp lists and URLs',()=>{
  const {readHistoryRows}=require('../src/browsingHistory.ts');
  const rows=readHistoryRows([
    {...visits[0],times:{}},{...visits[1],url:'https://',times:[yesterday]},
    {...visits[2],time:1e40,times:[now,'later',now]}
  ]);
  assert.deepEqual(rows.map(r=>r.times),[[now],[now]]);
  assert.equal(historyEntries(rows,'All History','',now).length,2);
  assert.equal(paletteHits('@history today',[],[],rows,[],now).length,2);
});
test('removing yesterday from Most Visited preserves the same URL’s other visits',t=>{
  const history=require('../src/browsingHistory.ts');
  const store=new Map(), prior=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}});
  t.after(()=>{if(prior)Object.defineProperty(globalThis,'localStorage',prior);else delete globalThis.localStorage});
  history.mergeChromeHistory(visits);
  const range=require('../src/productivity.ts').historyRange('Yesterday',now);
  history.forgetVisitsInRange(visits[0].url,...range);
  assert.deepEqual(JSON.parse(store.get('untitled.visits.v1')).find(r=>r.url===visits[0].url).times,[now]);
});
test('saved local pairs follow the same HTML-only file policy as the tab engine',()=>{
  for(const url of ['file:///tmp/lesson.pdf','file://server/shared/notes.html'])assert.equal(reusablePage(url),false);
  assert.equal(reusablePage('file:///tmp/notes.html'),true);
});
test('native previews retain their real owner and discard it when the preview closes',()=>{
  const {EventEmitter}=require('node:events');
  const win={isDestroyed:()=>false,contentView:{addChildView(){},removeChildView(){}}};
  class View{constructor(options){this.webContents=options.webContents}setVisible(){}}
  const fakeElectron={BrowserWindow:{fromWebContents:()=>win},WebContentsView:View};
  const filename=path.resolve(__dirname,'../electron/preview-tabs.cjs');
  const exports={};
  const load=id=>id==='electron'?fakeElectron:require('node:module').createRequire(filename)(id);
  require('node:vm').runInNewContext(fs.readFileSync(filename,'utf8'),{require:load,module:exports,Map});
  const host=Object.assign(new EventEmitter(),{id:22,isDestroyed:()=>false,send(){}});
  const child=Object.assign(new EventEmitter(),{id:42,setWindowOpenHandler(){}});
  const {openPreview,previewOwner}=exports.exports;
  openPreview(host,{session:{}},'about:blank',()=>{}).createWindow({webContents:child});
  assert.equal(previewOwner(child),host.id);
  assert.equal(previewOwner({id:42}),undefined);
  child.emit('destroyed');assert.equal(previewOwner(child),undefined);
});
