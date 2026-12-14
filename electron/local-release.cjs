const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const {createHash, createPublicKey, verify} = require('node:crypto');
const {execFile} = require('node:child_process');
const run = require('node:util').promisify(execFile);

const manifestName = 'OOton-update.json';
const archiveName = 'OOton-mac-arm64.zip';
const bundle = 'local.ooton.browser';
const versionRE = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
function newer(candidate, current) {
  if (![candidate,current].every(v=>typeof v === 'string' && versionRE.test(v))) throw Error('Invalid version');
  const other=current.split('.').map(Number);
  for (const [i,n] of candidate.split('.').map(Number).entries()) if (n!==other[i]) return n>other[i];
  return false;
}
function readManifest(text, publicKey) {
  const {payload, signature} = JSON.parse(text);
  if (typeof payload!=='string' || typeof signature!=='string' || text.length>16384) throw Error('Invalid update');
  const key = createPublicKey(publicKey);
  if (key.asymmetricKeyType!=='ed25519' || !verify(null,Buffer.from(payload),key,Buffer.from(signature,'base64')))
    throw Error('Untrusted update');
  const row = JSON.parse(payload);
  if (row.format!==1 || row.bundle!==bundle || row.platform!=='darwin-arm64' ||
      !Number.isSafeInteger(row.size) || row.size<=0 || row.size>1024**3 ||
      typeof row.sha256!=='string' || !/^[0-9a-f]{64}$/.test(row.sha256) ||
      typeof row.cdhash!=='string' || !/^[0-9a-f]{40}$/.test(row.cdhash) ||
      typeof row.version!=='string' || !versionRE.test(row.version)) throw Error('Invalid release data');
  return row;
}
async function regular(file,limit,exact=false) {
  const fd = await fsp.open(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try {
    const stat = await fd.stat();
    if (!stat.isFile() || stat.size>limit || (exact && stat.size!==limit)) throw Error('Unexpected file size');
    return fd;
  } catch (error) { await fd.close(); throw error; }
}
async function latest(folder,publicKey) {
  const fd=await regular(path.join(folder,manifestName),16384);
  try { return readManifest(await fd.readFile('utf8'),publicKey); }
  finally { await fd.close(); }
}
async function sha256(file) {
  const hash=createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
async function codeHash(app) {
  const {stderr} = await run('/usr/bin/codesign',['--display','--verbose=4',app]);
  const match = /^CDHash=([a-f0-9]{40})$/m.exec(stderr);
  if (!match) throw Error('Missing code signature');
  return match[1];
}
async function validateApp(app,row,publicKey) {
  if (!(await fsp.lstat(app)).isDirectory()) throw Error('Expected an app bundle');
  await run('/usr/bin/codesign',['--verify','--strict','--deep',app]);
  const {stdout}=await run('/usr/bin/plutil',['-convert','json','-o','-',path.join(app,'Contents/Info.plist')]);
  const info=JSON.parse(stdout);
  const config=JSON.parse(await fsp.readFile(path.join(app,'Contents/Resources/app/local-channel.json'),'utf8'));
  if (info.CFBundleIdentifier!==bundle || info.CFBundleShortVersionString!==row.version ||
      info.CFBundleExecutable!=='OOton' || config.publicKey!==publicKey || await codeHash(app)!==row.cdhash)
    throw Error('Incompatible update');
  await run('/usr/bin/lipo',['-verify_arch','arm64',path.join(app,'Contents/MacOS/OOton')]);
}
async function stageUpdate(folder,cache,row,publicKey) {
  await fsp.mkdir(cache,{recursive:true,mode:0o700});
  const dir=await fsp.mkdtemp(path.join(cache,'pending-'));
  const archive=path.join(dir,archiveName), app=path.join(dir,'OOton.app');
  try {
    // Copy to a private directory first. Only unpack the bytes we verified.
    const fd=await regular(path.join(folder,archiveName),row.size,true);
    try {
      await require('node:stream/promises').pipeline(
        fd.createReadStream({start:0,end:row.size-1,autoClose:false}),
        fs.createWriteStream(archive,{flags:'wx',mode:0o600}));
    } finally { await fd.close(); }
    if (await sha256(archive)!==row.sha256) throw Error('Update did not match its signature');
    await run('/usr/bin/ditto',['-x','-k','--qtn',archive,dir]);
    await fsp.unlink(archive);
    await validateApp(app,row,publicKey);
    return {dir,app};
  } catch (error) {
    await fsp.rm(dir,{recursive:true,force:true}).catch(()=>{});
    throw error;
  }
}
module.exports={manifestName,archiveName,bundle,newer,readManifest,latest,sha256,codeHash,validateApp,stageUpdate};
