const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, createCipheriv, createDecipheriv } = require('node:crypto');
const { mkdtemp, readFile, writeFile, stat, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createVault, loginOrigin } = require('../electron/vault.cjs');

// Exercise the store without touching the user's system keychain.
function testStorage() {
  const key = randomBytes(32);
  return {
    isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString(text) {
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
      const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), data]);
    },
    decryptString(data) {
      const cipher = createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
      cipher.setAuthTag(data.subarray(12,28));
      return Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString('utf8');
    },
  };
}

test('saved logins persist as ciphertext, update atomically and only return metadata when listed', async t => {
  const directory = await mkdtemp(path.join(tmpdir(),'untitled-vault-test-'));
  t.after(() => rm(directory, {recursive:true,force:true}));
  const file = path.join(directory,'logins.enc'), storage = testStorage();
  const vault = createVault(file,storage);
  const payload = {origin:'https://example.com/login',username:'sample-user',password:'fixture-only-password'};
  const [row] = await Promise.all([vault.save(payload),vault.save({...payload,username:'second-user'})]);
  assert.deepEqual(Object.keys(row).sort(),['id','origin','username']);
  assert.equal(row.origin,'https://example.com');
  assert.equal((await vault.list()).length,2);
  assert.equal((await stat(file)).mode & 0o777,0o600);
  const bytes = await readFile(file);
  for (const value of [payload.username,payload.password,row.origin]) assert.equal(bytes.includes(value),false);
  const reopened = createVault(file,storage);
  assert.equal((await reopened.get(row.id)).password,payload.password);
  assert.equal((await reopened.save({...payload,password:'updated-test-value'})).id,row.id);
  assert.equal((await vault.get(row.id)).password,'updated-test-value');
  await vault.remove(row.id);
  await assert.rejects(reopened.get(row.id));
  assert.equal((await reopened.list()).length,1);
  const corrupt = Buffer.from('unreadable fixture');
  await writeFile(file,corrupt);
  await assert.rejects(vault.save(payload),/unlock/i);
  assert.deepEqual(await readFile(file),corrupt);
});
test('unavailable system encryption never creates a plaintext file', async t => {
  const directory = await mkdtemp(path.join(tmpdir(),'untitled-lock-test-'));
  t.after(() => rm(directory, {recursive:true,force:true}));
  const file = path.join(directory,'logins.enc');
  const vault = createVault(file,{isEncryptionAvailable:()=>false});
  await assert.rejects(vault.save({origin:'example.com',username:'demo',password:'fixture'}),/key store/);
  await assert.rejects(stat(file),{code:'ENOENT'});
});
test('credential scope preserves scheme and port', () => {
  assert.equal(loginOrigin('example.com/path'),'https://example.com');
  assert.equal(loginOrigin('https://example.com:9443/foo'),'https://example.com:9443');
  assert.equal(loginOrigin('http://localhost:9010/test'),'http://localhost:9010');
  for (const url of ['http://example.com','file:///tmp/test','https://person@example.com']) assert.throws(()=>loginOrigin(url));
});

test('guest autofill only writes matching, visible sign-in fields and never submits', () => {
  const vm = require('node:vm');
  const { readFileSync } = require('node:fs');
  const origin = 'https://example.com';
  const form = { action: origin + '/session', elements: [], submit: () => assert.fail('Form submitted') };
  class Input {
    constructor(type, autocomplete) { Object.assign(this,{type,autocomplete,form,isConnected:true,name:'',id:'',visible:true,events:[]}); }
    checkVisibility() { return this.visible; }
    getBoundingClientRect() { return {width:90,height:20}; }
    compareDocumentPosition() { return 4; }
    hasAttribute() { return false; }
    set value(value) { this.contents=value; }
    dispatchEvent(event) { this.events.push(event.type); return true; }
  }
  const username = new Input('text','username'), password = new Input('password','current-password');
  form.elements = [username,password];
  const location = {origin};
  const win = {addEventListener() {}}; win.top = win;
  let request, result;
  const ipcRenderer = {on(channel,fn) { if (channel==='fill-login') request=fn; }, send(channel,_ticket,status) {
    assert.equal(channel,'fill-login-result'); result=status;
  }};
  vm.runInNewContext(readFileSync(path.join(__dirname,'../electron/guest.cjs'),'utf8'), {
    require:()=>({ipcRenderer}),process:{isMainFrame:true},window:win,document:{addEventListener(){},baseURI:origin,querySelectorAll:()=>form.elements},
    location,HTMLInputElement:Input,URL,Event,Node:{DOCUMENT_POSITION_FOLLOWING:4},performance,
  });
  function fill() { request(null,{ticket:'test',origin,username:'demo',password:'disposable-value'}); return result; }
  assert.equal(fill(),'filled');
  assert.equal(username.contents,'demo'); assert.equal(password.contents,'disposable-value');
  assert.deepEqual(password.events,['input','change']);
  password.contents=undefined;
  location.origin='https://different.example';
  assert.equal(fill(),'wrong-site');
  location.origin=origin; form.action='https://different.example/login';
  assert.equal(fill(),'wrong-site');
  form.action=origin; password.autocomplete='new-password';
  assert.equal(fill(),'no-form');
  password.autocomplete='current-password'; password.visible=false;
  assert.equal(fill(),'no-form');
  assert.equal(password.contents,undefined);
  form.elements=[username];
  assert.equal(fill(),'username-filled');
  username.autocomplete='one-time-code'; assert.equal(fill(),'no-form');
  username.autocomplete='username'; password.visible=true; form.elements=[username,password];
  username.dispatchEvent=()=>{password.type='text';return true};
  assert.equal(fill(),'no-form');
  assert.equal(password.contents,undefined);
});

test('CSV bulk import requires a valid lease and preserves existing passwords on reimport',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'ds-import-vault-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const file=path.join(directory,'vault'),vault=createVault(file,testStorage());
  const {parseCSV}=require('../electron/chrome-import.cjs');
  const rows=parseCSV('name,url,username,password\nExample,https://example.org/path,student,example-secret');
  await assert.rejects(vault.importRows(rows,()=>{throw Error('Locked')}),/Locked/);
  assert.deepEqual(await vault.importRows(rows,()=>{}),{added:1,skipped:0});
  assert.deepEqual(await vault.importRows([{...rows[0],password:'different'}],()=>{}),{added:0,skipped:1});
  const [item]=await vault.list();
  assert.equal((await vault.get(item.id)).password,'example-secret');
  assert.equal((await readFile(file)).includes('example-secret'),false);
});
