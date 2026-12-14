// The signature covers the whole YAML body, including the platform and hash.
const {createHash,verify}=require('node:crypto')
const {newer}=require('./local-release.cjs')
const path=require('node:path')
const fs=require('node:fs/promises')
const channels={win32:{manifest:'latest.yml',suffix:'Setup.exe'},darwin:{manifest:'latest-mac.yml',suffix:'Mac.dmg'}}
function readUpdate(text,platform,publicKey){
  const first=text.indexOf('\n')
  const signature=text.slice(0,first).match(/^# OOton-ed25519 ([a-zA-Z0-9+/]{86}==)$/)
  const body=text.slice(first+1)
  if(!signature||!verify(null,Buffer.from(body),publicKey,Buffer.from(signature[1],'base64')))throw Error('Invalid signature')
  function field(key){
    const rows=body.split('\n').filter(line=>line.startsWith(key+': '))
    if(rows.length!==1)throw Error('Invalid fields')
    return rows[0].slice(key.length+2)
  }
  const version=field('version'),file=field('path'),sha512=field('sha512'),size=Number(field('size'))
  if(!newer(version,'0.0.0')||file!=='OOton-'+version+'-'+channels[platform].suffix||
    !/^[a-zA-Z0-9+/]{86}==$/.test(sha512)||!Number.isSafeInteger(size)||size<1||size>536870912)
    throw Error('Invalid metadata')
  return {version,file,sha512,size}
}
async function download(url,limit,consume){
  const response=await fetch(url,{signal:AbortSignal.timeout(limit>16384?600000:20000),credentials:'omit'})
  if(!response.ok||new URL(response.url).protocol!=='https:')throw Error('Unavailable update')
  let count=0
  for await(const bytes of response.body){
    count+=bytes.length
    if(count>limit)throw Error('Oversize update')
    await consume(bytes)
  }
  return count
}
async function stage(base,dir,row,transfer=download){
  const file=path.join(dir,row.file)
  const writer=await fs.open(file,'wx',0o600)
  const hash=createHash('sha512')
  try{
    const size=await transfer(base+'/download/v'+row.version+'/'+row.file,row.size,async bytes=>{
      hash.update(bytes)
      await writer.writeFile(bytes)
    })
    if(size!==row.size||hash.digest('base64')!==row.sha512)throw Error('Installer verification failed')
    return file
  }finally{await writer.close()}
}
function configurePublic({app,config,dialog,shell,hasTransfers}){
  const base='https://github.com/'+config.repository+'/releases'
  const platform=process.platform
  const message=options=>dialog.showMessageBox({buttons:['OK'],...options})
  let busy=false,notified=''
  async function check(manual=true){
    if(busy)return
    busy=true
    let dir
    try{
      const chunks=[]
      await download(base+'/latest/download/'+channels[platform].manifest,16384,bytes=>chunks.push(bytes))
      const row=readUpdate(Buffer.concat(chunks).toString('utf8'),platform,config.publicKey)
      if(!newer(row.version,app.getVersion())){
        if(manual)await message({message:'OOton is up to date.'})
        return
      }
      if(!manual&&row.version===notified)return
      notified=row.version
      const answer=await message({message:'OOton '+row.version+' is available.',
        detail:'Download and verify the installer, then open it to finish updating. Save your work before continuing.',
        buttons:['Later','Download and Open'],defaultId:0,cancelId:0})
      if(answer.response!==1)return
      dir=await fs.mkdtemp(path.join(app.getPath('temp'),'ooton-update-'))
      const file=await stage(base,dir,row)
      if(hasTransfers()){
        await message({message:'Finish current downloads and check again.'})
        return
      }
      if(await shell.openPath(file))throw Error('Cannot open installer')
      dir=null
    }catch{
      if(manual)await message({message:'OOton couldn’t retrieve or verify the update. Your installation is unchanged.'})
    }finally{
      busy=false
      if(dir)await fs.rm(dir,{recursive:true,force:true}).catch(()=>{})
    }
  }
  const timer=setInterval(()=>void check(false),4*60*60*1000)
  timer.unref()
  app.once('will-quit',()=>clearInterval(timer))
  void check(false)
  return ()=>void check(true)
}
module.exports={readUpdate,channels,stage,configurePublic}
