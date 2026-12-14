const fs = require('node:fs');
const path = require('node:path');
const {installVisualPage} = require('./visual-page.cjs');
const {makeLessonInput,validateSteps,offlineSteps,ollamaModel,askOllama} = require('./visual-plan.cjs');

const world = 1028;
const offline = {source:'offline',label:'Offline page analysis'};
function apacer(root) {
  const drive=root.startsWith('/Volumes/') ? root.split('/')[2] : 'Local folder';
  return {source:'adapter',label:drive+' · Qwen2.5 1.5B + your adapter'};
}
const ollama = model => ({source:'ollama',model,label:'Local Ollama · '+model});
const unavailable = 'Open a webpage in the pane you want to explain, then try Visual Explain again.';

function installVisualTutor({bind,kit,infer,readScreenshot,ownedGuest,isTutorGuest,findOllama=ollamaModel,generateOllama=askOllama}) {
  const sessions=new Map();
  const css=fs.readFileSync(path.join(__dirname,'visual-ink.css'),'utf8');
  const bootstrap='('+installVisualPage.toString()+')('+JSON.stringify(css)+')';
  let failed=null, failedOllama=null;
  async function source(signal) {
    const root=await kit(true);
    if (!root || failed?.root!==root || Date.now()-failed.at>30000) failed=null;
    if (root && !failed) return {...apacer(root),root};
    const model=await findOllama(undefined,signal);
    if (!model || model!==failedOllama?.model || Date.now()-failedOllama.at>30000) failedOllama=null;
    return model && !failedOllama ? ollama(model) : offline;
  }
  bind('visual-status',async()=>{
    const {root,...status}=await source();
    return status;
  });
  function exec(guest, method, args, install=false) {
    const prefix=install?bootstrap:'globalThis.__deepsearchVisualTutor';
    const expression=prefix+'?.'+method+'('+args.map(a=>JSON.stringify(a)).join(',')+')';
    return guest.executeJavaScriptInIsolatedWorld(world,[{code:expression}]);
  }
  function end(job) {
    if (!job || job.closed) return;
    job.closed=true;
    job.controller.abort();
    for (const [obj,name,fn] of job.listeners) obj.removeListener(name,fn);
    if (sessions.get(job.owner)===job) sessions.delete(job.owner);
    if (!job.guest.isDestroyed()) void exec(job.guest,'clear',[job.token]).catch(()=>{});
  }
  bind('visual-clear', async (event, token) => {
    const job=sessions.get(event.sender.id);
    if (job && token===job.token) end(job);
    return {};
  });
  async function capture(job, question) {
    for (let i=0;i<2;i++) {
      job.controller.signal.throwIfAborted();
      const page=await exec(job.guest,'collect',[job.token,question],true);
      if (!page?.targets?.length) throw Error('No readable heading, formula, diagram or text is visible. Scroll to the material and try again.');
      const screenshot=await job.guest.capturePage();
      job.controller.signal.throwIfAborted();
      if (!screenshot || screenshot.isEmpty()) throw Error('The webpage has not finished drawing. Try again once it is visible.');
      if (await exec(job.guest,'aligned',[job.token,page])) {
        const size=screenshot.getSize();
        const scale=Math.min(1,2200/Math.max(size.width,size.height));
        const image=scale<1?screenshot.resize({width:Math.max(1,Math.round(size.width*scale)),height:Math.max(1,Math.round(size.height*scale)),quality:'good'}):screenshot;
        let fallback='A viewport image was captured. Text recognition was unavailable.';
        if (image.resize && image.toBitmap) {
          const pixel=image.resize({width:1,height:1,quality:'good'}).toBitmap();
          if(pixel.length>=4) fallback+=' Average screenshot color #'+[pixel[2],pixel[1],pixel[0]].map(c=>c.toString(16).padStart(2,'0')).join('')+'.';
        }
        return {page,bytes:image.toPNG(),fallback};
      }
    }
    throw Error('The page moved while it was being captured. Let it settle, then try Visual Explain again.');
  }
  bind('visual-start',async (event,id,token,url,question='')=>{
    const guest=ownedGuest?.(event,id);
    if (!guest || guest.isDestroyed() || !isTutorGuest?.(guest) || guest.getURL()!==url) throw Error(unavailable);
    if (typeof token!=='string' || !/^[A-Za-z0-9-]{8,64}$/.test(token) || typeof question!=='string' || question.length>1600) throw Error('Enter a shorter visual question.');
    const owner=event.sender.id;
    end(sessions.get(owner));
    const job={owner,guest,token,controller:new AbortController(),listeners:[],closed:false};
    sessions.set(owner,job);
    const signal=job.controller.signal;
    const stop=()=>end(job);
    const guestEnded=()=>{
      if (job.closed) return;
      stop();
      if (!event.sender.isDestroyed()) event.sender.send('qwen-visual-ended',token);
    };
    const navigated=(ev,_url,_same,main)=>{if ((ev?.isMainFrame ?? ev?.details?.isMainFrame ?? main)!==false) guestEnded();};
    for (const item of [[guest,'did-start-navigation',navigated],[guest,'destroyed',guestEnded],[guest,'render-process-gone',guestEnded],[event.sender,'destroyed',stop],[event.sender,'render-process-gone',stop]]) {
      item[0].on(item[1],item[2]); job.listeners.push(item);
    }
    try {
      const {page,bytes,fallback}=await capture(job,question);
      signal.throwIfAborted();
      if (!await exec(guest,'busy',[token,'Reading this page…'])) throw Error('Page changed.');
      // The guest resolves on Clear, Escape or pagehide, including after inference finishes.
      void exec(guest,'whenCleared',[token]).then(guestEnded,guestEnded);
      const [provider,reading]=await Promise.all([source(signal),readScreenshot(bytes,signal).catch(()=>({observation:fallback}))]);
      signal.throwIfAborted();
      const input=makeLessonInput(page,reading.observation,question);
      let steps, active=provider;
      if (provider.source==='adapter') {
        await exec(guest,'busy',[token,'Qwen is planning the steps…']);
        const drive=new AbortController();
        const mounted=setInterval(()=>{if (!fs.existsSync(path.join(provider.root,'adapters/adapters.safetensors'))) drive.abort();},2200);
        try {
          const reply=await infer(provider.root,'qwen_tutor.py',input,AbortSignal.any([signal,drive.signal]));
          steps=validateSteps(reply.steps,input.targets);
          if (!steps) throw Error('Incomplete Qwen lesson.');
        } catch (error) {
          signal.throwIfAborted();
          failed={root:provider.root,at:Date.now()};
          active=await source(signal);
        } finally {clearInterval(mounted);}
      }
      if (!steps && active.source==='ollama') {
        await exec(guest,'busy',[token,'Local Ollama is planning the steps…']);
        try { steps=await generateOllama(active.model,input,signal); } catch { signal.throwIfAborted(); }
        if (!steps) failedOllama={model:active.model,at:Date.now()};
      }
      if (!steps) {steps=offlineSteps(input);active=offline;}
      signal.throwIfAborted();
      if (guest.getURL()!==url || !await exec(guest,'show',[token,steps,active.label])) {end(job);return {cancelled:true};}
      return {source:active.source,label:active.label,count:steps.length};
    } catch (error) {
      const cancelled=signal.aborted;
      end(job);
      if (cancelled) return {cancelled:true};
      throw error;
    }
  });
}
module.exports = {installVisualTutor};
