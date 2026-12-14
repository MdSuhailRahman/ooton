const {ipcRenderer}=require('electron');
window.addEventListener('DOMContentLoaded',()=>{
  const image=document.querySelector('img');const close=()=>ipcRenderer.send('pip-close');
  document.querySelector('button').addEventListener('click',close);window.addEventListener('keydown',event=>{if(event.key==='Escape')close();});
  ipcRenderer.on('pip-frame',(_event,src)=>{if(typeof src==='string'&&src.startsWith('data:image/jpeg;base64,'))image.src=src;});
});
