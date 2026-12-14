// Submission secrets stay in the main process until a decision or expiry.
function installInlineLogins({ipcMain,webContents,guestOwners,normalGuest,ownedGuest,vault,gate,method,loginOrigin,randomUUID}) {
  const offers=new Map(), sequence=new Map();
  function clear(id){
    const offer=offers.get(id);
    if(offer){clearTimeout(offer.timer);offers.delete(id)}
  }
  function originOf(guest){
    try{return guest && !guest.isDestroyed() && normalGuest(guest) ? loginOrigin(guest.getURL()) : null}catch{return null}
  }
  ipcMain.handle('inline-matches',async (event,id,origin)=>{
    const guest=ownedGuest(event,id);
    if(!origin || originOf(guest)!==origin)return null;
    const frame=guest.mainFrame, rows=await vault().matches(origin);
    if(originOf(guest)!==origin || guest.mainFrame!==frame)return null;
    return {rows,method:method()};
  });
  ipcMain.on('inline-submitted',async (event,values)=>{
    const guest=event.sender,id=guest.id,owner=guestOwners.get(id),origin=originOf(guest);
    if(!owner || !origin || guest.mainFrame!==event.senderFrame || event.senderFrame.origin!==origin ||
      !values || typeof values.username!=='string'||values.username.length>1024 || !values.username.trim() ||
      typeof values.password!=='string'||!values.password||values.password.length>8192)return;
    const token=randomUUID(), username=values.username.trim(),password=values.password;
    sequence.set(id,token);clear(id);
    try{
      const mode=await vault().offerMode(origin,username,password);
      if(!mode || sequence.get(id)!==token || originOf(guest)!==origin)return;
      const host=webContents.fromId(owner);
      if(!host || host.isDestroyed())return;
      const timer=setTimeout(()=>{clear(id);if(!host.isDestroyed())host.send('inline-offer',{guestId:id,token,expired:true})},90000);
      offers.set(id,{origin,username,password,token,timer});
      host.send('inline-offer',{guestId:id,token,origin,username,mode});
    }catch{/* A locked system key store can suppress a suggestion. */}
  });
  ipcMain.handle('inline-decision',async(event,id,token,action)=>{
    const guest=ownedGuest(event,id),offer=offers.get(id);
    if(!guest || !offer || offer.token!==token || !['save','never','dismiss'].includes(action))return false;
    if(action==='dismiss'){clear(id);return true}
    const valid=()=>{if(offers.get(id)!==offer || originOf(guest)!==offer.origin)throw Error('The sign-in page changed.')};
    valid();
    if(action==='never'){await vault().never(offer.origin,valid)}
    else{
      const check=await gate.authorize(event.sender.id,'save',true);
      await vault().save(offer,()=>{check();valid()});
    }
    if(offers.get(id)===offer)clear(id);
    return true;
  });
  return guest=>{
    const id=guest.id;
    guest.on('did-navigate',()=>{const offer=offers.get(id);if(offer && originOf(guest)!==offer.origin)clear(id)});
    guest.once('destroyed',()=>{sequence.delete(id);clear(id)});
  };
}
module.exports={installInlineLogins};
