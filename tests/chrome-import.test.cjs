const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {DatabaseSync}=require('node:sqlite');
const {bookmarks,readHistory,parseCSV}=require('../electron/chrome-import.cjs');

test('bookmark folders and duplicate locations survive import, unsafe URLs are filtered',()=>{
  const site={type:'url',name:'Example',url:'https://example.org'};
  const result=bookmarks({roots:{bar:{type:'folder',name:'Bookmarks bar',children:[site,{type:'folder',name:'Work',children:[site,{...site,url:'javascript:alert(1)'}]}]}}});
  assert.deepEqual(result,[{title:'Example',url:'https://example.org/',folders:[['Bookmarks bar'],['Bookmarks bar','Work']]}]);
});
test('SQLite snapshot includes committed WAL visits with Chrome holding a write transaction',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ds-history-test-'));
  const file=path.join(dir,'History'),db=new DatabaseSync(file);
  t.after(async()=>{db.close();await fs.rm(dir,{recursive:true,force:true})});
  db.exec("PRAGMA journal_mode=WAL;CREATE TABLE urls(id INTEGER,url TEXT,title TEXT,last_visit_time INTEGER);CREATE TABLE visits(url INTEGER,visit_time INTEGER);INSERT INTO urls VALUES(1,'https://example.org','Example',11644473602000000);INSERT INTO visits VALUES(1,11644473601000000),(1,11644473602000000),(1,11644473602000000);BEGIN IMMEDIATE;INSERT INTO visits VALUES(1,11644473603000000)");
  assert.deepEqual(await readHistory(file),[{url:'https://example.org/',title:'Example',time:2000,times:[2000,1000]}]);
});
test('Chrome CSV supports quoted commas, escaped quotes, BOM and multiline passwords',()=>{
  const csv='\ufeffname,url,username,password,note\r\nExample,https://example.org,"last,first","a""b\nc",\r\n';
  assert.deepEqual(parseCSV(csv),[{origin:'https://example.org',username:'last,first',password:'a"b\nc'}]);
  assert.throws(()=>parseCSV('username,password\nu,p'));
  assert.throws(()=>parseCSV('url,username,password\nx,y,"z'));
});

test('folder picker accepts an actual Chrome profile and rejects unrelated folders and symlinks', async t => {
  const {selectedProfile,profileDirectory}=require('../electron/chrome-import.cjs');
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'ds-profile-'));
  t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  const root=path.join(temp,'Chrome'), profile=path.join(root,'Profile 1');
  await fs.mkdir(profile,{recursive:true});
  await fs.symlink(profile,path.join(root,'Default'));
  assert.equal(await selectedProfile(profile,root),'Profile 1');
  assert.equal(await profileDirectory('Profile 1',root),profile);
  await assert.rejects(selectedProfile(path.join(temp,'Profile 1'),root));
  await assert.rejects(selectedProfile(path.join(root,'Default'),root));
  await assert.rejects(profileDirectory('../Default',root));
});
