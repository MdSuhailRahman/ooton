const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {randomUUID} = require('node:crypto');

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const validId = id => id === 'Default' || uuid.test(id);
const icons = ['initial','work','study','star','globe','moon'];
const accents = ['slate','blue','sage','plum','amber'];
function properties(input) {
  if (typeof input?.name !== 'string' || !input.name.trim() || input.name.trim().length > 40) throw Error('Enter a name of 1–40 characters.');
  if (!icons.includes(input.icon) || !accents.includes(input.accent)) throw Error('Choose an available icon and accent.');
  return {name:input.name.trim(), icon:input.icon, accent:input.accent};
}
function atomic(file,value) {
  const temp=file+'.'+randomUUID();
  try { fs.writeFileSync(temp,JSON.stringify(value),{mode:0o600,flag:'wx'}); fs.renameSync(temp,file); }
  finally {fs.rmSync(temp,{force:true});}
}
const skip = new Set(['Cache','Code Cache','GPUCache','DawnGraphiteCache','DawnWebGPUCache','ShaderCache','GrShaderCache','blob_storage','LOCK','SingletonLock','SingletonSocket','SingletonCookie','DevToolsActivePort','Crashpad']);
function repository(base) {
  const root=path.join(base,'Profiles');
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  function directory(id) {
    if (!validId(id)) throw Error('Unknown profile.');
    return path.join(root,id);
  }
  function record(id) {
    return JSON.parse(fs.readFileSync(path.join(directory(id),'profile.json'),'utf8'));
  }
  function portrait(id) {
    const value = record(id).portrait;
    return typeof value === 'string' ? value : undefined;
  }
  function get(id) {
    const value=record(id);
    return {id,...properties(value),guest:false,hasCompletedOnboarding:fs.existsSync(path.join(directory(id),'welcome-complete')),importRequested:value.importRequested===true};
  }
  function create(input,id=randomUUID(),legacy,encodedPortrait) {
    const dest=directory(id), meta=properties(input), stage=fs.mkdtempSync(path.join(root,'.creating-'));
    try {
      if(legacy) {
        if(path.basename(legacy)==='Untitled')fs.writeFileSync(path.join(stage,'legacy-keychain'),'Untitled',{mode:0o600});
        const copy=(name,target=name)=>{const from=path.join(legacy,name);if(fs.existsSync(from))fs.cpSync(from,path.join(stage,target),{recursive:true,filter:p=>!skip.has(path.basename(p))&&!fs.lstatSync(p).isSymbolicLink()});};
        for(const name of ['Local Storage','Session Storage','IndexedDB','WebStorage','Local State','Preferences','passwords.v1.enc','qwen-folder.json','Discover','Weather','vault-verifier.v1.json'])copy(name);
        copy('Partitions/untitled-web','Partitions/profile-default');
        fs.writeFileSync(path.join(stage,'welcome-complete'),'');
      }
      atomic(path.join(stage,'profile.json'),{...meta,importRequested:input.importRequested===true,portrait:encodedPortrait});
      try{fs.renameSync(stage,dest);}catch(e){if(id!=='Default'||!['ENOTEMPTY','EEXIST'].includes(e.code))throw e;}
      return get(id);
    }finally{fs.rmSync(stage,{recursive:true,force:true});}
  }
  function update(id,input,encodedPortrait) {
    const previous = record(id);
    const value = {...previous, ...properties(input)};
    if (encodedPortrait === null) delete value.portrait;
    else if (encodedPortrait !== undefined) value.portrait = encodedPortrait;
    atomic(path.join(directory(id),'profile.json'),value);
    return get(id);
  }
  function complete(id){fs.writeFileSync(path.join(directory(id),'welcome-complete'),'',{mode:0o600});return get(id);}
  function activate(id){get(id);atomic(path.join(base,'active-profile.json'),id);}
  function last(){try{const id=JSON.parse(fs.readFileSync(path.join(base,'active-profile.json'),'utf8'));return get(id).id;}catch{return 'Default';}}
  return {directory,get,portrait,create,update,complete,activate,last,list:()=>fs.readdirSync(root).filter(validId).map(get).sort((a,b)=>a.id==='Default'?-1:b.id==='Default'?1:a.name.localeCompare(b.name))};
}
function guestContext() {
  const id=randomUUID(), directory=fs.mkdtempSync(path.join(os.tmpdir(),'ooton-guest-'));
  return {id,name:'Guest',icon:'guest',accent:'slate',guest:true,hasCompletedOnboarding:true,partition:'guest-'+id,directory};
}
module.exports={repository,guestContext,validId,uuid,partition:id=>{if(!validId(id))throw Error('Unknown profile.');return 'persist:profile-'+id;}};
