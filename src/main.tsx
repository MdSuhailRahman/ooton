import {Capacitor} from '@capacitor/core'
import { createRoot } from 'react-dom/client'
import App from './App'

const root=createRoot(document.getElementById('root')!)
const native=window.nativeBrowser
if(native?.profiles) {
  void native.profiles.run('current').then(profile=>root.render(<App initialProfile={profile}/>),
    ()=>root.render(<App initialProfile={native.profile}/>))
} else root.render(<App />)

if(!Capacitor.isNativePlatform() && import.meta.env.MODE==='pwa' && /^https?:$/.test(location.protocol) && 'serviceWorker' in navigator){
  window.addEventListener('load',()=>{void navigator.serviceWorker.register('./sw.js').catch(()=>{})})
}
