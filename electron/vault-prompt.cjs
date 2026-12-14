const {ipcRenderer} = require('electron');
window.addEventListener('DOMContentLoaded',()=>{
  const create=new URLSearchParams(location.search).get('mode')==='create';
  const phrase=document.querySelector('#phrase'), again=document.querySelector('#again input');
  if(create){
    document.querySelector('h1').textContent='Create a vault passphrase';
    phrase.minLength=12;phrase.placeholder='At least 12 characters';
    again.parentElement.hidden=false;again.required=true;
    document.querySelector('[type=submit]').textContent='Create vault';
  }
  document.querySelector('[type=button]').onclick=()=>window.close();
  again.oninput=phrase.oninput=()=>again.setCustomValidity('');
  document.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    if(create && again.value!==phrase.value){again.setCustomValidity('The passphrases must match.');again.reportValidity();return;}
    ipcRenderer.send('windows-vault-response',phrase.value);
    phrase.value=again.value='';
  };
});
