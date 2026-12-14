const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID, randomBytes, createCipheriv, createDecipheriv} = require('node:crypto');
const {uuid,validId} = require('./profiles.cjs');

const maxWallpapers = 12;
const magic = Buffer.from('OOtonPhoto01');
const ivSize = 12, tagSize = 16;

function problem(code) {
  return Object.assign(Error('OOton photo storage'), {photoCode:code});
}

// Only fixed error codes cross the IPC boundary. In particular, filesystem
// errors may include personal paths and Keychain errors may include a service.
function publicPhotoError(error) {
  let code = error?.photoCode;
  if (['ENOSPC','EDQUOT'].includes(error?.code)) code = 'SPACE';
  if (['EPERM','EACCES','EROFS'].includes(error?.code)) code = 'PERMISSION';
  if (error?.code === 'ENOENT') code = 'MISSING';
  if (error?.message === 'Enter a name of 1–40 characters.') code = 'NAME';
  return Error('OOTON_PHOTO_' + (code || 'STORE'));
}
const prefix = 'data:image/webp;base64,';
const limits = {portrait: 512 * 1024, preview: 128 * 1024, wallpaper: 5 * 1024 * 1024};

// Only accept the renderer's re-encoded raster images, never paths or arbitrary URLs.
function checkPhoto(value, kind) {
  if (typeof value !== 'string' || !value.startsWith(prefix) || value.length > prefix.length + Math.ceil(limits[kind] / 3) * 4)
    throw problem('IMAGE');
  const bytes = Buffer.from(value.slice(prefix.length), 'base64');
  if (bytes.length < 30 || bytes.length > limits[kind] || bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.readUInt32LE(4) !== bytes.length - 8 || bytes.toString('ascii', 8, 12) !== 'WEBP' ||
      !['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('ascii', 12, 16)) ||
      prefix + bytes.toString('base64') !== value) throw problem('IMAGE');
  return value;
}

function photoCodec(storage, photoKey) {
  // Packaged Macs use a separate login Keychain item per profile. Keep the
  // original format readable, including on systems where only sync reads work.
  async function legacyOpen(bytes) {
    if (process.platform === 'linux' && storage.getSelectedStorageBackend() === 'basic_text')
      throw problem('KEYCHAIN');
    try {
      if (await storage.isAsyncEncryptionAvailable()) {
        const {result} = await storage.decryptStringAsync(bytes);
        if (typeof result === 'string') return result;
      }
    } catch { /* Electron 45 also supports older macOS storage keys. */ }
    if (process.platform === 'darwin' && storage.isEncryptionAvailable?.()) {
      try { return storage.decryptString(bytes); } catch { /* Report a safe error. */ }
    }
    throw problem('KEYCHAIN');
  }

  async function withKey(scope, create, operation) {
    const id = scope.split('/')[0];
    if (!validId(id) || !photoKey) throw problem('KEYCHAIN');
    let key;
    try {
      key = await photoKey(id,create);
      if (!Buffer.isBuffer(key) || key.length !== 32) throw problem('KEYCHAIN');
    } catch (status) {
      if (status?.photoCode) throw status;
      if (status === -25300) throw problem('MISSING_KEY');
      throw problem('KEYCHAIN');
    }
    try { return operation(key); }
    finally { key.fill(0); }
  }

  async function seal(scope, value) {
    if (photoKey) return withKey(scope,true,key=>{
      const iv = randomBytes(ivSize);
      const cipher = createCipheriv('aes-256-gcm',key,iv,{authTagLength:tagSize});
      cipher.setAAD(Buffer.concat([magic, Buffer.from(scope)]));
      const data = cipher.update(JSON.stringify(value),'utf8');
      const tail = cipher.final();
      return Buffer.concat([magic,iv,data,tail,cipher.getAuthTag()]);
    });
    try {
      if (await storage.isAsyncEncryptionAvailable() &&
          !(process.platform === 'linux' && storage.getSelectedStorageBackend() === 'basic_text'))
        return await storage.encryptStringAsync(JSON.stringify({scope, value}));
    } catch { /* No plaintext fallback. */ }
    throw problem('KEYCHAIN');
  }

  async function open(scope, bytes) {
    if (bytes.subarray(0,magic.length).equals(magic)) {
      const start = magic.length + ivSize;
      if (bytes.length <= start + tagSize) throw problem('DAMAGED');
      return withKey(scope,false,key=>{
        try {
          const decipher = createDecipheriv('aes-256-gcm',key,bytes.subarray(magic.length,start),{authTagLength:tagSize});
          decipher.setAAD(Buffer.concat([magic,Buffer.from(scope)]));
          decipher.setAuthTag(bytes.subarray(-tagSize));
          const value = Buffer.concat([decipher.update(bytes.subarray(start,-tagSize)),decipher.final()]);
          return JSON.parse(value.toString('utf8'));
        } catch { throw problem('DAMAGED'); }
      });
    }
    const record = JSON.parse(await legacyOpen(bytes));
    if (record.scope !== scope) throw problem('DAMAGED');
    return record.value;
  }
  return {
    seal, open,
    async savePortrait(id, photo) {
      if (photo == null) return photo;
      const bytes = await seal(id + '/portrait', checkPhoto(photo, 'portrait'));
      return bytes.toString('base64');
    },
    async withPortrait(profile, encoded) {
      if (!encoded) return profile;
      try {
        const value = await open(profile.id + '/portrait', Buffer.from(encoded, 'base64'));
        return {...profile, photo:checkPhoto(value, 'portrait')};
      } catch {
        // A locked keychain must not block startup or erase a saved portrait.
        return {...profile, photoLocked:true};
      }
    },
  };
}

async function atomicWrite(file, bytes) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(temp, bytes, {flag:'wx', mode:0o600});
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, {force:true}).catch(() => {});
  }
}

function wallpaperStore(directory, profileId, codec) {
  const folder = path.join(directory, 'Wallpapers');
  const index = path.join(folder, 'collection.enc');
  const scope = profileId + '/wallpapers/';
  const file = id => path.join(folder, id + '.enc');
  let tail = Promise.resolve();
  let revision = 0;
  async function load() {
    let data;
    try { data = await fs.readFile(index); }
    catch (error) {
      if (error.code === 'ENOENT') return {active:null, items:[]};
      throw error;
    }
    const state = await codec.open(scope + 'index', data);
    if (!Array.isArray(state.items) || state.items.length > maxWallpapers ||
        state.items.some(item => typeof item.id !== 'string' || !uuid.test(item.id) || !checkPhoto(item.preview, 'preview')) ||
        (state.active !== null && !state.items.some(item => item.id === state.active))) throw problem('DAMAGED');
    return state;
  }
  async function picture(id) {
    if (!id) return null;
    return checkPhoto(await codec.open(scope + id, await fs.readFile(file(id))), 'wallpaper');
  }
  async function run(action, input) {
    const state = await load();
    const added = [];
    let removed, photo;
    if (action === 'add') {
      if (!Array.isArray(input) || !input.length || input.length + state.items.length > maxWallpapers)
        throw problem('LIMIT');
      for (const item of input) {
        const id = randomUUID();
        const preview = checkPhoto(item.preview, 'preview');
        added.push({id, image:checkPhoto(item.image, 'wallpaper')});
        state.items.push({id, preview});
      }
      state.active = added[0].id;
      photo = added[0].image;
    } else if (action === 'select' && input === null) {
      state.active = null;
    } else if (action === 'select' || action === 'remove') {
      const position = state.items.findIndex(item => item.id === input);
      if (position < 0) throw Error('Choose an available wallpaper.');
      if (action === 'select') state.active = input;
      else {
        removed = state.items.splice(position, 1)[0].id;
        if (removed === state.active) state.active = (state.items[position] || state.items[0])?.id ?? null;
      }
    } else if (action !== 'read') throw Error('Unknown wallpaper action.');

    let unavailable = false;
    if (!photo) {
      try { photo = await picture(state.active); }
      catch (error) {
        if (action === 'select') throw error;
        unavailable = true;
      }
    }
    if (action !== 'read') {
      await fs.mkdir(folder, {recursive:true, mode:0o700});
      try {
        for (const item of added) await atomicWrite(file(item.id), await codec.seal(scope + item.id, item.image));
        await atomicWrite(index, await codec.seal(scope + 'index', state));
      } catch (error) {
        await Promise.allSettled(added.map(item => fs.rm(file(item.id), {force:true})));
        throw error;
      }
      revision++;
      if (removed) await fs.rm(file(removed), {force:true}).catch(() => {});
    }
    return {...state, photo, unavailable, revision};
  }
  // Serialize reads and writes from every window attached to this profile.
  return (action, input) => {
    const next = tail.then(() => run(action, input));
    tail = next.catch(() => {});
    return next;
  };
}

module.exports = {photoCodec, wallpaperStore, publicPhotoError};
