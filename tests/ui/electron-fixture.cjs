// Only this test entry substitutes hardware verification and the disposable OS key store.
const {app,session,dialog,shell}=require('electron');
const path=require('node:path'),crypto=require('node:crypto');
const auth=require('../../electron/device-auth.cjs'),vault=require('../../electron/vault.cjs');
const profile=app.commandLine.getSwitchValue('user-data-dir');
if(!profile || !path.basename(profile).startsWith('deepsearch-uitest-'))throw Error('An isolated test profile is required.');
app.setPath('userData',profile);
const profiles=require('../../electron/profiles.cjs').repository(path.join(profile,'Ooton'));
if(!require('node:fs').existsSync(path.join(profiles.directory('Default'),'profile.json'))){profiles.create({name:'Default',icon:'initial',accent:'slate'},'Default');profiles.complete('Default');}
global.testDevice={prompts:[],allow:true,opened:[],revealed:[]};
auth.createDeviceVerifier=()=>({method:()=> 'Touch ID',async verify(reason){global.testDevice.prompts.push(reason);if(!global.testDevice.allow)throw Error('Verification cancelled.')}});
const key=crypto.randomBytes(32),store=vault.createVault;
vault.createVault=file=>store(file,{
  isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'isolated-test',
  encryptString(value){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv);const out=Buffer.concat([c.update(value,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),out])},
  decryptString(data){const c=crypto.createDecipheriv('aes-256-gcm',key,data.subarray(0,12));c.setAuthTag(data.subarray(12,28));return Buffer.concat([c.update(data.subarray(28)),c.final()]).toString('utf8')}
});
dialog.showMessageBox=async()=>({response:0,checkboxChecked:false});
shell.showItemInFolder=file=>global.testDevice.revealed.push(file);
shell.openPath=async file=>{global.testDevice.opened.push(file);return ''};
app.whenReady().then(()=>session.fromPartition('persist:profile-Default').on('will-download',(_e,item)=>item.setSavePath(path.join(profile,'deepsearch-test.txt'))));
require('../../electron/main.cjs');
