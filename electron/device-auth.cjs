const {existsSync}=require('node:fs');
const {execFile}=require('node:child_process');
const reasons={import:'import passwords into Deepsearch',unlock:'unlock Deepsearch Passwords',reveal:'show this saved password',copy:'copy this saved password',fill:'fill this login',save:'save this login',remove:'remove this item',rename:'edit this passkey reference'};
function createDeviceVerifier({platform,preferences,helper,exists=existsSync,run=(file,reason)=>new Promise((resolve,reject)=>execFile(file,[reason],{timeout:120000},err=>err?reject(err):resolve()))}){
  function method(){
    if(platform==='darwin' && preferences.canPromptTouchID())return 'Touch ID';
    if(platform==='darwin' && exists(helper()))return 'Mac authentication';
    return 'Unavailable';
  }
  async function verify(action){
    const reason=reasons[action], current=method();
    if(!reason)throw Error('Unknown verification request.');
    if(current==='Unavailable')throw Error('Device verification is unavailable. Unlock your Mac or use the mobile vault.');
    try{
      if(current==='Touch ID')await preferences.promptTouchID(reason);
      else await run(helper(),reason);
    }catch{throw Error('Verification was cancelled or unsuccessful.');}
  }
  return {method,verify};
}
module.exports={createDeviceVerifier};
