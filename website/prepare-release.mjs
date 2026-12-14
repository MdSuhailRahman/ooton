// Run after signing the installers. The site is static and also works from disk.
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import {parseArgs} from 'node:util'
import {fileURLToPath} from 'node:url'

const {values} = parseArgs({options: {mac:{type:'string'}, windows:{type:'string'}}})
if (!values.mac) throw new Error('Use --mac /path/to/OOton-1.2.0.dmg [--windows /path/to/OOton-1.2.0.exe]')
const website = path.dirname(fileURLToPath(import.meta.url))
const project = path.dirname(website)
const {version} = JSON.parse(await fs.readFile(path.join(project, 'package.json'), 'utf8'))
const installerDir = path.join(website,'downloads')
await fs.mkdir(installerDir,{recursive:true})
const release = {version, platforms:{}}
async function hash(filename) {
  const digest = createHash('sha256')
  for await (const block of createReadStream(filename)) digest.update(block)
  return digest.digest('hex')
}
for (const [system,input] of Object.entries(values)) {
  const extension = system === 'mac' ? '.dmg' : '.exe'
  const name = path.basename(input)
  if (!name.toLowerCase().startsWith('ooton-'+version) || path.extname(name).toLowerCase() !== extension) {
    throw new Error('Installer must be an OOton '+version+' '+extension+' file: '+name)
  }
  const filename = system === 'windows' ? 'OOton-'+version+'-Setup.exe' : 'OOton-'+version+'.dmg'
  const target = path.join(installerDir,filename)
  if (path.resolve(input) !== target) await fs.copyFile(input,target)
  const expected = await hash(input)
  if (await hash(target) !== expected) throw new Error('Checksum mismatch after copying '+filename)
  release.platforms[system] = {filename, url:'downloads/'+filename, bytes:(await fs.stat(target)).size, sha256:expected}
}
if (!values.windows) await fs.rm(path.join(installerDir,'OOton-'+version+'-Setup.exe'),{force:true})
await fs.copyFile(path.join(project,'public/art/ooton-glass.png'),path.join(website,'assets/ooton-glass.png'))
await fs.writeFile(path.join(website,'release.js'),'window.OOTON_RELEASE = '+JSON.stringify(release,null,2)+';\n')
await fs.writeFile(path.join(installerDir,'SHA256SUMS.txt'),Object.values(release.platforms).map(s=>s.sha256+'  '+s.filename).join('\n')+'\n')
console.log(Object.values(release.platforms).map(s=>s.filename+' '+s.sha256).join('\n'))
