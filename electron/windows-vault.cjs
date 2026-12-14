const {scrypt, randomBytes, timingSafeEqual, randomUUID} = require('node:crypto');
const {readFile, writeFile, link, unlink} = require('node:fs/promises');
const path = require('node:path');
const derive = require('node:util').promisify(scrypt);

async function verifyPhrase(directory, prompt) {
  const file = path.join(directory, 'vault-verifier.v1.json');
  let record;
  try { record = JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!record) {
    try {
      await require('node:fs/promises').access(path.join(directory, 'passwords.v1.enc'));
      throw Error('The verification file for this vault is missing.');
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const phrase = await prompt(!record);
  if (typeof phrase !== 'string' || !phrase.length || phrase.length > 1024 || (!record && phrase.length < 12))
    throw Error('Verification cancelled or invalid passphrase.');
  const salt = record ? Buffer.from(record.salt, 'hex') : randomBytes(16);
  const key = await derive(phrase, salt, 32, {N:65536, r:8, p:1, maxmem:96*1024*1024});
  try {
    if (record) {
      const expected = Buffer.from(record.hash, 'hex');
      if (expected.length !== key.length || !timingSafeEqual(key, expected)) throw Error('Incorrect vault passphrase.');
    } else {
      const temp = file + '.' + randomUUID();
      try {
        await writeFile(temp, JSON.stringify({salt:salt.toString('hex'), hash:key.toString('hex')}), {flag:'wx',mode:0o600});
        await link(temp,file);
      } finally { await unlink(temp).catch(()=>{}); }
    }
  } finally { key.fill(0); }
}

function installWindowsVault({ipcMain, BrowserWindow, webContents, app}) {
  const prompts = new Map();
  ipcMain.on('windows-vault-response', (event, phrase) => {
    if (event.senderFrame === event.sender.mainFrame && prompts.has(event.sender))
      prompts.get(event.sender)(phrase);
  });
  function prompt(owner, create) {
    const host = webContents.fromId(owner), parent = host && BrowserWindow.fromWebContents(host);
    if (!parent || parent.isDestroyed()) throw Error('Return to Deepsearch to verify.');
    return new Promise((resolve,reject) => {
      const win = new BrowserWindow({parent, modal:true, title:'OOton Passwords', width:440, height:325,
        show:false, resizable:false, autoHideMenuBar:true, webPreferences:{sandbox:true, contextIsolation:true,
          nodeIntegration:false, partition:'deepsearch-vault-prompt', preload:path.join(__dirname,'vault-prompt.cjs')}});
      const page = win.webContents;
      page.setWindowOpenHandler(()=>({action:'deny'}));
      page.on('will-navigate', event => event.preventDefault());
      prompts.set(page, value => {resolve(value); win.close();});
      win.once('closed',()=>{prompts.delete(page);reject(Error('Verification cancelled.'));});
      win.once('ready-to-show',()=>win.show());
      win.loadFile(path.join(__dirname,'vault-prompt.html'),{query:{mode:create?'create':'verify'}})
        .catch(()=>{if(!win.isDestroyed())win.close();});
    });
  }
  return owner => verifyPhrase(app.getPath('userData'), create=>prompt(owner,create));
}
module.exports = {verifyPhrase,installWindowsVault};
