const fs = require('node:fs/promises');
const { watchFile, unwatchFile, constants } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const exec = require('node:util').promisify(require('node:child_process').execFile);
const root = path.join(os.homedir(), 'Library/Application Support/Google/Chrome');
const profileName = /^(Default|Profile \d+)$/;

function web(raw) {
  try {
    const u = new URL(raw);
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password) return u.href;
  } catch {}
}
function bookmarks(document) {
  if (!document.roots || typeof document.roots !== 'object') throw Error('Invalid Chrome bookmarks file.');
  const sites = new Map();
  function visit(node, folders) {
    if (node.type === 'folder') {
      for (const child of node.children || []) visit(child, [...folders, node.name || 'Bookmarks']);
    } else {
      const url = web(node.url);
      if (!url) return;
      const item = sites.get(url) || {url, title: node.name || url, folders: []};
      item.folders.push(folders);
      sites.set(url, item);
    }
  }
  Object.values(document.roots).forEach(node => visit(node, []));
  return [...sites.values()];
}
async function snapshot(file, sql) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'deepsearch-chrome-'));
  const options = {cwd:dir, timeout:30000, maxBuffer:32*1024*1024};
  try {
    await exec('/usr/bin/sqlite3', ['-readonly','-cmd','.timeout 5000',file,'.backup snapshot.db'], options);
    const {stdout} = await exec('/usr/bin/sqlite3',['-json','snapshot.db',sql],options);
    return JSON.parse(stdout || '[]');
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
}
async function readHistory(file) {
  const rows = await snapshot(file, `WITH recent AS (
    SELECT id,url,title FROM urls WHERE (url LIKE 'https://%' OR url LIKE 'http://%')
    AND last_visit_time>0 ORDER BY last_visit_time DESC LIMIT 350
  ), ranked AS (
    SELECT u.url,u.title,v.visit_time,ROW_NUMBER() OVER (PARTITION BY u.id ORDER BY v.visit_time DESC) AS position
    FROM recent u JOIN visits v ON u.id=v.url
  ) SELECT url,title,visit_time FROM ranked WHERE position<=100 ORDER BY visit_time DESC`);
  const map = new Map();
  for (const row of rows) {
    const url = web(row.url), time = Math.floor(row.visit_time/1000)-11644473600000;
    if (!url || time <= 0 || (!map.has(url) && map.size >= 350)) continue;
    const item = map.get(url) || {url, title:row.title || url, time, times:new Set()};
    if (item.times.size < 100) item.times.add(time);
    map.set(url,item);
  }
  return [...map.values()].map(item=>({...item,times:[...item.times]}));
}
async function readBookmarks(dir) {
  const sites = bookmarks(JSON.parse(await fs.readFile(path.join(dir,'Bookmarks'),'utf8')));
  try {
    if (!await profileFile(dir,'Favicons')) return sites;
    const icons = await snapshot(path.join(dir,'Favicons'),'SELECT m.page_url,f.url FROM icon_mapping m JOIN favicons f ON f.id=m.icon_id');
    const byPage = new Map(icons.map(i=>[web(i.page_url),web(i.url)]));
    for (const site of sites) site.favicon = byPage.get(site.url);
  } catch { /* Profiles can have bookmarks before Chrome fetches an icon. */ }
  return sites;
}
function parseCSV(text) {
  const rows=[]; let row=[], field='', quoted=false, closed=false;
  text=text.replace(/^\uFEFF/,'');
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c!=='"')field+=c;
      else if(text[i+1]==='"'){field+='"';i++}
      else {quoted=false;closed=true}
    }else if(c===',' || c==='\n' || c==='\r'){
      row.push(field);field='';closed=false;
      if(c!==','){if(c==='\r' && text[i+1]==='\n')i++;rows.push(row);row=[]}
    }else if(c==='"' && !field && !closed)quoted=true;
    else if(closed || c==='"')throw Error('Malformed quoted CSV field.');
    else field+=c;
  }
  if(quoted)throw Error('Incomplete quoted CSV field.');
  if(field || closed || row.length) {row.push(field);rows.push(row)}
  const header=(rows.shift() || []).map(s=>s.trim().toLowerCase());
  const cols=['url','username','password'].map(s=>header.indexOf(s));
  if(cols.includes(-1))throw Error('The CSV needs url, username and password columns.');
  return rows.filter(r=>r.some(Boolean)).map(r=>({origin:r[cols[0]],username:r[cols[1]],password:r[cols[2]]}));
}
async function importCSV({dialog,win,store,authorize}) {
  const pick=await dialog.showOpenDialog(win,{title:'Import Passwords CSV',properties:['openFile'],filters:[{name:'Chrome passwords',extensions:['csv']}]});
  if(pick.canceled)return 'Import cancelled.';
  const file=pick.filePaths[0];
  const valid=await authorize();
  const handle=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
  try {
    const stat=await handle.stat();
    if(!stat.isFile() || stat.size>32*1024*1024)throw Error('Choose a CSV smaller than 32 MB.');
    const rows=parseCSV(await handle.readFile('utf8'));
    const {added,skipped}=await store.importRows(rows,valid);
    const message=added+' imported, '+skipped+' skipped.';
    if(added && !skipped){
      const result=await dialog.showMessageBox(win,{type:'question',message,detail:'Delete the plaintext CSV? Backups and SSD snapshots can retain copies.',buttons:['Keep CSV','Delete CSV'],defaultId:0,cancelId:0});
      if(result.response===1){
        const current=await fs.lstat(file);
        if(current.ino!==stat.ino || current.dev!==stat.dev || current.mtimeMs!==stat.mtimeMs) return message+' The file changed and was kept.';
        await fs.unlink(file);
        return message+' CSV deleted.';
      }
    }
    return message;
  } finally {await handle.close()}
}
// A user-selected profile can be accessible even when macOS denies listing its parent.
async function profileDirectory(name, base=root) {
  if (typeof name !== 'string' || !profileName.test(name)) throw Error('Choose Default or a Profile number in the Chrome folder.');
  const directory = path.join(base, name);
  if (!(await fs.lstat(directory)).isDirectory()) throw Error('Choose a Chrome profile folder.');
  return directory;
}
async function selectedProfile(folder, base=root) {
  const name = path.basename(folder);
  if (folder !== await profileDirectory(name, base)) throw Error('Choose a profile inside Google/Chrome.');
  return name;
}
async function profileFile(dir, name) {
  try {
    if (!(await fs.lstat(path.join(dir,name))).isFile()) throw Error('Choose a profile with regular Chrome data files.');
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}
async function profiles(){
  try {return (await fs.readdir(root,{withFileTypes:true})).filter(d=>d.isDirectory() && profileName.test(d.name)).map(d=>d.name).sort()}
  catch(e){if(e.code==='ENOENT')return [];throw e}
}
function install({ipcMain,trustedShell,BrowserWindow,dialog,passwordVault,gate}){
  const watches=new Map();
  function stop(id){watches.get(id)?.();watches.delete(id)}
  ipcMain.handle('chrome-import',async(e,action,profile,options={})=>{
    if(!trustedShell(e) || process.platform!=='darwin')throw Error('Open the importer from Deepsearch on your Mac.');
    const sender=e.sender;
    if(action==='profiles')return profiles();
    if(action==='chooseProfile'){
      const result=await dialog.showOpenDialog(BrowserWindow.fromWebContents(sender),{
        title:'Choose Chrome profile',buttonLabel:'Use this profile',defaultPath:root,
        message:'Select Default or the Profile folder you use in Google Chrome.',properties:['openDirectory']
      });
      return result.canceled ? null : selectedProfile(result.filePaths[0]);
    }
    if(action==='unwatch'){stop(sender.id);return}
    if(action==='csv')return importCSV({dialog,win:BrowserWindow.fromWebContents(sender),store:passwordVault(),authorize:async()=>{
      const check=await gate.authorize(sender.id,'import',true);
      return ()=>{check();if(!trustedShell(e))throw Error('The browser window changed.')};
    }});
    const dir=await profileDirectory(profile);
    if(action==='watch'){
      stop(sender.id);
      const file=path.join(dir,'Bookmarks'),changed=()=>{if(!sender.isDestroyed())sender.send('chrome-bookmarks-changed',profile)};
      const id=sender.id,cleanup=()=>stop(id);
      watchFile(file,{interval:2000,persistent:false},changed);
      sender.once('destroyed',cleanup);
      watches.set(id,()=>{unwatchFile(file,changed);sender.removeListener('destroyed',cleanup)});
      return;
    }
    if(action==='read'){
      const hasBookmarks=options.bookmarks && await profileFile(dir,'Bookmarks');
      if(options.mirror && !hasBookmarks)throw Error('Waiting for Chrome bookmarks.');
      return {sites:hasBookmarks?await readBookmarks(dir):[],
        visits:options.history && await profileFile(dir,'History')?await readHistory(path.join(dir,'History')):[]};
    }
    throw Error('Unknown import request.');
  });
}
module.exports={bookmarks,readHistory,parseCSV,install,selectedProfile,profileDirectory};
