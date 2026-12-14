const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { Worker } = require('node:worker_threads');

const repository = 'models--mlx-community--Qwen2.5-1.5B-Instruct-4bit';
const noModel = 'Choose your own Chat-Starter folder to use its local Python environment.';
const permissionHint = 'Allow OOton in System Settings → Privacy & Security → Screen & System Audio Recording, then reopen it. You can also open a screenshot.';

async function fileExists(file) {
  try { return (await fs.stat(file)).isFile(); } catch { return false; }
}

async function checkKit(root) {
  if (!root || !path.isAbsolute(root)) return false;
  const python = path.join(root, '.venv/bin/python');
  const hub = path.join(root, 'model-cache/hub', repository);
  try {
    await fs.access(python, constants.X_OK);
    if (!await fileExists(path.join(root, 'adapters/adapters.safetensors')) ||
        !await fileExists(path.join(root, 'adapters/adapter_config.json'))) return false;
    const revision = (await fs.readFile(path.join(hub, 'refs/main'), 'utf8')).trim();
    if (!/^[a-f0-9]{40}$/i.test(revision)) return false;
    const snapshot = path.join(hub, 'snapshots', revision);
    const weights = (await fs.readdir(snapshot)).filter(name => name.endsWith('.safetensors'));
    if (!weights.length) return false;
    const required = ['config.json', 'tokenizer.json', ...weights];
    return (await Promise.all(required.map(name => fileExists(path.join(snapshot, name))))).every(Boolean);
  } catch { return false; }
}

function run(program, args, { input, signal, timeout = 150000, limit = 512000, env } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Cancelled.'));
    const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'pipe'], env: env || process.env });
    const parts = [];
    let length = 0, failure;
    const stop = message => { failure ??= new Error(message); child.kill('SIGKILL'); };
    const abort = () => stop('Cancelled.');
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => stop('The local operation timed out. Try again.'), timeout);
    child.stdout.on('data', bytes => {
      length += bytes.length;
      if (length <= limit) parts.push(bytes); else stop('The local result was too large.');
    });
    child.stderr.resume();
    child.stdin.on('error', () => {});
    child.on('error', () => { failure ??= new Error('The local helper could not start.'); });
    child.on('close', code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (failure) reject(failure); else resolve({ code, output: Buffer.concat(parts) });
    });
    child.stdin.end(input);
  });
}

function observations(reading) {
  const items = ['Snapshot size '+reading.width+' × '+reading.height+'.'];
  if (reading.colors) items.push('Most frequent colors: '+reading.colors);
  if (reading.labels.length) items.push('Possible visual categories: '+reading.labels.join(', '));
  items.push(reading.lines.length ? 'Visible text and its position:' : 'No readable text was detected.');
  return items.concat(reading.lines).join('\n').slice(0,24000);
}

async function readImage(bytes, helper, signal) {
  const {code,output} = await run(helper, [], {input:bytes, signal, timeout:55000, limit:8*1024*1024});
  if (code !== 0) throw new Error('This image could not be read. Try a PNG or JPEG screenshot.');
  const value = JSON.parse(output.toString('utf8'));
  if (!value.preview?.startsWith('data:image/jpeg;base64,') || !Array.isArray(value.lines) || !Array.isArray(value.labels)) {
    throw new Error('The screen reader returned an incomplete image.');
  }
  if (!value.lines.length && value.ocrImage?.startsWith('data:image/jpeg;base64,')) {
    const worker = new Worker(path.join(__dirname,'ocr-worker.cjs'),{workerData:{
      bytes:Buffer.from(value.ocrImage.slice('data:image/jpeg;base64,'.length),'base64'),
      width:value.ocrWidth, height:value.ocrHeight}});
    let timer, abort;
    try {
      value.lines = await new Promise((resolve,reject) => {
        abort = () => reject(new Error('Cancelled.'));
        signal?.addEventListener('abort',abort,{once:true});
        if (signal?.aborted) return abort();
        timer=setTimeout(()=>reject(new Error('Reading the screenshot timed out. Try a smaller area.')),45000);
        worker.once('message',result=>Array.isArray(result.lines) ? resolve(result.lines) : reject(new Error('Text recognition failed. Try a PNG screenshot.')));
        worker.once('error',()=>reject(new Error('The offline text reader could not start.')));
        worker.once('exit',()=>reject(new Error('The offline text reader stopped.')));
      });
    } finally {
      clearTimeout(timer);
      if (abort) signal?.removeEventListener('abort',abort);
      await worker.terminate();
    }
  }
  return {preview:value.preview, width:value.width, height:value.height, observation:observations(value)};
}

async function readLimited(file) {
  const handle = await fs.open(file,'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || !stat.size || stat.size > 40*1024*1024) throw new Error('Choose an image smaller than 40 MB.');
    return await handle.readFile();
  } finally { await handle.close(); }
}

async function snapshot(kind, {dialog, parent, systemPreferences, helper, signal}) {
  if (kind === 'image') {
    const result = await dialog.showOpenDialog(parent, {title:'Open a screenshot', properties:['openFile'],
      filters:[{name:'Images',extensions:['png','jpg','jpeg','webp','heic','tif','tiff']}]});
    if (result.canceled || signal.aborted) return null;
    return readImage(await readLimited(result.filePaths[0]), helper, signal);
  }
  if (!['area','display'].includes(kind)) throw new Error('Choose a screen source.');
  const permission = () => systemPreferences.getMediaAccessStatus('screen');
  const currentPermission = permission();
  if (currentPermission === 'restricted') throw new Error(permissionHint);
  if (currentPermission !== 'granted') {
    const access = await run(helper, ['--request-capture'], {signal, timeout:120000});
    if (access.code !== 0 && permission() !== 'granted') throw new Error(permissionHint);
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'deepsearch-snapshot-'));
  try {
    const file = path.join(dir,'frame.png');
    const select = kind === 'display' ? ['-m'] : ['-i','-o'];
    const captured = await run('/usr/sbin/screencapture',[...select,'-x','-t','png',file],{signal,timeout:120000});
    if (['denied','restricted'].includes(permission())) throw new Error(permissionHint);
    if (captured.code !== 0 || !await fileExists(file)) {
      if (kind === 'area') return null;
      throw new Error('The display could not be captured. '+permissionHint);
    }
    return await readImage(await readLimited(file),helper,signal);
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
}

function installScreenQwen({app, BrowserWindow, dialog, ipcMain, systemPreferences, trustedShell, ownedGuest, isTutorGuest}) {
  const active = new Map();
  let runningModel = false;
  const configFile = () => path.join(app.getPath('userData'),'qwen-folder.json');
  const standard = path.join(os.homedir(),'Chat-Starter');
  async function runtimeIdentity(folder) {
    const identity = async file => {
      const stat = await fs.stat(file, {bigint:true});
      return [stat.dev, stat.ino].join(':');
    };
    return [await identity(folder), await identity(path.join(folder, '.venv/bin/python'))].join('/');
  }
  async function kit() {
    try {
      const {folder, identity} = JSON.parse(await fs.readFile(configFile(), 'utf8'));
      if (typeof folder === 'string' && path.isAbsolute(folder) && identity === await runtimeIdentity(folder) && await checkKit(folder))
        return folder;
    } catch { /* Disconnected drives and replaced environments require a new selection. */ }
    return null;
  }
  function bind(name, fn) {
    ipcMain.handle('qwen-'+name, async (event, ...args) => {
      if (!trustedShell(event) || process.platform !== 'darwin') return {error:'Available in the Deepsearch Mac window.'};
      try { return await fn(event,...args); }
      catch (error) { return {error: typeof error?.message === 'string' && !error.code ? error.message : 'The local operation could not finish.'}; }
    });
  }
  let modelQueue=Promise.resolve();
  function infer(root,script,input,signal) {
    const next=modelQueue.then(async()=>{
      signal.throwIfAborted();
      if (root !== await kit()) throw Error(noModel);
      const result=await run(path.join(root,'.venv/bin/python'),['-I','-B',path.join(__dirname,script),root],{
        signal,input:JSON.stringify(input),timeout:script==='qwen_tutor.py'?420000:300000,limit:64000,
        env:{PATH:'/usr/bin:/bin:/usr/sbin:/sbin',HOME:os.homedir(),TMPDIR:os.tmpdir(),LANG:'en_US.UTF-8',HF_HOME:path.join(root,'model-cache'),HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1'}});
      if (result.code!==0) throw new Error('Qwen could not load its local weights. Reconnect the drive and check that Chat-Starter opens on this Mac.');
      return JSON.parse(result.output.toString('utf8'));
    });
    modelQueue=next.catch(()=>{});
    return next;
  }
  const reader=()=>app.isPackaged ? path.join(process.resourcesPath,'screen-reader') : path.join(__dirname,'../dist/screen-reader');
  require('./visual-tutor.cjs').installVisualTutor({bind,kit,infer,ownedGuest,isTutorGuest,readScreenshot:(bytes,signal)=>readImage(bytes,reader(),signal)});
  bind('status', async () => ({ready:Boolean(await kit())}));
  bind('connect', async event => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showOpenDialog(parent,{title:'Choose your trained Chat-Starter folder',message:'Choose a folder you trust. OOton will run its Python environment on your Mac.',defaultPath:await kit() || (await checkKit(standard) ? standard : app.getPath('home')),properties:['openDirectory']});
    if (result.canceled) return {cancelled:true};
    let folder=result.filePaths[0];
    if (path.basename(folder)==='adapters') folder=path.dirname(folder);
    if (!await checkKit(folder)) throw new Error('Choose the Chat-Starter folder containing .venv, adapters and model-cache from your training run.');
    folder = await fs.realpath(folder);
    const identity = await runtimeIdentity(folder);
    const dest=configFile(), temp=dest+'.'+randomUUID();
    try {
      await fs.writeFile(temp,JSON.stringify({folder,identity}),{mode:0o600,flag:'wx'});
      await fs.rename(temp,dest);
    } finally { await fs.rm(temp,{force:true}); }
    return {ready:true};
  });
  async function job(event, token, task) {
    if (typeof token!=='string' || !/^[a-zA-Z0-9-]{8,64}$/.test(token)) throw new Error('Reopen the Qwen panel.');
    const owner=event.sender.id;
    if (active.has(owner)) throw new Error('Wait for the current operation to finish.');
    const controller=new AbortController();
    const stop=()=>controller.abort();
    active.set(owner,{token,stop});
    event.sender.once('destroyed',stop);
    try { return await task(controller.signal); }
    finally {
      if (!event.sender.isDestroyed()) event.sender.removeListener('destroyed',stop);
      active.delete(owner);
    }
  }
  bind('cancel', async (event,token) => {
    const existing=active.get(event.sender.id);
    if (existing?.token===token) existing.stop();
    return {};
  });
  bind('capture', (event,token,kind) => job(event,token,async signal => {
    const helper=reader();
    if (!await fileExists(helper)) throw new Error('The native screen reader is missing from this build.');
    const image=await snapshot(kind,{dialog,parent:BrowserWindow.fromWebContents(event.sender),systemPreferences,helper,signal});
    return image ? {image} : {cancelled:true};
  }));
  bind('ask', (event,token,request) => job(event,token,async signal => {
    if (runningModel) throw new Error('Qwen is answering in another window.');
    if (typeof request?.question!=='string' || !request.question.trim() || request.question.length>1600 ||
        typeof request.observation!=='string' || request.observation.length>24000) throw new Error('Enter a shorter question.');
    const history = Array.isArray(request.history) ? request.history.slice(-4).filter(t=>t && ['user','assistant'].includes(t.role) && typeof t.content==='string').map(t=>({role:t.role,content:t.content.slice(0,1400)})) : [];
    runningModel=true;
    try {
      const root=await kit();
      if (!root) throw new Error(noModel);
      const result=await infer(root,'qwen_reply.py',{question:request.question,observation:request.observation,history},signal);
      const answer=result.answer?.trim();
      if (!answer) throw new Error('Qwen returned an empty reply. Try a shorter question.');
      return {answer};
    } finally { runningModel=false; }
  }));
}

module.exports={installScreenQwen,checkKit,readImage,observations};
