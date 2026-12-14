const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {uuid} = require('./profiles.cjs');

const maxWallpapers = 12;
const prefix = 'data:image/webp;base64,';
const limits = {portrait: 512 * 1024, preview: 128 * 1024, wallpaper: 5 * 1024 * 1024};

// Only accept the renderer's re-encoded raster images, never paths or arbitrary URLs.
function checkPhoto(value, kind) {
  if (typeof value !== 'string' || !value.startsWith(prefix) || value.length > prefix.length + Math.ceil(limits[kind] / 3) * 4)
    throw Error('Choose a smaller JPEG, PNG or WebP photo.');
  const bytes = Buffer.from(value.slice(prefix.length), 'base64');
  if (bytes.length < 30 || bytes.length > limits[kind] || bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.readUInt32LE(4) !== bytes.length - 8 || bytes.toString('ascii', 8, 12) !== 'WEBP' ||
      !['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('ascii', 12, 16)) ||
      prefix + bytes.toString('base64') !== value) throw Error('Invalid photo.');
  return value;
}

function photoCodec(storage) {
  async function ready() {
    if (!await storage.isAsyncEncryptionAvailable() ||
        (process.platform === 'linux' && storage.getSelectedStorageBackend() === 'basic_text')) {
      throw Error('Unlock secure storage to use personal photos.');
    }
  }
  async function seal(scope, value) {
    await ready();
    return storage.encryptStringAsync(JSON.stringify({scope, value}));
  }
  async function open(scope, bytes) {
    await ready();
    const {result} = await storage.decryptStringAsync(bytes);
    const record = JSON.parse(result);
    if (record.scope !== scope) throw Error('Incorrect photo or profile.');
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
        (state.active !== null && !state.items.some(item => item.id === state.active))) throw Error('Invalid wallpaper collection.');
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
        throw Error('You can save up to 12 wallpapers per profile.');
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
      catch {
        if (action === 'select') throw Error('Could not open that wallpaper.');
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

module.exports = {photoCodec, wallpaperStore};
