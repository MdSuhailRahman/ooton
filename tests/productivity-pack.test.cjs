const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),ts=require('typescript');
const {bindKeyboard}=require('../electron/shortcuts.cjs');
const {installProductivity}=require('../electron/productivity.cjs');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'deepsearch-palette-'));
after(()=>fs.rmSync(temp,{recursive:true,force:true}));
for(const name of ['palette','internalRoutes','productivity']){
 const src=fs.readFileSync(path.join(__dirname,'../src',name+'.ts'),'utf8');
 fs.writeFileSync(path.join(temp,name+'.js'),ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText);
}
const {calculate,paletteHits,currencyQuery,currentRates}=require(path.join(temp,'palette.js'));

test('Command-K and Command-Shift-R route once from shell or guests and preserve the tutor, reload and Split View',()=>{
 const host=new EventEmitter(),commands=[];bindKeyboard(host,x=>commands.push(x),true);
 function press(key,extra={}){let stopped=false;host.emit('before-input-event',{preventDefault(){stopped=true}},{type:'keyDown',key,meta:true,...extra});return stopped;}
 assert.ok(press('k'));assert.ok(press('R',{shift:true}));assert.ok(press('E',{shift:true}));assert.ok(press('r'));assert.ok(press('S',{shift:true}));assert.ok(press('k',{isAutoRepeat:true}));
 assert.equal(press('r',{alt:true}),false);assert.equal(press('k',{meta:false}),false);assert.equal(press('k',{isComposing:true}),false);
 assert.deepEqual(commands,['spotlight','reader','visual-explain','reload','split']);
});
test('palette scopes and fuzzy ranks work across workspaces and include every internal page',()=>{
 const tabs=[{id:'one',title:'Equivalent fractions',url:'https://one.test/math',workspace:'Study',touched:2}];
 const favorites=[{title:'Electricity textbook',url:'https://book.test'}],visits=[{title:'School portal',url:'https://school.test'}];
 const find=q=>paletteHits(q,tabs,favorites,visits);
 assert.deepEqual(find('@tabs eqfr').map(x=>[x.id,x.detail]),[['one','Study']]);assert.equal(find('@HiSTory schpl')[0].kind,'History');assert.equal(find('@bookmarks txtbk')[0].kind,'Favorite');assert.deepEqual(find('@history electricity'),[]);
 assert.equal(find('').filter(x=>x.kind==='Page').length,4);assert.equal(find('deepsearch://downloads')[0].url,'deepsearch://downloads');
});
test('calculator parses precedence, percentages, right-associative powers and bounded input',()=>{
 for(const [expr,value] of [['(12 + 8) × 3',60],['-2^2',-4],['2^3^2',512],['200 * 15%',30],['3.5 ÷ .5',7],['2^-2',.25],['1e2+1',101],['17%5',2]])assert.equal(calculate(expr),value,expr);
 for(const expr of ['3/0','5+','1 2+1','process.exit()','(1+2','a+2','('.repeat(200)+'1'])assert.equal(calculate(expr),undefined);
 assert.deepEqual(currencyQuery('EUR to BDT'),{amount:1,from:'EUR',to:'BDT'});assert.deepEqual(currencyQuery('1,250.50 eur in bdt'),{amount:1250.5,from:'EUR',to:'BDT'});
});
test('currency table is fetched on demand, deduplicated, dated and reusable offline',async t=>{
 const saved=new Map();const key='deepsearch.currency.usd.v1',now=Math.floor(Date.now()/1000);let calls=0;
 t.mock.method(globalThis,'fetch',async(url)=>{assert.equal(url,'https://open.er-api.com/v6/latest/USD');calls++;return {ok:true,json:async()=>({result:'success',base_code:'USD',time_last_update_unix:now-100,time_next_update_unix:now+100,rates:{USD:1,EUR:.8,BDT:120,BAD:-2}})}});
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)}});t.after(()=>delete globalThis.localStorage);
 const [a,b]=await Promise.all([currentRates(),currentRates()]);assert.equal(a,b);assert.equal(a.values.BDT/a.values.EUR,150);assert.equal(a.values.BAD,undefined);assert.equal((await currentRates()).asOf,a.asOf);assert.equal(calls,1);
 saved.set(key,JSON.stringify({...a,asOf:Date.now()-20000,next:Date.now()-10000}));globalThis.fetch.mock.mockImplementation(async()=>{throw Error('Offline')});assert.ok((await currentRates()).next<Date.now());saved.clear();await assert.rejects(currentRates());
});
test('automatic system PiP follows visibility, ignores never-visible tabs and releases the original video on return',async()=>{
 const handle=new Map(),handlers=new Map(),host={id:1},frames=[];
 const main={detached:false};main.framesInSubtree=[main];
 const g=Object.assign(new EventEmitter(),{id:7,mainFrame:main,isDestroyed:()=>false,getURL:()=>'https://video.test/',executeJavaScriptInIsolatedWorld:async(_w,[{code}],gesture)=>{
  if(code.endsWith('(\"find\")'))return {area:45000,width:320,height:180};if(code.endsWith('(\"enter\")')){assert.equal(gesture,true);frames.push('enter');return 'native';}if(code.endsWith('(\"release\")'))frames.push('release');
 }});
 const watch=installProductivity({ipcMain:{on:(n,f)=>handlers.set(n,f),handle:(n,f)=>handle.set(n,f)},ownedGuest:(e,id)=>e===host&&id===7?g:null,normalGuest:()=>true});watch(g,()=>{});
 const visible=(v,event=host)=>handlers.get('tab-visibility')(event,7,v),tick=()=>new Promise(r=>setImmediate(r));
 visible(false);await tick();assert.deepEqual(frames,[]);visible(true);visible(false,{});await tick();assert.deepEqual(frames,[]);
 visible(false);await tick();assert.deepEqual(frames,['enter']);visible(true);await tick();assert.deepEqual(frames,['enter','release']);
 assert.equal(await handle.get('reader-article')({},7,g.getURL()),null);assert.equal(await handle.get('reader-article')(host,7,'https://other.test/'),null);
 g.emit('destroyed');
});
