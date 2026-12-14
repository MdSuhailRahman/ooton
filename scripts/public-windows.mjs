// Build the x64 runtime from the pinned official archive, then pass the
// prepackaged directory to the standard interactive NSIS target.
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {hardenFramework} from './mac-fuses.mjs'
const [temp,config]=process.argv.slice(2)
const require=createRequire(import.meta.url)
const pkg=require('../package.json')
const {version}=pkg
const tools=path.join(temp,'tools'),modules=path.join(tools,'node_modules')
const app=path.join(temp,'windows'),out=path.join(temp,'win-out'),runtime=path.join(temp,'x64')
const run=(file,args,opts={})=>execFileSync(file,args,{stdio:'inherit',...opts})
for(const dir of [app,out,runtime]){
  fs.rmSync(dir,{recursive:true,force:true})
  fs.mkdirSync(dir,{recursive:true})
}
if(!fs.existsSync(path.join(modules,'electron-builder'))){
  fs.mkdirSync(tools,{recursive:true})
  run('npm',['install','--ignore-scripts','--no-audit','--no-fund','electron-builder@26.18.0','resedit@3.1.1'],{cwd:tools})
}
const v=pkg.devDependencies.electron
const archive='electron-v'+v+'-win32-x64.zip',zip=path.join(temp,archive)
if(!fs.existsSync(zip))run('curl',['-fLsS','--retry','2','https://github.com/electron/electron/releases/download/v'+v+'/'+archive,'-o',zip])
if(createHash('sha256').update(fs.readFileSync(zip)).digest('hex')!==require('../node_modules/electron/checksums.json')[archive])throw Error('Invalid Electron checksum')
run('unzip',['-q',zip,'-d',runtime])
const resources=path.join(runtime,'resources')
fs.unlinkSync(path.join(resources,'default_app.asar'))
run('python3',['-c','import sys,runpy,pathlib;runpy.run_path("scripts/package-windows.py")["icons"](pathlib.Path(sys.argv[1]))',app])
const resedit=await import(path.join(modules,'resedit/dist/index.js'))
const original=path.join(runtime,'electron.exe'),exe=path.join(runtime,'OOton.exe')
const pe=resedit.NtExecutable.from(fs.readFileSync(original),{ignoreCert:true})
const res=resedit.NtExecutableResource.from(pe)
const icon=path.join(app,'OOton.ico')
const icons=resedit.Data.IconFile.from(fs.readFileSync(icon)).icons.map(i=>i.data)
const group=resedit.Resource.IconGroupEntry.fromEntries(res.entries)[0]
resedit.Resource.IconGroupEntry.replaceIconsForResource(res.entries,group.id,group.lang,icons)
const vi=resedit.Resource.VersionInfo.fromEntries(res.entries)[0]
vi.setFileVersion(...version.split('.').map(Number),0,1033)
vi.setProductVersion(...version.split('.').map(Number),0,1033)
vi.setStringValues({lang:1033,codepage:1200},{FileDescription:'OOton',ProductName:'OOton',CompanyName:'OOton',InternalName:'OOton',OriginalFilename:'OOton.exe'})
vi.outputToResourceEntries(res.entries)
res.outputResource(pe)
fs.writeFileSync(exe,Buffer.from(pe.generate()))
fs.unlinkSync(original)
await hardenFramework(exe)
const src=path.join(temp,'win-app')
fs.rmSync(src,{recursive:true,force:true})
fs.mkdirSync(path.join(src,'electron'),{recursive:true})
for(const file of fs.readdirSync('electron')){
  if(!/\.(cjs|mjs|css|html|py)$/.test(file)||file==='build-assistant.cjs')continue
  fs.copyFileSync(path.join('electron',file),path.join(src,'electron',file))
}
const meta={name:pkg.name,productName:'OOton',description:pkg.description,version,main:pkg.main,author:'OOton'}
fs.writeFileSync(path.join(src,'package.json'),JSON.stringify(meta))
fs.copyFileSync(config,path.join(src,'public-channel.json'))
run(process.execPath,['scripts/build-threat-seed.cjs',path.join(src,'electron/threat-domains.txt')])
const excluded=new Set(['owner-auth','page-assistant','screen-reader','qwen-affine.dylib'])
for(const folder of ['dist','vendor/screen-ocr','node_modules/saxes','node_modules/xmlchars'])
  fs.cpSync(folder,path.join(src,folder),{recursive:true,filter:f=>!excluded.has(path.basename(f))&&!f.endsWith('.map')&&!path.basename(f).startsWith('.')})
fs.cpSync('vendor/threat-list',path.join(resources,'licenses/threat-list'),{recursive:true})
for(const dep of Object.keys(pkg.dependencies)){
  const dir=path.join('node_modules',dep)
  for(const name of fs.readdirSync(dir).filter(x=>/^license/i.test(x)))fs.copyFileSync(path.join(dir,name),path.join(resources,'licenses',dep.replace(/[\/@]/g,'_')+'.txt'))
}
run(process.execPath,[path.join(modules,'@electron/asar/bin/asar.js'),'pack',src,path.join(resources,'app.asar')])
const build={appId:pkg.build.appId,electronVersion:v,directories:{output:out},win:{...pkg.build.win,icon,signAndEditExecutable:false},
  nsis:{...pkg.build.nsis,installerIcon:icon,uninstallerIcon:icon,differentialPackage:false},
  publish:{provider:'generic',url:'https://github.com/'+pkg.publicRelease.repository+'/releases/latest/download/'}}
fs.writeFileSync(path.join(app,'package.json'),JSON.stringify({...meta,build},null,2))
run(process.execPath,[path.join(modules,'electron-builder/cli.js'),'--win','nsis','--x64','--prepackaged',runtime,'--publish','never'],{
  cwd:app,env:{...process.env,ELECTRON_BUILDER_COMPRESSION_LEVEL:'2',CSC_IDENTITY_AUTO_DISCOVERY:'false',ELECTRON_BUILDER_CACHE:path.join(temp,'builder-cache')}})
