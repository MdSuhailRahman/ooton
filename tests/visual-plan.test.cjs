const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {makeLessonInput,offlineSteps,validateSteps,ollamaModel,askOllama}=require('../electron/visual-plan.cjs');
const {installVisualTutor}=require('../electron/visual-tutor.cjs');
const page={width:800,height:540,targets:['heading','formula','diagram','paragraph'].map((kind,i)=>({
  id:String.fromCharCode(65+i),kind,text:['Equivalent fractions','1/2 = 2/4','Equal shaded lengths','One half contains two quarters.'][i],
  bounds:{x:40,y:24+i*60,width:200,height:32}}))};
const input=makeLessonInput(page,'Visible text: 1/2 = 2/4','Explain the fraction strips');
const steps=offlineSteps(input);

test('plans use actual page bounds, safe colors and three to five grounded targets',()=>{
  for(const length of [1,3,4,9]){
    const targets=Array.from({length},(_,i)=>({...page.targets[i%4],id:String.fromCharCode(65+i)}));
    const lesson=makeLessonInput({...page,targets},'','');
    const plan=offlineSteps(lesson);
    assert.equal(plan.length,length>=7?5:length===4?4:3);
    for(const step of plan) assert.deepEqual(step.bounds,targets.find(t=>t.id===step.target).bounds);
  }
  const moved=validateSteps(steps.map(s=>({...s,bounds:{x:-99},color:'url(imaginary)'})),page.targets);
  assert.deepEqual(moved[0].bounds,page.targets[0].bounds);
  assert.match(moved[0].color,/^#[A-F0-9]{6}$/i);
  assert.equal(validateSteps([{...steps[0],target:'unknown'},...steps.slice(1)],page.targets),null);
  assert.equal(validateSteps(steps.slice(0,2),page.targets),null);
});
test('Ollama uses a local Qwen through the loopback JSON API and never follows redirects',async()=>{
  const calls=[];
  const fetchLocal=async(url,opts)=>{
    calls.push([url,opts]);
    return {ok:true,json:async()=>url.endsWith('tags')?{models:[{name:'qwen3:cloud',size:1},{name:'qwen3:local',remote_host:'remote'},{name:'qwen3-embedding:1b'}, {name:'qwen2.5:1.5b',size:900}]}:{message:{content:JSON.stringify({steps})}}};
  };
  assert.equal(await ollamaModel(fetchLocal),'qwen2.5:1.5b');
  assert.deepEqual(await askOllama('qwen2.5:1.5b',input,new AbortController().signal,fetchLocal),steps);
  assert.deepEqual(calls.map(c=>c[0]),['http://localhost:11434/api/tags','http://localhost:11434/api/chat']);
  assert.ok(calls.every(c=>c[1].redirect==='error'));
  const payload=JSON.parse(calls[1][1].body);
  assert.ok(payload.messages[1].content.includes('[40,24,200,32]'));
  assert.equal(payload.format.properties.steps.minItems,3);
  assert.equal(await ollamaModel(async()=>{throw Error('Connection refused')}),null);
});
test('adapter failure selects Ollama, then an offline lesson when local generation fails',async()=>{
  for (const useOllama of [true,false]){
    const ended=[];
    const sender=Object.assign(new EventEmitter(),{id:71,isDestroyed:()=>false,send:(channel,token)=>ended.push([channel,token])});
    const handlers=new Map(),event={sender};
    const calls=[];let shown,clearGuest;
    const dismissal=new Promise(resolve=>{clearGuest=resolve;});
    const guest=Object.assign(new EventEmitter(),{
      getURL:()=> 'https://fixture.test/lesson',isDestroyed:()=>false,
      capturePage:async()=>({isEmpty:()=>false,getSize:()=>({width:800,height:540}),toPNG:()=>Buffer.from('fixture')}),
      executeJavaScriptInIsolatedWorld:async(_world,[{code}])=>{
        if (code.includes('?.collect('))return page;
        if (code.includes('?.whenCleared('))return dismissal;
        if (code.includes('?.clear('))clearGuest();
        if (code.startsWith('globalThis.__deepsearchVisualTutor?.show('))shown=code;
        return true;
      }
    });
    installVisualTutor({bind:(name,fn)=>handlers.set(name,fn),kit:async()=>'/Volumes/DemoDrive/Chat-Starter',
      ownedGuest:()=>guest,isTutorGuest:()=>true,readScreenshot:async()=>({observation:'Fixture image'}),
      infer:async()=>{calls.push('adapter');throw Error('Drive detached')},findOllama:async()=>'qwen2.5:1.5b',
      generateOllama:async()=>{calls.push('ollama');return useOllama?steps:null}});
    assert.equal((await handlers.get('visual-status')()).source,'adapter');
    const token='visual-fallback';
    const result=await handlers.get('visual-start')(event,3,token,guest.getURL(),'Explain');
    assert.equal(result.source,useOllama?'ollama':'offline');assert.equal(result.count,4);
    assert.deepEqual(calls,['adapter','ollama']);
    assert.ok(shown.includes(useOllama?'Local Ollama':'Offline page analysis'));
    assert.equal((await handlers.get('visual-status')()).source,result.source);
    if (useOllama) clearGuest();
    else await handlers.get('visual-clear')(event,token);
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(ended,useOllama?[['qwen-visual-ended',token]]:[]);
    assert.equal(guest.listenerCount('did-start-navigation'),0);
  }
});
