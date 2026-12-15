import {createHash} from 'node:crypto'
import {cp,readFile,readdir,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const base=fileURLToPath(new URL('../dist-pwa',import.meta.url))
async function files(dir){
  const entries=await readdir(dir,{withFileTypes:true})
  const parts=await Promise.all(entries.map(e=>e.isDirectory()?files(path.join(dir,e.name)):e.name==='sw.js'?[]:[path.join(dir,e.name)]))
  return parts.flat()
}
const tutor=path.join(base,'tutor')
await cp(new URL('../vendor/mobile-tutor/',import.meta.url),tutor,{recursive:true})
const runtime=new URL('../node_modules/onnxruntime-web/dist/',import.meta.url)
for(const [from,to] of [['ort.wasm.min.mjs','runtime.js'],['ort-wasm-simd-threaded.mjs','module.js'],['ort-wasm-simd-threaded.wasm','ort-wasm-simd-threaded.wasm']])
  await cp(new URL(from,runtime),path.join(tutor,to))
const index=path.join(base,'index.html')
await writeFile(index,(await readFile(index,'utf8')).replace("script-src 'self';","script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:;"))
const paths=(await files(base)).sort()
const template=await readFile(new URL('./pwa-worker.template.js',import.meta.url),'utf8')
const hash=createHash('sha256').update(template)
for(const file of paths)hash.update(path.relative(base,file)).update('\0').update(await readFile(file)).update('\0')
const assets=paths.map(f=>path.relative(base,f).split(path.sep).join('/'))
if(!assets.includes('manifest.webmanifest')||!assets.includes('index.html'))throw Error('Incomplete PWA build')
await writeFile(path.join(base,'sw.js'),template.replace('__VERSION__',JSON.stringify(hash.digest('hex').slice(0,20))).replace('__FILES__',JSON.stringify(assets)))
