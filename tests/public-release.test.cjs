const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os')
const {readUpdate,stage}=require('../electron/public-updates.cjs')
const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519')
const sha512=crypto.createHash('sha512').update('good').digest('base64')
function manifest(suffix){
  const body=['version: 1.2.1','path: OOton-1.2.1-'+suffix,'size: 4','sha512: '+sha512,''].join('\n')
  return '# OOton-ed25519 '+crypto.sign(null,Buffer.from(body),privateKey).toString('base64')+'\n'+body
}
test('public metadata is signed and bound to an exact platform, version and filename',()=>{
  for(const [platform,file] of [['darwin','Mac.dmg'],['win32','Setup.exe']]){
    const text=manifest(file)
    assert.equal(readUpdate(text,platform,publicKey).version,'1.2.1')
    assert.throws(()=>readUpdate(text.replace('1.2.1','1.2.2'),platform,publicKey))
    assert.throws(()=>readUpdate(text,platform==='darwin'?'win32':'darwin',publicKey))
    assert.throws(()=>readUpdate(manifest('../'+file),platform,publicKey))
  }
})
test('verified metadata cannot authorize a modified installer',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ooton-release-test-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  const row=readUpdate(manifest('Setup.exe'),'win32',publicKey)
  const transfer=text=>async(url,size,write)=>{
    assert.equal(url,'https://example.org/download/v1.2.1/OOton-1.2.1-Setup.exe')
    await write(Buffer.from(text));return text.length
  }
  await assert.rejects(stage('https://example.org',dir,row,transfer('evil')),/verification/)
  await fs.unlink(path.join(dir,row.file))
  const file=await stage('https://example.org',dir,row,transfer('good'))
  assert.equal(await fs.readFile(file,'utf8'),'good')
})
test('NSIS is an interactive x64 installer with a selectable install location',()=>{
  const {build}=require('../package.json')
  assert.deepEqual(build.win.target,[{target:'nsis',arch:['x64']}])
  assert.equal(build.nsis.oneClick,false)
  assert.equal(build.nsis.allowToChangeInstallationDirectory,true)
  assert.equal(build.nsis.artifactName,'OOton-$'+'{version}-Setup.exe')
})

test('public, local and locked package versions share a single release number',async()=>{
  const pkg=require('../package.json'),lock=require('../package-lock.json')
  assert.equal(Object.hasOwn(pkg.publicRelease,'version'),false)
  assert.equal(pkg.version,lock.version)
  assert.equal(pkg.version,lock.packages[''].version)
  for(const script of ['package-mac','public-windows','public-release']){
    const source=await fs.readFile(path.join(__dirname,'../scripts/'+script+'.mjs'),'utf8')
    assert.doesNotMatch(source,/publicRelease\.version|\{[^{}]*\bversion\b[^{}]*\}\s*=\s*pkg\.publicRelease\b|pkg\.version\s*=(?!=)/)
  }
})
