const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const vm = require('node:vm')
const {createHash} = require('node:crypto')
const {execFileSync} = require('node:child_process')

test('download site publishes the exact installer bytes and checksums for available platforms', async t => {
  const fixture = await fs.mkdtemp(path.join(os.tmpdir(),'ooton-site-test-'))
  t.after(() => fs.rm(fixture,{recursive:true,force:true}))
  const site = path.join(fixture,'website')
  await fs.mkdir(path.join(site,'assets'),{recursive:true})
  await fs.mkdir(path.join(fixture,'public/art'),{recursive:true})
  await fs.writeFile(path.join(fixture,'package.json'),JSON.stringify({version:'1.2.0'}))
  await fs.writeFile(path.join(fixture,'public/art/ooton-glass.png'),'test mark')
  const prepare = path.join(site,'prepare-release.mjs')
  await fs.copyFile(path.join(__dirname,'../website/prepare-release.mjs'),prepare)
  const mac = path.join(fixture,'OOton-1.2.0.dmg')
  const win = path.join(fixture,'OOton-1.2.0-Setup.exe')
  await fs.writeFile(mac,'mac fixture')
  await fs.writeFile(win,'windows fixture')
  const readRelease = async () => {
    const context = {window:{}}
    vm.runInNewContext(await fs.readFile(path.join(site,'release.js'),'utf8'),context)
    return context.window.OOTON_RELEASE
  }
  execFileSync(process.execPath,[prepare,'--mac',mac,'--windows',win])
  const release = await readRelease()
  for (const [system,source] of [['mac',mac],['windows',win]]) {
    const file=release.platforms[system]
    const bytes=await fs.readFile(source)
    assert.deepEqual(await fs.readFile(path.join(site,file.url)),bytes)
    assert.equal(file.sha256,createHash('sha256').update(bytes).digest('hex'))
    assert.equal(file.bytes,bytes.length)
    assert.equal(file.filename,path.basename(source))
  }
  execFileSync(process.execPath,[prepare,'--mac',mac])
  const macOnly = await readRelease()
  assert.equal(macOnly.platforms.windows,undefined)
  await assert.rejects(fs.access(path.join(site,release.platforms.windows.url)),{code:'ENOENT'})
  assert.equal((await fs.readFile(path.join(site,'downloads/SHA256SUMS.txt'),'utf8')).trim(),
    macOnly.platforms.mac.sha256+'  OOton-1.2.0.dmg')
})
