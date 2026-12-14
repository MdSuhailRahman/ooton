const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const release = require('./local-release.cjs');

function locations(home,folder,executable) {
  if (!folder || path.isAbsolute(folder) || folder.split('/').includes('..')) throw Error('Invalid update folder');
  const root = path.resolve(path.dirname(executable),'../..');
  const installed = [path.join(home,'Applications/OOton.app'),'/Applications/OOton.app'].includes(root) &&
    executable===path.join(root,'Contents/MacOS/OOton');
  return {folder:path.join(home,folder),target:installed?root:null};
}
function issue(error) {
  if (error.code==='ENOENT') return 'The local update is missing. Keep the OOton project folder in its original location and check again.';
  if (['EACCES','EPERM','EROFS'].includes(error.code)) return 'OOton needs access to its project folder and permission to update its copy in Applications.';
  if (['ENOSPC','EDQUOT'].includes(error.code)) return 'Free some disk space and try again.';
  return 'OOton couldn’t verify this update. Your installed copy is unchanged.';
}

// Called only after user confirmation and a successful verification. If a
// window vetoes quit, disarm the pending exchange instead of updating later.
function restart({app,native,staged,target,failed,dispose,blocked}) {
  let finished=false;
  function remove(){
    app.removeListener('will-quit',commit);
    clearTimeout(deadline);
  }
  function abort(){
    if(finished)return;
    finished=true;
    remove();
    dispose();
    failed('Restart cancelled. Save your work and try again.');
  }
  function commit(event){
    if(finished || event.defaultPrevented)return abort();
    finished=true;
    remove();
    let exchanged=false;
    try {
      if(blocked())throw Error('Busy');
      native.exchange(target,staged.app);
      exchanged=true;
      app.relaunch({execPath:path.join(target,'Contents/MacOS/OOton')});
    } catch {
      event.preventDefault();
      if(exchanged){
        try { native.exchange(target,staged.app); }
        catch { failed('OOton could not reopen. Your previous copy is in the OOton update cache.',true); return; }
      }
      dispose();
      failed('The update could not be installed. Check Applications permissions and close any other OOton profiles.',true);
    }
  }
  const deadline=setTimeout(abort,60000);
  app.once('will-quit',commit);
  try {app.quit();} catch {abort();}
}

function configureLocal({app,config,native,notify,broadcast,hasTransfers,restore,services=release,
  exe=process.execPath,interval=setInterval}) {
  const {folder,target}=locations(app.getPath('home'),config.folder,exe);
  const cache=path.join(app.getPath('appData'),'Ooton','Updates');
  const preference=path.join(app.getPath('userData'),'automatic-updates-off');
  const current=app.getVersion();
  // A manual replacement in Finder while OOton is running must never be
  // overwritten by an update selected in the older process.
  const original=target && fs.lstatSync(target,{throwIfNoEntry:false});
  function unchanged(){
    if(!original)return false;
    const now=fs.lstatSync(target,{throwIfNoEntry:false});
    return now?.isDirectory() && now.dev===original.dev && now.ino===original.ino;
  }
  let state={current,automatic:!fs.existsSync(preference),phase:'idle',message:'Check for a new local release.',checked:0};
  let job,notified='',stopped=false;
  const publish=change=>{state={...state,...change};broadcast(state);return state;};
  const blocked=()=>hasTransfers() || native.anotherProfile();
  const failure=message=>publish({phase:'error',message,next:undefined});
  const dispose=dir=>fsp.rm(dir,{recursive:true,force:true}).catch(()=>{});
  function perform(fn){
    if(job)return job;
    job=Promise.resolve().then(fn).catch(error=>failure(issue(error))).finally(()=>{job=null;});
    return job;
  }
  async function install(row){
    if(!target)return failure('Move OOton to Applications and launch it from there before updating.');
    if(blocked())return failure('Finish downloads and close other OOton profiles before updating.');
    const answer=await notify({message:'Update OOton to '+row.version+'?',
      detail:'Save any unfinished work. OOton will verify the local build and restart. Your profile stays in place.',
      buttons:['Later','Restart and Update'],defaultId:0,cancelId:0});
    if(answer.response!==1 || stopped)return;
    if(blocked())return failure('Finish downloads and close other OOton profiles before updating.');
    if(!unchanged())return failure('The installed app changed. Reopen OOton before updating.');
    const installed=await fsp.lstat(target);
    if(!installed.isDirectory() || installed.uid!==process.getuid() || await fsp.realpath(target)!==target)
      return failure('Use the OOton app installed by your account in Applications.');
    await fsp.access(path.dirname(target),fs.constants.W_OK);
    publish({phase:'installing',message:'Verifying OOton '+row.version+'…'});
    const staged=await services.stageUpdate(folder,cache,row,config.publicKey);
    const cleanup=()=>void dispose(staged.dir);
    try {
      if(stopped || blocked()){
        cleanup();
        return failure('Restart paused. Finish downloads and close other OOton profiles.');
      }
      if(!unchanged())throw Error('App changed');
      const prepared=await fsp.lstat(staged.app);
      if(!prepared.isDirectory() || prepared.dev!==installed.dev)throw Error('App cannot be exchanged');
      const cannotCommit=()=>{
        if(blocked() || !unchanged())return true;
        const now=fs.lstatSync(staged.app);
        return !now.isDirectory() || prepared.ino!==now.ino || prepared.dev!==now.dev;
      };
      // Mark our own previous version for cleanup on a later healthy launch.
      await fsp.writeFile(path.join(staged.dir,'replaced-by'),row.version,{mode:0o600,flag:'wx'});
      publish({phase:'restarting',message:'Restarting OOton…'});
      restart({app,native,target,staged,blocked:cannotCommit,dispose:cleanup,failed:(message,reopen)=>{
        stopped=false;
        failure(message);
        if(reopen)restore();
        void notify({message,buttons:['OK']});
      }});
    } catch(error) {cleanup();throw error;}
  }
  function check(origin='settings'){
    if(stopped || state.phase==='restarting')return Promise.resolve(state);
    return perform(async()=>{
      const requested=state.next;
      publish({phase:'checking',message:'Checking for updates…'});
      try{
        const row=await services.latest(folder,config.publicKey);
        if(stopped)return;
        const available=release.newer(row.version,current);
        publish({phase:available?'available':'current',checked:Date.now(),next:available?row.version:undefined,
          message:available?'OOton '+row.version+' is available.':'You have the latest local build.'});
        if(available && (origin==='menu' || (origin==='install'&&requested===row.version) ||
            (origin==='auto' && state.automatic && notified!==row.version && target && !blocked()))){
          notified=row.version;
          await install(row);
        }else if(!available && origin==='menu'){
          await notify({message:'OOton '+current+' is up to date.',buttons:['OK']});
        }
      }catch(error){failure(issue(error));}
      if(state.phase==='error' && origin!=='auto' && origin!=='settings')
        await notify({message:state.message,buttons:['OK']});
      return state;
    });
  }
  function auto(){
    if(!stopped && state.automatic && !job && state.phase!=='restarting')void check('auto');
  }
  const timer=interval(auto,15*60*1000);
  timer.unref();
  const focus=()=>{if(state.checked && Date.now()-state.checked>60000)auto();};
  app.on('browser-window-focus',focus);
  app.on('will-quit',event=>{
    if(!event.defaultPrevented && state.phase!=='restarting'){
      stopped=true;
      clearInterval(timer);
      app.removeListener('browser-window-focus',focus);
    }
  });
  // Keep the last working app until a later version has launched successfully.
  async function start(){
    if(target){
      const dirs=await fsp.readdir(cache,{withFileTypes:true}).catch(()=>[]);
      for(const dir of dirs){
        if(!dir.isDirectory() || !/^pending-[a-zA-Z0-9]{6}$/.test(dir.name))continue;
        const item=path.join(cache,dir.name);
        try {
          const version=await fsp.readFile(path.join(item,'replaced-by'),'utf8');
          if(release.newer(current,version))await dispose(item);
        } catch { /* Never remove unknown folders. */ }
      }
    }
    if(!state.checked)auto();
  }
  return {start,menu:()=>check('menu'),async action(action,value){
    if(action==='state')return state;
    if(action==='check'||action==='install')return check(action==='check'?'settings':'install');
    if(action==='automatic' && typeof value==='boolean'){
      try{
        if(value)await fsp.rm(preference,{force:true});
        else await fsp.writeFile(preference,'off',{mode:0o600,flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});
      } catch {return failure('Could not save this update preference.');}
      publish({automatic:value});
      if(value)auto();
      return state;
    }
    throw Error('Invalid update action');
  }};
}
module.exports={configureLocal,locations,restart};
