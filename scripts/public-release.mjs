import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {createHash,createPrivateKey,createPublicKey,generateKeyPairSync,sign} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {channels,readUpdate} from '../electron/public-updates.cjs'
const root=fileURLToPath(new URL('..',import.meta.url))
process.chdir(root)
const pkg=JSON.parse(fs.readFileSync('package.json'))
const {version,publicRelease:{repository}}=pkg
if ('version' in pkg.publicRelease) throw Error('Use the package version for all release targets')
const lock=JSON.parse(fs.readFileSync('package-lock.json'))
if (version!==lock.version || version!==lock.packages[''].version) throw Error('Update package-lock.json to match the app version')
if(!/^\d+\.\d+\.\d+$/.test(version)||!/^[-\w]+\/ooton$/.test(repository))throw Error('Invalid release target')
const output=path.resolve('release','public-v'+version)
const temp=process.env.OOTON_STAGE||fs.mkdtempSync(path.join(os.tmpdir(),'ooton-dist-'))
const mac=path.join(temp,'mac')
const config=path.join(temp,'public-channel.json')
const run=(file,args,env={})=>execFileSync(file,args,{stdio:'inherit',env:{...process.env,...env}})
fs.mkdirSync(output,{recursive:true})
fs.mkdirSync('.ooton-build',{recursive:true,mode:0o700})
const keyFile='.ooton-build/public-release.pem'
if(!fs.existsSync(keyFile)){
  const pair=generateKeyPairSync('ed25519')
  fs.writeFileSync(keyFile,pair.privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600,flag:'wx'})
}
const stat=fs.lstatSync(keyFile)
if(!stat.isFile()||stat.uid!==process.getuid()||(stat.mode&0o077))throw Error('Unsafe signing file')
const key=createPrivateKey(fs.readFileSync(keyFile))
const publicKey=createPublicKey(key).export({type:'spki',format:'pem'})
fs.writeFileSync(config,JSON.stringify({repository,publicKey}))
function artifact(platform){return 'OOton-'+version+'-'+channels[platform].suffix}
function publishMetadata(platform){
  const name=artifact(platform)
  const bytes=fs.readFileSync(path.join(output,name))
  const hash=createHash('sha512').update(bytes).digest('base64')
  const body=['version: '+version,'files:','  - url: '+name,'    sha512: '+hash,'    size: '+bytes.length,
    'path: '+name,'sha512: '+hash,'size: '+bytes.length,"releaseDate: '"+new Date().toISOString()+"'",''].join('\n')
  const text='# OOton-ed25519 '+sign(null,Buffer.from(body),key).toString('base64')+'\n'+body
  readUpdate(text,platform,publicKey)
  fs.writeFileSync(path.join(output,channels[platform].manifest),text)
  console.log('Verified',name,bytes.length,'bytes')
}
const target=process.argv[2]||'both'
if(target==='both'||target==='mac'){
  const env={DEEPSEARCH_RELEASE_DIR:mac,OOTON_PUBLIC_CONFIG:config}
  run(process.execPath,['scripts/package-mac.mjs'],env)
  run('python3',['scripts/package-dmg.py',path.join(output,artifact('darwin'))],env)
  publishMetadata('darwin')
}
if(target==='both'||target==='win'){
  run(process.execPath,['scripts/public-windows.mjs',temp,config])
  fs.copyFileSync(path.join(temp,'win-out',artifact('win32')),path.join(output,artifact('win32')))
  publishMetadata('win32')
}
if(!process.env.OOTON_STAGE)fs.rmSync(temp,{recursive:true,force:true})
