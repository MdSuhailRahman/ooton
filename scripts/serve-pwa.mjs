import http from 'node:http'
import {createReadStream} from 'node:fs'
import {stat} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import news from '../electron/news.cjs'
const root=fileURLToPath(new URL('../dist-pwa/',import.meta.url))
const feed=news.createNews({directory:path.join(os.tmpdir(),'deepsearch-public-news'),fetchURL:fetch})
const types={'.js':'text/javascript','.html':'text/html; charset=utf-8','.css':'text/css','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.json':'application/json'}
const server=http.createServer(async(req,res)=>{
  try{
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return}
    const url=new URL(req.url,'http://localhost'), route=decodeURIComponent(url.pathname)
    if(route==='/api/discover'){
      const edition=await feed.refresh()
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(req.method==='HEAD'?undefined:JSON.stringify(edition));return
    }
    const file=path.resolve(root,'.'+(route==='/'?'/index.html':route))
    if(!file.startsWith(root) || !(await stat(file)).isFile()){res.writeHead(404).end();return}
    res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':file.includes('/assets/')?'public,max-age=31536000,immutable':'no-cache'})
    if(req.method==='HEAD')res.end();else createReadStream(file).on('error',()=>res.destroy()).pipe(res)
  }catch{res.writeHead(404).end()}
})
server.listen(Number(process.env.PORT||4173),process.env.HOST||'127.0.0.1',()=>console.log('Deepsearch PWA at http://'+(process.env.HOST||'127.0.0.1')+':'+server.address().port))
