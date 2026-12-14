const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function loginOrigin(input) {
  if (typeof input !== 'string' || input.length > 4096) throw new Error('Enter a valid website.');
  let url;
  try { url = new URL(input.includes('://') ? input : 'https://' + input); }
  catch { throw new Error('Enter a valid website.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) {
    throw new Error('Use an HTTPS website or a local development site.');
  }
  return url.origin;
}

// Serialize the complete read/modify/rename transaction. Only encrypted bytes touch disk.
function createVault(file, storage) {
  let tail = Promise.resolve();
  async function read() {
    let bytes;
    try { bytes = await fs.readFile(file); }
    catch (err) { if (err.code === 'ENOENT') return []; throw err; }
    try {
      const items = JSON.parse(storage.decryptString(bytes));
      if (!Array.isArray(items)) throw new Error();
      return items;
    } catch { throw new Error('Could not unlock saved passwords. Check Keychain access and try again.'); }
  }
  function access(task) {
    const operation = tail.then(async () => {
      if (!storage.isEncryptionAvailable() || (process.platform === 'linux' && storage.getSelectedStorageBackend() === 'basic_text')) {
        throw new Error('Unlock the system key store to use saved passwords.');
      }
      return task(await read());
    });
    tail = operation.catch(() => {});
    return operation;
  }
  async function write(items) {
    const bytes = storage.encryptString(JSON.stringify(items));
    const temp = file + '.' + randomUUID() + '.tmp';
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    try {
      await fs.writeFile(temp, bytes, { flag: 'wx', mode: 0o600 });
      await fs.rename(temp, file);
    } finally { await fs.rm(temp, { force: true }); }
  }
  function entry(items, id) {
    const row = items.find(item => item.kind !== 'never' && item.id === id);
    if (!row) throw new Error('This saved password is no longer available.');
    return row;
  }
  const summary = ({id,origin,username,kind,rp,selectedAt}) => kind === 'passkey' ? {id,origin,username,kind,rp,selectedAt} : {id,origin,username};
  return {
    importRows: (rows, check) => access(async items => {
      check();
      const keys = new Set(items.filter(r=>r.kind!=='passkey').map(r=>JSON.stringify([r.origin,r.username])));
      const fresh=[];
      for(const row of rows){
        let origin;
        try { origin=loginOrigin(row.origin) } catch { continue }
        if(typeof row.username!=='string' || row.username.length>1024 || !row.password || row.password.length>8192)continue;
        const username=row.username.trim(),key=JSON.stringify([origin,username]);
        if(keys.has(key))continue;
        keys.add(key);fresh.push({id:randomUUID(),origin,username,password:row.password});
      }
      check();
      if(fresh.length)await write([...items,...fresh]);
      return {added:fresh.length,skipped:rows.length-fresh.length};
    }),
    matches: origin=>access(items=>items.filter(row=>row.origin===origin && !['never','passkey'].includes(row.kind)).map(summary)),
    offerMode:(origin,username,password)=>access(items=>{
      if(items.some(row=>row.kind==='never' && row.origin===origin))return null;
      const prior=items.find(row=>row.origin===origin && row.username===username && !['never','passkey'].includes(row.kind));
      return prior ? (prior.password===password?null:'update') : 'save';
    }),
    never:(origin,check)=>access(async items=>{check();if(!items.some(row=>row.kind==='never' && row.origin===origin))await write([...items,{kind:'never',origin}])}),
    list: () => access(items => items.filter(row=>row.kind!=='never').map(summary)),
    get: id => access(items => { const row = entry(items,id); if (row.kind === 'passkey') throw Error('Passkeys are managed by the authenticator.'); return row; }),
    remember: row => access(async items => { if (row.kind !== 'passkey') throw Error('Invalid passkey reference.'); await write([row,...items.filter(i=>i.id!==row.id)]); }),
    rename: ({id,username},check=()=>{}) => access(async items => { check(); const row=entry(items,id); if (row.kind!=='passkey' || typeof username!=='string' || username.length>1024) throw Error('Invalid passkey label.'); row.username=username.trim(); await write(items); return summary(row); }),
    save: (input,check=()=>{}) => access(async items => {
      check();
      const prior = input?.id ? entry(items,input.id) : null;
      if (prior?.kind === 'passkey') throw Error('Use Edit label for passkeys.');
      input = {...input,password:input?.password || prior?.password};
      const origin = loginOrigin(input?.origin);
      if (typeof input.username !== 'string' || input.username.length > 1024 ||
          typeof input.password !== 'string' || !input.password.length || input.password.length > 8192) {
        throw new Error('Enter a valid username and password.');
      }
      const username = input.username.trim();
      const match = items.find(row => row.kind !== 'passkey' && row.origin === origin && row.username === username);
      if (prior && match && prior.id!==match.id) throw Error('This login already exists.');
      const existing = prior || match;
      const row = {id: existing?.id || randomUUID(), origin, username, password: input.password};
      await write(existing ? items.map(item => item.id === row.id ? row : item) : [...items, row]);
      return summary(row);
    }),
    remove: (id,check=()=>{}) => access(async items => { check(); entry(items, id); await write(items.filter(row => row.id !== id)); }),
  };
}

module.exports = { createVault, loginOrigin };
