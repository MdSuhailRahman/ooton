const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {once}=require('node:events');
const root=path.resolve(__dirname,'../../dist-pwa');
async function origin(){
  const server=http.createServer((req,res)=>{
    const route=new URL(req.url,'http://localhost').pathname;
    if(route==='/fixture'||route==='/next'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Local sign-in</title><label>User<input id="username" autocomplete="username"></label><label>Password<input id="password" type="password" autocomplete="current-password"></label><a href="/next">Next</a><a href="/download" download>Download fixture</a><p style="height:1600px">Local test page</p>');return}
    if(route==='/download'){res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="deepsearch-test.txt"','Content-Length':'4'});res.end('test');return}
    if(route==='/api/discover'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({stories:[],checkedAt:0,online:false}));return}
    const f=path.resolve(root,'.'+(route==='/'?'/index.html':route));
    if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404).end();return}
    const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
    res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);
  });server.listen(0,'127.0.0.1');await once(server,'listening');
  return {url:'http://localhost:'+server.address().port,close:()=>{server.closeAllConnections();server.close()}};
}
async function address(page,url){const input=page.getByRole('textbox',{name:'Search or enter address'});await input.focus();await input.fill(url);await input.press('Enter')}
async function ceremony(){
  const b64=v=>btoa(String.fromCharCode(...new Uint8Array(v)));
  const challenge=()=>crypto.getRandomValues(new Uint8Array(32)), first=challenge(),second=challenge();
  const created=await navigator.credentials.create({publicKey:{rp:{id:location.hostname,name:'Deepsearch test'},user:{id:challenge(),name:'demo',displayName:'Test account'},challenge:first,pubKeyCredParams:[{type:'public-key',alg:-7}],authenticatorSelection:{residentKey:'required',userVerification:'required'},timeout:12000}});
  const signed=await navigator.credentials.get({publicKey:{rpId:location.hostname,challenge:second,userVerification:'required',allowCredentials:[{type:'public-key',id:created.rawId}],timeout:12000}});
  return {ids:[created.id,signed.id],first:b64(first),second:b64(second),client:b64(created.response.clientDataJSON),assertion:b64(signed.response.clientDataJSON),
    auth:b64(signed.response.authenticatorData),publicKey:b64(created.response.getPublicKey()),signature:b64(signed.response.signature)};
}
function verifyCeremony(assert,data,host){
  const buf=k=>Buffer.from(data[k],'base64');
  assert.equal(data.ids[0],data.ids[1]);
  const create=JSON.parse(buf('client')),get=JSON.parse(buf('assertion'));assert.equal(create.type,'webauthn.create');assert.equal(get.type,'webauthn.get');
  assert.equal(create.origin,host);assert.equal(get.origin,host);assert.equal(create.challenge,buf('first').toString('base64url'));assert.equal(get.challenge,buf('second').toString('base64url'));
  assert.equal(buf('auth')[32]&5,5);assert.ok(buf('auth').subarray(0,32).equals(crypto.createHash('sha256').update('localhost').digest()));
  assert.ok(crypto.verify('sha256',Buffer.concat([buf('auth'),crypto.createHash('sha256').update(buf('assertion')).digest()]),{key:buf('publicKey'),format:'der',type:'spki'},buf('signature')));
}
const authenticator={options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true,hasPrf:true,ctap2Version:'ctap2_1'}};
module.exports={origin,address,ceremony,verifyCeremony,authenticator};
