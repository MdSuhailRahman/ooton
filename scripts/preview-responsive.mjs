import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
const base=path.resolve('dist-pwa')
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.wasm':'application/wasm','.webmanifest':'application/manifest+json'}
const server=createServer(async (req,res)=>{
  const route=new URL(req.url,'http://localhost').pathname
  const target=path.resolve(base,'.'+(route==='/'?'/index.html':route))
  if(!target.startsWith(base+path.sep)){res.writeHead(403).end();return}
  try{
    const file=await readFile(route==='/responsive.html'?'tests/ui/responsive.html':target)
    res.writeHead(200,{'Content-Type':types[path.extname(target)]||'application/octet-stream','Cache-Control':'no-cache'})
    res.end(file)
  }catch{res.writeHead(404).end()}
})
server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/responsive.html'))
