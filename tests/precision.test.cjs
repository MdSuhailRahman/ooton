const {test,after} = require('node:test');
const assert = require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),ts=require('typescript');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'deepsearch-precision-test-'));
after(()=>fs.rmSync(temp,{force:true,recursive:true}));
const src=path.join(temp,'src');
fs.mkdirSync(src);
fs.mkdirSync(path.join(temp,'electron'));
fs.copyFileSync(require.resolve('../electron/tab-url.cjs'),path.join(temp,'electron/tab-url.cjs'));
for(const file of ['mobileProfile','session','internalRoutes','searchSuggestions','weather']){
  const input=fs.readFileSync(path.join(__dirname,'../src',file+'.ts'),'utf8');
  const compiled=ts.transpileModule(input,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  fs.writeFileSync(path.join(src,file+'.js'),compiled.outputText);
}
const {moveTab}=require(path.join(src,'session.js'));
const {searchSuggestions,googleSearch}=require(path.join(src,'searchSuggestions.js'));
const {fetchWeather,findCities,weatherLabel,validCity}=require(path.join(src,'weather.js'));

test('both Ultra exhibition addresses resolve to the same restorable internal tab',()=>{
  const {internalRoute}=require(path.join(src,'internalRoutes.js'));
  const {resolveAddress,newTab}=require(path.join(src,'session.js'));
  for(const address of ['ooton://v3','ooton://1.0','OOTON://V3/']){
    assert.equal(internalRoute(address),'v3');
    assert.equal(resolveAddress(address),'ooton://v3');
    assert.equal(newTab('Work',address).title,'Ultra Browser v3');
  }
  for(const address of ['ooton://1.0.example','ooton://v3/page','https://v3','deepsearch://v3'])assert.equal(internalRoute(address),undefined);
});

test('moving tabs preserves both selected panes, page identities and other workspace positions',()=>{
  const tabs=['a','b','c','d'].map((id,i)=>({id,workspace:i===1?'Study':'Work'}));
  const s={tabs,workspace:'Work',selected:{Work:'a',Study:'b'},splits:{Work:'d'}};
  const moved=moveTab(s,'d','a',false);
  assert.deepEqual(moved.tabs.map(t=>t.id),['d','b','a','c']);
  assert.equal(moved.splits,s.splits);assert.equal(moved.selected,s.selected);assert.equal(moved.tabs[0],tabs[3]);
  assert.deepEqual(moveTab(moved,'d','c',true).tabs,tabs);
  assert.equal(moveTab(s,'d','b',false),s);assert.equal(moveTab(s,'c','d',false),s);
});
test('search suggestions combine saved sites, recent Google terms and optional completions without duplicates',()=>{
  const favorite={title:'Barcelona club',url:'https://www.fcbarcelona.com/'};
  const history={title:'Barcelona football',url:googleSearch('Barcelona football'),time:1};
  const options=searchSuggestions('Barc',[favorite],[favorite],[history],['Barcelona travel','Barc','Barcelona football']);
  assert.deepEqual(options.map(x=>x.detail),['Google Search','Favorite','Recent search','Google suggestion']);
  assert.equal(options[1].url,favorite.url);assert.equal(options[2].url,googleSearch('Barcelona football'));
  assert.deepEqual(searchSuggestions(' ',[],[],[],['anything']),[]);
  assert.equal(searchSuggestions('a',[],[],[],Array.from({length:15},(_,i)=>'a '+i)).length,6);
});
test('weather pairs a selected city with dated current conditions and rejects missing readings',async t=>{
  let response;
  const calls=[];t.mock.method(global,'fetch',async(url,options)=>{calls.push([url.href,options.credentials]);return new Response(JSON.stringify(response));});
  const c=new AbortController();
  response={results:[{name:'Dhaka',country:'Bangladesh',latitude:23.71,longitude:90.4,timezone:'Asia/Dhaka'},{name:'Invalid',longitude:500}]};
  const [city,...others]=await findCities('Dhaka',c.signal);
  assert.ok(validCity(city));assert.deepEqual(others,[]);
  response={current:{temperature_2m:19.8,weather_code:0,is_day:0,time:1796407200}};
  const current=await fetchWeather(city,c.signal);
  assert.equal(current.time,1796407200000);assert.equal(weatherLabel(current),'Clear night');
  assert.ok(calls.every(([url,cred])=>url.startsWith('https://')&&cred==='omit'));
  response={current:{temperature_2m:null}};await assert.rejects(fetchWeather(city,c.signal));
});
