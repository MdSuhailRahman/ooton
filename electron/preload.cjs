const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('nativeBrowser', {
  isElectron: true,
  ...(process.argv.includes('--ooton-local-updates') && {updates:{
    run:(action,value)=>ipcRenderer.invoke('software-update',action,value),
    subscribe(fn){
      const cb=(_,state)=>fn(state);
      ipcRenderer.on('software-update-state',cb);
      return ()=>ipcRenderer.removeListener('software-update-state',cb);
    }
  }}),
  whenWindowShown: () => ipcRenderer.invoke('window-shown'),
  profile: JSON.parse(decodeURIComponent(process.argv.find(a=>a.startsWith('--ooton-context=')).slice('--ooton-context='.length))),
  wallpapers: {
    run:(action,value)=>ipcRenderer.invoke('personal-wallpapers',action,value),
    subscribe(fn) {
      const cb=(_,state)=>fn(state);
      ipcRenderer.on('wallpapers-changed',cb);
      return ()=>ipcRenderer.removeListener('wallpapers-changed',cb);
    }
  },
  profiles: {
    run:(action,value)=>ipcRenderer.invoke('profile-action',action,value),
    subscribe(fn){const cb=(_,p)=>fn(p);ipcRenderer.on('profile-changed',cb);return ()=>ipcRenderer.removeListener('profile-changed',cb);}
  },
  ...(process.platform==='darwin' && {chromeImport: {
    run:(action,profile,options)=>ipcRenderer.invoke('chrome-import',action,profile,options),
    subscribe:fn=>{const cb=(_,profile)=>fn(profile);ipcRenderer.on('chrome-bookmarks-changed',cb);return ()=>ipcRenderer.removeListener('chrome-bookmarks-changed',cb)}
  }}),
  previewControl: (id,action,bounds) => ipcRenderer.send('preview-control',id,action,bounds),
  droppedHTML(file) {
    const path = webUtils.getPathForFile(file);
    return path && /\.(?:html?|xhtml)$/i.test(path) ? 'file://' + path.split('/').map(encodeURIComponent).join('/') : '';
  },
  readArticle: (id,url) => ipcRenderer.invoke('reader-article',id,url),
  tabVisibility: (id,visible) => ipcRenderer.send('tab-visibility',id,visible),
  activePageChanged: () => ipcRenderer.send('active-page-changed'),
  onCommand(listener) {
    const relay = (_event, command) => listener(command);
    ipcRenderer.on('shell-command', relay);
    ipcRenderer.send('browser-links-ready');
    return () => ipcRenderer.removeListener('shell-command', relay);
  },
  siteShield: {
    read: (id,url) => ipcRenderer.invoke('site-shield-read',id,url),
    block: (id,url,type,value) => ipcRenderer.invoke('site-shield-block',id,url,type,value)
  },
  favoriteIcon:(url,hint)=>ipcRenderer.invoke('favorite-icon',url,hint),
  pageAction:(id,action)=>ipcRenderer.invoke('browser-page-action',id,action),
  togglePip:id=>ipcRenderer.invoke('manual-pip',id),
  setPrivacy: settings => ipcRenderer.invoke('privacy', settings),
  setTheme: theme => ipcRenderer.invoke('appearance', theme),
  suggest: query => ipcRenderer.invoke('search-suggestions',query),
  weather: {
    cached: city => ipcRenderer.invoke('weather-read', city),
    refresh: city => ipcRenderer.invoke('weather-refresh', city),
  },
  tabMenu: state => ipcRenderer.invoke('tab-menu',state),
  fullscreen: () => ipcRenderer.invoke('window-fullscreen'),
  onFullscreen(listener) {
    const relay=(_event,value)=>listener(value);
    ipcRenderer.on('window-fullscreen',relay);
    return ()=>ipcRenderer.removeListener('window-fullscreen',relay);
  },
  askPage: request => ipcRenderer.invoke('ask-page', request),
  screenQwen: process.platform === 'darwin' && process.arch === 'arm64' ? {
    visualStatus: () => ipcRenderer.invoke('qwen-visual-status'),
    visualExplain: (id,token,url,question) => ipcRenderer.invoke('qwen-visual-start',id,token,url,question),
    clearVisual: token => ipcRenderer.invoke('qwen-visual-clear',token),
    onVisualEnded(listener) {
      const relay=(_event,token)=>listener(token);
      ipcRenderer.on('qwen-visual-ended',relay);
      return ()=>ipcRenderer.removeListener('qwen-visual-ended',relay);
    },
    status: () => ipcRenderer.invoke('qwen-status'),
    connect: () => ipcRenderer.invoke('qwen-connect'),
    capture: (token,kind) => ipcRenderer.invoke('qwen-capture',token,kind),
    ask: (token,request) => ipcRenderer.invoke('qwen-ask',token,request),
    cancel: token => ipcRenderer.invoke('qwen-cancel',token),
  } : undefined,
  closeHistory: id => ipcRenderer.sendSync('close-history',id),
  saveHistory: id => ipcRenderer.invoke('save-history', id),
  restoreHistory: (id, history) => ipcRenderer.invoke('restore-history', id, history),
  news: {
    cached: () => ipcRenderer.invoke('discover-read'),
    refresh: () => ipcRenderer.invoke('discover-refresh'),
    image: id => ipcRenderer.invoke('discover-photo',id),
  },
  downloads: {
    list: () => ipcRenderer.invoke('downloads-list'),
    open: id => ipcRenderer.invoke('downloads-open',id),
    clear: () => ipcRenderer.invoke('downloads-clear'),
    reveal: id => ipcRenderer.invoke('download-reveal', id),
    subscribe(listener) {
      const relay = (_event, snapshot) => listener(snapshot);
      ipcRenderer.on('downloads-changed', relay);
      return () => ipcRenderer.removeListener('downloads-changed', relay);
    },
  },
  passwords: {
    status: () => ipcRenderer.invoke('vault-action','status'),
    unlock: () => ipcRenderer.invoke('vault-action','unlock'),
    lock: () => ipcRenderer.invoke('vault-action','lock'),
    rename: (id,username) => ipcRenderer.invoke('vault-action','rename',{id,username}),
    subscribe(fn) { const cb=(_event,open)=>fn(open); ipcRenderer.on('vault-state',cb); return ()=>ipcRenderer.removeListener('vault-state',cb); },
    list: () => ipcRenderer.invoke('vault-action', 'list'),
    save: input => ipcRenderer.invoke('vault-action', 'save', input),
    remove: id => ipcRenderer.invoke('vault-action', 'remove', id),
    reveal: id => ipcRenderer.invoke('vault-action', 'reveal', id),
    copy: id => ipcRenderer.invoke('vault-action', 'copy', id),
    matches: (id,origin) => ipcRenderer.invoke('inline-matches',id,origin),
    onOffer(fn){const cb=(_,v)=>fn(v);ipcRenderer.on('inline-offer',cb);return ()=>ipcRenderer.removeListener('inline-offer',cb)},
    decide:(id,token,action)=>ipcRenderer.invoke('inline-decision',id,token,action),
    fill: (id, guestId, fieldToken) => ipcRenderer.invoke('vault-action', 'fill', {id, guestId, fieldToken}),
  },
});
