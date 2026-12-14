const fs=require('node:fs');
const path=require('node:path');
const {spawn,spawnSync}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {photoCodec,wallpaperStore,publicPhotoError}=require('./personal-photos.cjs');
const {repository,guestContext,partition,uuid}=require('./profiles.cjs');

function startProfiles(app,dialog) {
  const arg=k=>app.commandLine.getSwitchValue(k);
  const explicit=arg('user-data-dir'), base=explicit?path.join(explicit,'Ooton'):path.join(app.getPath('appData'),'Ooton');
  const store=repository(base);
  const legacyCandidates=explicit?[explicit]:process.platform==='win32'?[path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'Deepsearch Browser','User Data')]:['Ooton','Untitled','Deepsearch','deepsearch-browser'].map(n=>path.join(app.getPath('appData'),n));
  const legacy=legacyCandidates.find(dir=>['Local Storage','Partitions/untitled-web','passwords.v1.enc'].some(name=>fs.existsSync(path.join(dir,name))));
  if (!fs.existsSync(path.join(store.directory('Default'),'profile.json'))) {
    if(legacy && process.platform==='darwin'){
      const locks=['Local Storage/leveldb/LOCK','Partitions/untitled-web/Local Storage/leveldb/LOCK','Partitions/untitled-web/Cookies'].map(n=>path.join(legacy,n)).filter(p=>fs.existsSync(p));
      if(locks.length && spawnSync('/usr/sbin/lsof',['-t',...locks],{encoding:'utf8'}).stdout?.trim()){
        dialog.showErrorBox('Quit Deepsearch to import your profile','Quit Deepsearch completely, then reopen OOton to copy your existing tabs, passwords and site data.');app.exit(0);return;
      }
    }
    store.create({name:'Default',icon:'initial',accent:'slate'},'Default',legacy);
  }
  const guest=app.commandLine.hasSwitch('ooton-guest');
  const profile=guest?guestContext():store.get(arg('ooton-profile')||store.last());
  const dir=guest?profile.directory:store.directory(profile.id);
  // Use the original macOS key service during Chromium initialization for the migrated encrypted stores.
  app.setName(fs.existsSync(path.join(store.directory('Default'),'legacy-keychain'))?'Untitled':'Deepsearch');
  app.setPath('userData',dir);app.setPath('sessionData',dir);
  const ack=arg('ooton-ticket'), newWindow=app.commandLine.hasSwitch('ooton-window');
  if(!app.requestSingleInstanceLock({ack,newWindow})){app.exit(0);return;}
  const pending=new Set();
  const ackPath=t=>path.join(base,'.opened-'+t);
  const acknowledge=t=>{if(typeof t==='string'&&uuid.test(t))fs.writeFileSync(ackPath(t),'',{mode:0o600});};
  function current(){const p=guest?profile:store.get(profile.id);return {id:p.id,name:p.name,icon:p.icon,accent:p.accent,guest,hasCompletedOnboarding:p.hasCompletedOnboarding,importRequested:!!p.importRequested};}
  const data={current,partition:guest?profile.partition:partition(profile.id),guest};
  function install({ipcMain,safeStorage,photoKey,trustedShell,BrowserWindow,createWindow,shells,hasTransfers}){
    const windows=()=>BrowserWindow.getAllWindows().filter(w=>shells.has(w.webContents.id));
    if (!guest && process.platform === 'darwin' && app.isPackaged) {
      photoKey = (id,create) => {
        let load;
        try { load = require(path.join(process.resourcesPath,'photo-key.node')); }
        catch { throw Object.assign(Error('Missing photo component'),{photoCode:'MODULE'}); }
        return load(id,create);
      };
    }
    const codec = photoCodec(safeStorage,photoKey);
    const wallpapers = guest ? null : wallpaperStore(dir, profile.id, codec);
    const withPhoto = p => guest || p.id !== profile.id ? p : codec.withPortrait(p, store.portrait(p.id));
    let editing = Promise.resolve();
    async function editProfile(value) {
      const portrait = await codec.savePortrait(profile.id, value?.photo);
      store.update(profile.id,value,portrait);
      const updated = await withPhoto(current());
      for (const w of windows()) w.webContents.send('profile-changed',updated);
      return updated;
    }
    ipcMain.handle('personal-wallpapers', async (event, action, value) => {
      if (!trustedShell(event) || !wallpapers) throw Error('Open a regular OOton profile to use personal photos.');
      let state;
      try { state = await wallpapers(action, value); }
      catch (error) { throw publicPhotoError(error); }
      if (action !== 'read') {
        for (const win of windows()) {
          if (win.webContents !== event.sender) win.webContents.send('wallpapers-changed',state);
        }
      }
      return state;
    });
    function bring(win,ticket) {
      const ready=()=>{if(win.isMinimized())win.restore();win.show();win.focus();acknowledge(ticket);};
      if(win.isMinimized()||win.isVisible()||!win.webContents.isLoading())ready();else win.once('show',ready);
    }
    app.on('second-instance',(_e,_args,_cwd,info)=>{app.whenReady().then(()=>bring(info?.newWindow?createWindow():windows()[0]||createWindow(),info?.ack));});
    app.on('browser-window-focus',(_e,w)=>{if(!guest&&shells.has(w.webContents.id))store.activate(profile.id);});
    if(guest){
      const cleanup=()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3,retryDelay:40});
      app.once('quit',cleanup);
      process.once('exit',cleanup);
    }
    async function launch(id,extra,owner){
      if(id===profile.id){if(extra)createWindow();return;}
      if(id!=='Guest')store.get(id);
      const ticket=randomUUID(),file=ackPath(ticket);
      const args=[...(!app.isPackaged?[process.argv[1]]:[]),...(explicit?['--user-data-dir='+explicit]:[]),id==='Guest'?'--ooton-guest':'--ooton-profile='+id,'--ooton-ticket='+ticket,...(extra?['--ooton-window']:[])];
      const child=spawn(process.execPath,args,{detached:true,stdio:'ignore'});child.unref();
      let failure; child.once('error',e=>{failure=e;});
      try {
        for(let i=0;i<200;i++){
          if(failure)throw failure;
          if(fs.existsSync(file)){if(!extra&&!owner.isDestroyed()){if(hasTransfers(owner))owner.minimize();else owner.close();}return;}
          await new Promise(r=>setTimeout(r,100));
        }
        throw Error('The other profile could not open. Your current window is still available.');
      }finally{fs.rmSync(file,{force:true});}
    }
    ipcMain.handle('profile-action',async(e,action,value)=>{
      if(!trustedShell(e))throw Error('Open Profiles from the browser toolbar.');
      if(action==='list')return Promise.all(store.list().map(withPhoto));
      if(action==='current')return withPhoto(current());
      if(action==='complete'){if(!guest)store.complete(profile.id);return withPhoto(current());}
      if(action==='edit'){
        if(guest)throw Error('Guest appearance is temporary.');
        const result = editing.then(()=>editProfile(value));
        editing = result.then(()=>undefined,()=>undefined);
        if (!value?.photo) return result;
        return result.catch(error => { throw publicPhotoError(error); });
      }
      const owner=BrowserWindow.fromWebContents(e.sender);
      if(!owner||pending.has(owner.id))throw Error('A profile is already opening.');
      pending.add(owner.id);
      try{
        if(action==='create'){
          if(guest && value?.photo)throw Error('Open a regular profile to save a photo.');
          const id=randomUUID();
          try {
            const portrait=await codec.savePortrait(id,value?.photo);
            store.create(value,id,undefined,portrait);
          } catch (error) { throw value?.photo ? publicPhotoError(error) : error; }
          await launch(id,false,owner);
        }
        else if(action==='switch'||action==='window')await launch(value,action==='window',owner);
        else throw Error('Unknown profile action.');
      }finally{pending.delete(owner.id);}
    });
    return win=>bring(win,ack);
  }
  return {...data,install};
}
module.exports={startProfiles};
