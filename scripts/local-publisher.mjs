// Build-only. No publisher secret goes in the app, source ZIP or update folder.
import path from 'node:path'
import {homedir} from 'node:os'
import {lstat, mkdir, open, readFile, stat, writeFile} from 'node:fs/promises'
import {constants} from 'node:fs'
import {generateKeyPairSync,createPrivateKey,createPublicKey,sign} from 'node:crypto'
import releases from '../electron/local-release.cjs'

export async function publisher(root,release) {
  const folder=path.relative(homedir(),release)
  if (!folder || folder.split(path.sep).includes('..') || path.isAbsolute(folder))
    throw Error('Local OOton updates require a release folder under your home directory.')
  const directory=path.join(root,'.ooton-build')
  await mkdir(directory,{recursive:true,mode:0o700})
  const parent=await lstat(directory)
  if(!parent.isDirectory() || parent.uid!==process.getuid() || (parent.mode & 0o077))
    throw Error('Use an owner-only local signing directory.')
  const keyFile=path.join(directory,'publisher.pem')
  const published=path.join(release,releases.manifestName)
  let previous
  try { previous=await readFile(published,'utf8') } catch(e) { if(e.code!=='ENOENT')throw e }
  if(!previous) {
    try {
      const pair=generateKeyPairSync('ed25519')
      await writeFile(keyFile,pair.privateKey.export({format:'pem',type:'pkcs8'}),{flag:'wx',mode:0o600})
    } catch(e) { if(e.code!=='EEXIST')throw e }
  }
  const handle=await open(keyFile,constants.O_RDONLY|constants.O_NOFOLLOW)
  let privateKey
  try {
    const info=await handle.stat()
    if(!info.isFile() || info.uid!==process.getuid() || (info.mode & 0o077))throw Error('Local signing key permissions are unsafe.')
    privateKey=createPrivateKey(await handle.readFile())
  } finally {await handle.close()}
  const publicKey=createPublicKey(privateKey).export({format:'pem',type:'spki'})
  if(previous)releases.readManifest(previous,publicKey)
  return {
    config:{publicKey,folder},
    async write(stage,app,version) {
      if(previous && releases.newer(releases.readManifest(previous,publicKey).version,version))
        throw Error('The local channel already has a newer version.')
      const archive=path.join(stage,releases.archiveName)
      const payload=JSON.stringify({format:1,platform:'darwin-arm64',bundle:releases.bundle,version,
        size:(await stat(archive)).size,sha256:await releases.sha256(archive),cdhash:await releases.codeHash(app)})
      const signed=JSON.stringify({payload,signature:sign(null,Buffer.from(payload),privateKey).toString('base64')})
      releases.readManifest(signed,publicKey)
      await writeFile(path.join(stage,releases.manifestName),signed,{flag:'wx'})
    }
  }
}
