const { app, BrowserWindow, Menu, dialog, desktopCapturer, powerMonitor, systemPreferences, clipboard, ipcMain, nativeImage, nativeTheme, safeStorage, session, shell, webContents } = require('electron');
const { createNews } = require('./news.cjs');
const {createDiskWeather} = require('./weather.cjs');
const {watchImageCopy} = require('./image-copy.cjs');
const { createDownloads } = require('./downloads.cjs');
const { randomUUID } = require('node:crypto');
const {createGate} = require('./verification.cjs');
const {webAuthnGroup, installAccountChooser} = require('./passkeys.cjs');
const {createDeviceVerifier} = require('./device-auth.cjs');
const { createVault, loginOrigin } = require('./vault.cjs');
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const {isTabURL} = require('./tab-url.cjs');
const shellFile = path.join(__dirname, '../dist/index.html');
const profiles = require('./profile-runtime.cjs').startProfiles(app,dialog);
if (!profiles) return;
const guestPartition = profiles.partition;
const peekPartition = 'untitled-peek';
const guestOwners = new Map();
const selections = new Map();
const shells = new Set();
const suggestionRequests = new Map();
const {transportDecision,cleanURL}=require('./private-navigation.cjs');
const privacyFile=path.join(app.getPath('userData'),'privacy-pack.json');
const privacyKeys=['fingerprint','privateNetwork','rejectCookies'];
const privacy={shield:true,doNotTrack:true,fingerprint:true,privateNetwork:true,rejectCookies:true};
if(!profiles.guest && existsSync(privacyFile)){
  try{
    const saved=JSON.parse(require('node:fs').readFileSync(privacyFile,'utf8'));
    for(const key of privacyKeys)if(typeof saved[key]==='boolean')privacy[key]=saved[key];
  }catch{/* Defaults apply to an unreadable preference file. */}
}
const privacySecret=require('node:crypto').randomBytes(32);
function isBrowsingGuest(g){
  return g?.getType()==='webview' && [guestPartition,peekPartition].some(id=>g.session===session.fromPartition(id));
}
function applyRTC(g){g.setWebRTCIPHandlingPolicy(privacy.privateNetwork?'disable_non_proxied_udp':'default')}
app.on('web-contents-created',(_e,g)=>{if(isBrowsingGuest(g))applyRTC(g)});
ipcMain.on('page-privacy-config',(e,origin)=>{
  if(!isBrowsingGuest(e.sender) || typeof origin!=='string' || origin.length>2048 || !isWebURL(origin)){
    e.returnValue=null;return;
  }
  const seed=require('node:crypto').createHmac('sha256',privacySecret).update(new URL(origin).origin).digest().readUInt32LE();
  e.returnValue={seed,fingerprint:privacy.fingerprint,rejectCookies:privacy.rejectCookies};
});
ipcMain.on('page-cookie-rejected',(e,url)=>{
  if(!privacy.rejectCookies || e.senderFrame!==e.sender.mainFrame || !isBrowsingGuest(e.sender))return;
  const doc=siteShield.current(e.sender,url);
  if(doc)doc.rejected++;
});
const siteShield = require('./privacy-shield.cjs').createSiteShield(profiles.guest ? null : app.getPath('userData'));
let tabDevices;
const isMac = process.platform === 'darwin';
app.enableSandbox();
app.commandLine.appendSwitch('site-per-process');

function developmentURL() {
  if (app.isPackaged) return null;
  try {
    const url = new URL(process.env.DEEPSEARCH_DEV_URL || process.env.VITE_DEV_SERVER_URL || process.env.ELECTRON_RENDERER_URL);
    if (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return url.href;
  } catch { /* A local build is the normal launch path. */ }
  return null;
}
const devURL = developmentURL();
const shellURL = devURL || pathToFileURL(shellFile).href;
function trustedShell(event) {
  const frame = event.senderFrame;
  return shells.has(event.sender.id) && frame && frame === event.sender.mainFrame &&
    frame.url.split(/[?#]/, 1)[0] === shellURL.split(/[?#]/, 1)[0];
}
function isWebURL(value) {
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password; }
  catch { return false; }
}
const {configurePreviews,openPreview,previewOwner} = require('./preview-tabs.cjs');
configurePreviews(trustedShell);
function ownedGuest(event, id) {
  if (!trustedShell(event) || !Number.isInteger(id) || guestOwners.get(id) !== event.sender.id) return null;
  return webContents.fromId(id);
}

// Match complete DNS labels. A main page remains accessible even if its own analytics are filtered.
const blockedHosts = new Set([
  '2mdn.net', 'ads-twitter.com', 'adform.net', 'adnxs.com', 'adsrvr.org', 'amazon-adsystem.com',
  'bat.bing.com', 'connect.facebook.net', 'criteo.com', 'criteo.net', 'doubleclick.net',
  'doubleverify.com', 'google-analytics.com', 'googleadservices.com',
  'googlesyndication.com', 'googletagmanager.com', 'hotjar.com', 'hotjar.io', 'pubmatic.com',
  'rubiconproject.com', 'scorecardresearch.com', 'taboola.com', 'outbrain.com', 'zedo.com',
]);
function blockedURL(raw) {
  const url = new URL(raw);
  let host = url.hostname;
  if ((host === 'facebook.com' || host.endsWith('.facebook.com')) && /^\/tr\/?$/.test(url.pathname)) return true;
  while (host.includes('.')) {
    if (blockedHosts.has(host)) return true;
    host = host.slice(host.indexOf('.') + 1);
  }
  return false;
}
const downloads = createDownloads({
  notify(owner, snapshot) {
    const host = webContents.fromId(owner);
    if (host && !host.isDestroyed()) host.send('downloads-changed', snapshot);
  },
  showFile: file => shell.showItemInFolder(file),
  openFile: (file, owner) => {
    if (!/\.(?:html?|xhtml)$/i.test(file)) return shell.openPath(file);
    const host = webContents.fromId(owner);
    if (!host || host.isDestroyed()) return 'Window closed';
    host.send('shell-command', {type:'open-url', url:pathToFileURL(file).href});
    return '';
  },
  showFolder: folder => shell.openPath(folder),
});
ipcMain.handle('downloads-open', (event,id) => trustedShell(event) && downloads.open(event.sender.id,id));
ipcMain.handle('downloads-clear', event => trustedShell(event) && downloads.clear(event.sender.id));
ipcMain.handle('downloads-list', event => trustedShell(event) ? downloads.list(event.sender.id) : null);
ipcMain.handle('download-reveal', (event, id) => trustedShell(event) && downloads.reveal(event.sender.id, id));

let discover;
function newsService(){
  if(!discover){
    const profile=session.fromPartition('deepsearch-news');
    discover=createNews({
      directory:path.join(app.getPath('userData'),'Discover'),
      fetchURL:(url,options)=>profile.fetch(url,options),
      makeThumbnail(bytes){
        const image=nativeImage.createFromBuffer(bytes);
        if(image.isEmpty())return null;
        const size=image.getSize();
        return (size.width>720?image.resize({width:720,quality:'good'}):image).toJPEG(83);
      },
    });
  }
  return discover;
}
ipcMain.handle('discover-read',event=>trustedShell(event)?newsService().cached():null);
ipcMain.handle('discover-refresh',event=>trustedShell(event)?newsService().refresh():null);
ipcMain.handle('discover-photo',(event,id)=>trustedShell(event)?newsService().image(id):null);

let forecasts;
function weatherService() {
  if (!forecasts) {
    const profile = session.fromPartition('deepsearch-weather');
    forecasts = createDiskWeather(path.join(app.getPath('userData'), 'Weather'), (url, init) => profile.fetch(url, init));
  }
  return forecasts;
}
ipcMain.handle('weather-read', (event, city) => trustedShell(event) ? weatherService().cached(city) : null);
ipcMain.handle('weather-refresh', (event, city) => trustedShell(event) ? weatherService().refresh(city) : null);

const launchZoom = require('./zoom-links.cjs').createZoomLauncher({
  confirm: async win => (await dialog.showMessageBox(win, {type:'question', message:'Open Zoom Workplace?',
    detail:'Continue this meeting in the Zoom desktop app.', buttons:['Cancel','Open Zoom Workplace'], cancelId:0, defaultId:1})).response === 1,
  launch: url => shell.openExternal(url),
  failed: win => dialog.showMessageBox(win, {type:'info', message:'Could not open Zoom Workplace',
    detail:'Check that Zoom Workplace is installed, or choose Join from your browser on the meeting page.'})
});
function requestZoom(guest, url, source) {
  const host = guest && webContents.fromId(guestOwners.get(guest.id) || -1);
  if (host && guest.session === session.fromPartition(guestPartition))
    void launchZoom(guest, BrowserWindow.fromWebContents(host), url, source).catch(()=>{});
}

const {createList, createGuard} = require('./dangerous-sites.cjs');
const threats = createList({
  cache: profiles.guest ? null : path.join(app.getPath('userData'), 'threat-domains.txt'),
  seed: app.isPackaged ? path.join(__dirname, 'threat-domains.txt') : path.join(__dirname, '../vendor/threat-list/seed.txt'),
  fetchURL: (url, options) => session.fromPartition('ooton-threat-feed').fetch(url, options)
});
const checkDestination = createGuard({
  list: threats,
  windowFor(page) {
    const owner = guestOwners.get(page.id) ?? previewOwner(page);
    const host = shells.has(owner) && webContents.fromId(owner);
    return host && BrowserWindow.fromWebContents(host);
  },
  ask: (win, options) => dialog.showMessageBox(win, options)
});

function configureSession(partition) {
  const profile = session.fromPartition(partition);
  if (partition === guestPartition) profile.protocol.handle('file', require('./local-html.cjs').serveLocalHTML);
  profile.registerPreloadScript({type:'frame',filePath:path.join(__dirname,'privacy-preload.cjs')});
  profile.setDevicePermissionHandler(() => false);
  const devices = require('./site-media.cjs').installSiteMedia(profile,{
    siteShield,
    normal:partition===guestPartition, requestZoom,
    owner(page) {
      const id=guestOwners.get(page.id);
      if (!id || !shells.has(id)) return null;
      const host=webContents.fromId(id);
      return host && BrowserWindow.fromWebContents(host);
    },
    pageFor:frame=>webContents.fromFrame(frame),
    async confirmDevices(win,origin,types) {
      const devices=types.map(t=>t==='video'?'camera':'microphone').join(' and ');
      const {response}=await dialog.showMessageBox(win,{type:'question',message:'Allow '+origin+' to use your '+devices+'?',
        detail:'Allow access for this page visit.',buttons:['Deny','Allow'],defaultId:0,cancelId:0});
      return response===1;
    },
    osBlocked:type=>isMac && ['denied','restricted'].includes(systemPreferences.getMediaAccessStatus(type==='video'?'camera':'microphone')),
    allowDevice:type=>!isMac || systemPreferences.askForMediaAccess(type==='video'?'camera':'microphone'),
    async chooseDisplay(win,origin) {
      const sources=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:0,height:0}});
      if (!sources.length || win.isDestroyed()) return null;
      return new Promise(resolve=>{
        const menu=Menu.buildFromTemplate([{label:'Share with '+origin,enabled:false},{type:'separator'},
          ...sources.map(source=>({label:source.name,click:()=>resolve(source)})),{type:'separator'},
          {label:'Cancel',click:()=>resolve(null)}]);
        menu.popup({window:win,callback:()=>setImmediate(()=>resolve(null))});
      });
    }
  });
  if (partition === guestPartition) tabDevices = devices;
  const webFilter = { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'file://*/*'] };
  profile.webRequest.onBeforeRequest(webFilter, (request, done) => {
    if (request.url.startsWith('file:')) {
      done({cancel: partition !== guestPartition || request.resourceType !== 'mainFrame' || !isTabURL(request.url, true)});
      return;
    }
    const transport = transportDecision(request.url, request.method, request.resourceType);
    if (transport) { done(transport); return; }
    if(request.resourceType==='mainFrame'){
      const page=request.webContents || (request.webContentsId && webContents.fromId(request.webContentsId));
      checkDestination(page, request.url).then(done, () => done({cancel:true}));
      return;
    }
    const cancel = Boolean(threats.flagged(request.url)) || (privacy.shield && blockedURL(request.url));
    if (cancel && partition === guestPartition) {
      const source = request.webContents || (request.webContentsId && webContents.fromId(request.webContentsId));
      siteShield.record(source);
    }
    done({cancel});
  });
  profile.webRequest.onBeforeSendHeaders(webFilter, (request, done) => {
    if (privacy.doNotTrack) request.requestHeaders.DNT = '1';
    done({ requestHeaders: request.requestHeaders });
  });
  if (partition === guestPartition) installAccountChooser(profile, {
    ownerFor(frame) {
      const guest = webContents.fromFrame(frame);
      return guest && guest.session === profile && guestOwners.get(guest.id);
    },
    async choose(owner, rp, names) {
      const host = webContents.fromId(owner), win = host && BrowserWindow.fromWebContents(host);
      if (!win) return -1;
      const result = await dialog.showMessageBox(win, {type:'question', message:'Use a passkey for '+rp+'?', detail:'Choose the account to share with this website.', buttons:[...names,'Cancel'], cancelId:names.length});
      return result.response;
    },
    remember: row => passwordVault().remember(row)
  });
  if (partition === peekPartition) profile.webRequest.onHeadersReceived({urls:['https://*/*','http://*/*']},(details,done)=>{
    const headers = {...details.responseHeaders};
    const key = Object.keys(headers).find(k=>k.toLowerCase()==='permissions-policy') || 'Permissions-Policy';
    headers[key] = [...(headers[key] || []), 'publickey-credentials-create=(), publickey-credentials-get=()'];
    done({responseHeaders:headers});
  });
  if (partition === peekPartition) profile.on('will-download', event => event.preventDefault());
  else profile.on('will-download', (event, item, source) => {
    const owner = source && (guestOwners.get(source.id) ?? previewOwner(source));
    if (!owner || !shells.has(owner) || item.getURLChain().some(url => threats.flagged(url))) {
      event.preventDefault();
      return;
    }
    downloads.track(owner, item);
  });
}

const watchProductivity = require('./productivity.cjs').installProductivity({ipcMain,BrowserWindow,ownedGuest,normalGuest:g=>g.session===session.fromPartition(guestPartition)});

const {bindKeyboard}=require('./shortcuts.cjs');
// Observe mouse events without swallowing clicks or installing a transparent
// hit area over a site's scrollbars. Use window coordinates across split panes.
function watchSideEdges(guest,host,send) {
  let previous;
  guest.on('before-mouse-event',(_event,mouse)=>{
    if(!['mouseMove','mouseEnter','mouseLeave'].includes(mouse.type)||host.isDestroyed())return;
    const win=BrowserWindow.fromWebContents(host);
    if(!win||win.isDestroyed())return;
    const bounds=win.getContentBounds();
    const cursor=mouse.globalX==null?require('electron').screen.getCursorScreenPoint():mouse;
    const x=(mouse.globalX??cursor.x)-bounds.x,y=(mouse.globalY??cursor.y)-bounds.y;
    const side=mouse.type==='mouseLeave'||x<0||x>bounds.width?'off':y>=0&&y<=16&&x>=bounds.width-260?'top':x<=16?'left':x>=bounds.width-16?'right':y>=0&&y<=16?'strip':'off';
    if(side!==previous){previous=side;send('rail-'+side);}
  });
}
function configureGuests(host) {
  host.on('will-attach-webview', (event, preferences, params) => {
    if ((!isTabURL(params.src, params.partition !== peekPartition) || (params.partition === peekPartition && !isWebURL(params.src) && params.src !== 'about:blank')) ||
        (params.partition && ![guestPartition, peekPartition].includes(params.partition))) {
      event.preventDefault();
      return;
    }
    Object.assign(preferences, {
      partition: params.partition === peekPartition ? peekPartition : guestPartition,
      preload: path.join(__dirname, 'guest.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false, webSecurity: true, allowRunningInsecureContent: false,
      webviewTag: false, plugins: false, backgroundThrottling: true,
    });
    delete preferences.preloadURL;
    if (params.partition === peekPartition) delete params.allowpopups;
  });
  host.on('did-attach-webview', (_event, guest) => {
    const id = guest.id;
    const isPeek = guest.session === session.fromPartition(peekPartition);
    guestOwners.set(id, host.id);
    applyRTC(guest);
    guest.once('destroyed', () => guestOwners.delete(id));
    const send = command => { if (!host.isDestroyed()) host.send('shell-command', command); };
    if (!isPeek) {
      siteShield.watch(guest);
      watchProductivity(guest,send);
      watchInline(guest);
      watchImageCopy(guest,host,Menu,BrowserWindow);
      watchSideEdges(guest,host,send);
    }
    guest.setWindowOpenHandler(({ url, referrer }) => {
      if (/^zoom(?:mtg|us):/i.test(url)) {
        if (!isPeek) requestZoom(guest, url, referrer?.url || guest.getURL());
        return {action:'deny'};
      }
      if (!isPeek && (url === 'about:blank' || url.startsWith('blob:')) && isTabURL(url)) return openPreview(host,guest,url,bindKeyboard);
      if (!isPeek && isTabURL(url)) send({ type: 'open-url', url });
      return { action: 'deny' };
    });
    const guard = details => {
      if (/^zoom(?:mtg|us):/i.test(details.url)) {
        details.preventDefault();
        const source = details.initiator?.url || (details.isMainFrame ? guest.getURL() : details.frame?.url);
        if (!isPeek && source) requestZoom(guest, details.url, source);
        return;
      }
      if (details.isMainFrame && !(isPeek ? isWebURL(details.url) || details.url === 'about:blank' : isTabURL(details.url))) details.preventDefault();
    };
    guest.on('will-frame-navigate', guard);
    guest.on('will-redirect', guard);
    bindKeyboard(guest, send);
  });
}

const pendingLinks=[];
const linkReady=new WeakSet();
function deliverLinks(win){
  if(!win || !linkReady.has(win.webContents))return;
  for(const url of pendingLinks.splice(0))win.webContents.send('shell-command',{type:'open-url',url});
}
ipcMain.on('browser-links-ready',event=>{
  if(!trustedShell(event))return;
  linkReady.add(event.sender);deliverLinks(BrowserWindow.fromWebContents(event.sender));
});
function queueExternalLink(url) {
  pendingLinks.push(url);
  if(!app.isReady())return;
  const win=BrowserWindow.getAllWindows().find(w=>shells.has(w.webContents.id))||createWindow();
  if(win.isMinimized())win.restore();
  win.show();win.focus();deliverLinks(win);
}
app.on('open-url', (event, url) => {
  event.preventDefault();
  if (isWebURL(url)) queueExternalLink(url);
});
app.on('open-file', (event, file) => {
  event.preventDefault();
  if (path.isAbsolute(file) && /\.(?:html?|xhtml)$/i.test(file)) queueExternalLink(pathToFileURL(file).href);
});
function createWindow() {
  const win = new BrowserWindow({
    title: 'OOton', width: 1360, height: 860, minWidth: 360, minHeight: 560, show: false,
    backgroundColor: isMac ? '#00000000' : '#1b1d1b',
    ...(process.platform === 'win32' && {icon:path.join(__dirname,'../dist/art/deepsearch-512.png')}),
    ...(isMac && { vibrancy: 'under-window', visualEffectState: 'followWindow', titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 20 } }),
    webPreferences: { ...(profiles.guest && {partition:'guest-shell-'+profiles.current().id}), additionalArguments:[...(localUpdates?['--ooton-local-updates']:[]),'--ooton-context='+encodeURIComponent(JSON.stringify({...profiles.current(),partition:guestPartition,secondary:[...shells].length>0}))], preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, webviewTag: true, backgroundThrottling: true },
  });
  const host = win.webContents;
  host.session.setPermissionCheckHandler(() => false);
  host.session.setPermissionRequestHandler((_page, _permission, reply) => reply(false));
  const hostId = host.id;
  shells.add(hostId);
  const fullscreen=value=>{if(!host.isDestroyed())host.send('window-fullscreen',value);};
  win.on('enter-full-screen',()=>fullscreen(true));
  win.on('leave-full-screen',()=>fullscreen(false));
  host.on('render-process-gone', () => gate.lock(hostId));
  host.on('did-navigate', () => gate.lock(hostId));
  host.once('destroyed', () => { selections.delete(hostId); gate.lock(hostId); shells.delete(hostId); suggestionRequests.get(hostId)?.abort(); suggestionRequests.delete(hostId); downloads.detach(hostId); });
  host.on('did-start-navigation',(_e,_url,inPlace,main)=>{if(main&&!inPlace)linkReady.delete(host)});
  host.on('will-navigate', event => event.preventDefault());
  host.on('will-redirect', event => event.preventDefault());
  host.setWindowOpenHandler(() => ({ action: 'deny' }));
  configureGuests(host);
  bindKeyboard(host, command => host.send('shell-command', command));
  win.on('swipe', (_event, direction) => {
    if (direction === 'up') host.send('shell-command', 'ghost-swipe');
  });
  win.once('ready-to-show', () => win.show());
  if (devURL) win.loadURL(devURL); else win.loadFile(shellFile);
  return win;
}

let checkForUpdates, localUpdates;
ipcMain.handle('software-update',(event,action,value)=>{
  if(!localUpdates || !trustedShell(event))throw Error('Open Software Update in an OOton window.');
  return localUpdates.action(action,value);
});
function installMenu() {
  const item = (label, accelerator, command) => ({ label, accelerator, click() {
    BrowserWindow.getFocusedWindow()?.webContents.send('shell-command', command);
  } });
  const template = [
    ...(isMac ? [{ label: 'OOton', submenu: [{ role: 'about' }, {label:'Check for Updates…', click:()=>checkForUpdates()}, { type: 'separator' }, item('Settings…', 'Command+,', 'settings'), { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: 'File', submenu: [item('New Tab', 'CmdOrCtrl+T', 'new-tab'), item('Close Tab', 'CmdOrCtrl+W', 'close-tab'), item('Reopen Closed Tab','CmdOrCtrl+Shift+T','reopen-tab'), { role: 'close', accelerator: 'CmdOrCtrl+Shift+W' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [item('Focus Address', 'CmdOrCtrl+L', 'address'), item('Command Palette', 'CmdOrCtrl+K', 'spotlight'), item('Zoom In','CmdOrCtrl+Plus','zoom-in'), item('Zoom Out','CmdOrCtrl+-','zoom-out'), item('Actual Size','CmdOrCtrl+0','zoom-reset'), item('Copy Clean URL','CmdOrCtrl+Shift+C','copy-clean'), item('Picture in Picture','CmdOrCtrl+Shift+P','pip'), item('Reader Mode', 'CmdOrCtrl+Shift+R', 'reader'), item('Ghost Dock', 'CmdOrCtrl+E', 'ghost'), item('Split View', 'CmdOrCtrl+Shift+S', 'split'), { type: 'separator' }, item('Back', 'CmdOrCtrl+[', 'back'), item('Forward', 'CmdOrCtrl+]', 'forward'), item('Reload Page', 'CmdOrCtrl+R', 'reload'), { type: 'separator' }, { role: 'togglefullscreen' }, ...(!isMac ? [item('Settings…', 'Ctrl+,', 'settings')] : [])] },
    ...(!isMac&&checkForUpdates?[{label:'Help',submenu:[{label:'Check for Updates…',click:()=>checkForUpdates()}]}]:[]),
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Forward real link gestures without granting guest sites permission to create native windows.
ipcMain.on('open-dropped-html',(event,file)=>{
  const hostId=guestOwners.get(event.sender.id);
  if (!hostId || event.senderFrame !== event.sender.mainFrame || event.sender.session !== session.fromPartition(guestPartition) ||
      typeof file!=='string' || !path.isAbsolute(file) || !/\.(?:html?|xhtml)$/i.test(file)) return;
  webContents.fromId(hostId)?.send('shell-command',{type:'open-url',url:pathToFileURL(file).href});
});
ipcMain.on('open-linked-tab', (event, url) => {
  const hostId = guestOwners.get(event.sender.id);
  if (!hostId || event.senderFrame !== event.sender.mainFrame || !isWebURL(url) ||
      event.sender.session === session.fromPartition(peekPartition)) return;
  webContents.fromId(hostId)?.send('shell-command', { type: 'open-url', url });
});
function shieldGuest(event, id) {
  const guest = ownedGuest(event,id);
  return guest && !guest.isDestroyed() && guest.session === session.fromPartition(guestPartition) ? guest : null;
}
ipcMain.handle('site-shield-read', (event,id,url) => {
  const guest = shieldGuest(event,id), document = siteShield.current(guest,url);
  if (!document) return null;
  return {origin:document.origin, blocked:document.count, rejected:document.rejected, editable:tabDevices.canRequest(url), camera:tabDevices.status(guest,url,'video'),
    microphone:tabDevices.status(guest,url,'audio'), location:'blocked'};
});
ipcMain.handle('site-shield-block', (event,id,url,type,block) =>
  tabDevices?.canRequest(url) && siteShield.setBlocked(shieldGuest(event,id),url,type,block));
const favoriteIcon=require('./favorite-icons.cjs').iconCache({
  directory:profiles.guest?null:path.join(app.getPath('userData'),'Favorite Icons'),
  fetchImage:(url,opts)=>session.fromPartition('ooton-icon-fetch').fetch(url,opts),
  decode:bytes=>nativeImage.createFromBuffer(bytes)
});
ipcMain.handle('favorite-icon',(event,url,hint)=>trustedShell(event)&&typeof url==='string'&&url.length<=4096?favoriteIcon(url,hint):null);
ipcMain.handle('browser-page-action',(event,id,action)=>{
  const g=shieldGuest(event,id);
  if(!g)return null;
  if(action==='copy-clean'){
    const clean=cleanURL(g.getURL());if(clean)clipboard.writeText(clean);
    return !!clean;
  }
  if(!['zoom-in','zoom-out','zoom-reset'].includes(action))return null;
  const stops=[.25,.33,.5,.67,.75,.8,.9,1,1.1,1.25,1.5,1.75,2,2.5,3,4,5];
  const current=g.getZoomFactor();
  const factor=action==='zoom-reset'?1:action==='zoom-in'?(stops.find(s=>s>current+.005)??5):(stops.findLast(s=>s<current-.005)??.25);
  g.setZoomFactor(factor);
  return Math.round(factor*100);
});
ipcMain.handle('privacy', (event, value) => {
  if (!trustedShell(event)) return;
  const changed=privacyKeys.filter(key=>typeof value?.[key]==='boolean' && value[key]!==privacy[key]);
  for(const key of changed)privacy[key]=value[key];
  if(changed.length){
    if(!profiles.guest){
      const fs=require('node:fs'),tmp=privacyFile+'.tmp';
      fs.writeFileSync(tmp,JSON.stringify(Object.fromEntries(privacyKeys.map(key=>[key,privacy[key]]))),{mode:0o600});
      fs.renameSync(tmp,privacyFile);
    }
    for(const g of webContents.getAllWebContents())if(isBrowsingGuest(g)){
      if(changed.includes('privateNetwork'))applyRTC(g);
      if(changed.includes('rejectCookies'))g.send('cookie-protection',privacy.rejectCookies);
    }
  }
  if (typeof value?.shield === 'boolean') privacy.shield = value.shield;
  if (typeof value?.doNotTrack === 'boolean') privacy.doNotTrack = value.doNotTrack;
});
ipcMain.handle('search-suggestions',async(event,query)=>{
  if(!trustedShell(event)||typeof query!=='string'||query.length<2||query.length>120||/[/:@]/.test(query))return [];
  const id=event.sender.id;
  suggestionRequests.get(id)?.abort();
  const controller=new AbortController();
  suggestionRequests.set(id,controller);
  try{
    const url=new URL('https://suggestqueries.google.com/complete/search');
    url.search=new URLSearchParams({client:'firefox',q:query}).toString();
    const response=await session.fromPartition('deepsearch-suggestions').fetch(url.href,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(3500)])});
    if(!response.ok)return [];
    const result=await response.json();
    return Array.isArray(result[1])?result[1].filter(s=>typeof s==='string'&&s.length>0&&s.length<=160).slice(0,5):[];
  }catch{return [];}
  finally{if(suggestionRequests.get(id)===controller)suggestionRequests.delete(id);}
});
ipcMain.handle('window-fullscreen',event=>trustedShell(event) && Boolean(BrowserWindow.fromWebContents(event.sender)?.isFullScreen()));
ipcMain.handle('window-shown', event => {
  const win = trustedShell(event) && BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return false;
  if (win.isVisible()) return true;
  return new Promise(resolve => {
    const onShow = () => { win.removeListener('closed', onClose); resolve(true); };
    const onClose = () => { win.removeListener('show', onShow); resolve(false); };
    win.once('show', onShow);
    win.once('closed', onClose);
  });
});
ipcMain.handle('tab-menu',(event,state)=>{
  if(!trustedShell(event) || !state || typeof state!=='object')return null;
  const win=BrowserWindow.fromWebContents(event.sender);
  if(!win||win.isDestroyed())return null;
  return new Promise(resolve=>{
    let choice=null;
    const item=(label,action,enabled=true)=>({label,enabled,click:()=>{choice=action;resolve(action);}});
    const menu=Menu.buildFromTemplate([
      item('New Tab','new'),item('Reopen Closed Tab','reopen',state.reopen===true),item('Duplicate Tab','duplicate'),
      {type:'separator'},item('Add to New Group','group-new'),item('Add to Existing Group','group-existing',state.hasGroups===true),
      ...(state.grouped===true?[item('Remove from Group','ungroup')]:[]),
      {type:'separator'},item(state.unsplit===true?'Close Split View':'Open in Split View','split'),
      {type:'separator'},item('Move Tab Up','up',state.up===true),item('Move Tab Down','down',state.down===true),
      ...(state.canMute===true?[item(state.muted===true?'Unmute Tab':'Mute Tab','mute')]:[]),
      {type:'separator'},item('Close Tab','close'),
    ]);
    const [width,height]=win.getContentSize();
    const point=Number.isInteger(state.x)&&Number.isInteger(state.y)?{x:Math.max(0,Math.min(width-1,state.x)),y:Math.max(0,Math.min(height-1,state.y))}:{};
    menu.popup({window:win,...point,callback:()=>setImmediate(()=>resolve(choice))});
  });
});
ipcMain.handle('appearance', (event, value) => {
  if (trustedShell(event) && ['dark', 'light','system'].includes(value)) nativeTheme.themeSource = value;
});
function historySnapshot(event, id) {
  const history = ownedGuest(event, id)?.navigationHistory;
  if (!history) return null;
  const entries = history.getAllEntries();
  const current = history.getActiveIndex();
  if (!isWebURL(entries[current]?.url)) return null;
  const start = Math.max(0, current - 48);
  const safeEntries = entries.slice(start, start + 96).filter(entry => isWebURL(entry.url));
  const index = safeEntries.indexOf(entries[current]);
  return { entries: safeEntries.map(({ url, title }) => ({ url, title })), index };
}
ipcMain.handle('save-history',historySnapshot);
ipcMain.on('close-history',(event,id)=>{event.returnValue=historySnapshot(event,id)});
ipcMain.handle('restore-history', async (event, id, history) => {
  const guest = ownedGuest(event, id);
  if (!guest || !Array.isArray(history?.entries) || history.entries.length > 96 ||
      !Number.isInteger(history.index) || history.index < 0 || history.index >= history.entries.length ||
      !history.entries.every(entry => typeof entry?.url === 'string' && entry.url.length < 65536 && isWebURL(entry.url))) return false;
  try {
    await guest.navigationHistory.restore({ index: history.index, entries: history.entries.map(({ url, title }) => ({ url, title: String(title ?? '').slice(0, 1000) })) });
    return true;
  } catch { return false; }
});

const pendingAssistants = new Set();
require('./qwen-screen.cjs').installScreenQwen({app, BrowserWindow, dialog, ipcMain, systemPreferences, trustedShell, ownedGuest,
  isTutorGuest:guest=>guest.session===session.fromPartition(guestPartition) && guest.getURL()!=='about:blank' && isTabURL(guest.getURL(),true)});
let vault;
const fills = new Map();
ipcMain.on('fill-login-result', (event, ticket, result) => {
  const pending = fills.get(ticket);
  if (pending?.guest === event.sender && event.senderFrame === event.sender.mainFrame) {
    pending.finish(['filled', 'username-filled', 'wrong-site', 'no-form'].includes(result) ? result : 'no-form');
  }
});
function fillGuest(event, guestId, row, fieldToken) {
  const guest = ownedGuest(event, guestId);
  if (!guest || guest.isDestroyed() || guest.session !== session.fromPartition(guestPartition)) return 'wrong-site';
  const frame = guest.mainFrame;
  if (!frame || frame.origin !== row.origin || new URL(guest.getURL()).origin !== row.origin) return 'wrong-site';
  return new Promise(resolve => {
    const ticket = randomUUID();
    const finish = result => {
      clearTimeout(timer);
      fills.delete(ticket);
      guest.removeListener('destroyed', detached);
      resolve(result);
    };
    const detached = () => finish('no-form');
    const timer = setTimeout(detached, 2000);
    fills.set(ticket, { guest, finish });
    guest.once('destroyed', detached);
    try { frame.send('fill-login', { ticket, fieldToken, origin: row.origin, username: row.username, password: row.password }); }
    catch { detached(); }
  });
}
function passwordVault() {
  return vault ??= createVault(path.join(app.getPath('userData'), 'passwords.v1.enc'), safeStorage);
}
function ownerHelper() { return path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname,'../dist'), 'owner-auth'); }
const windowsVerify = process.platform === 'win32' ? require('./windows-vault.cjs').installWindowsVault({ipcMain,BrowserWindow,webContents,app}) : null;
const verifier=windowsVerify ? {method:()=>'Vault passphrase',verify:(_action,owner)=>windowsVerify(owner)} : createDeviceVerifier({platform:process.platform,preferences:systemPreferences,helper:ownerHelper});
const gate = createGate({
  verify: verifier.verify,
  changed(owner,open) {
    const host = webContents.fromId(owner);
    if (host && !host.isDestroyed()) host.send('vault-state',open);
  }
});
const watchInline=require('./inline-logins.cjs').installInlineLogins({ipcMain,webContents,guestOwners,
  normalGuest:g=>g.session===session.fromPartition(guestPartition),ownedGuest,vault:passwordVault,gate,method:verifier.method,loginOrigin,randomUUID});
require('./chrome-import.cjs').install({ipcMain,trustedShell,BrowserWindow,dialog,passwordVault,gate});
ipcMain.on('active-page-changed',event=>{if(trustedShell(event))selections.set(event.sender.id,(selections.get(event.sender.id)||0)+1)});
ipcMain.handle('vault-action', async (event, action, input) => {
  if (!trustedShell(event)) throw Error('Open Passwords from the browser toolbar.');
  const owner = event.sender.id;
  if (action === 'status') return {open:gate.active(owner), method:verifier.method()};
  if (action === 'lock') { gate.lock(owner); return; }
  if (!['unlock','list','save','remove','rename','reveal','copy','fill'].includes(action)) throw Error('Unknown password action.');
  const selection=selections.get(owner);
  const requestedFrame=action==='fill' ? ownedGuest(event,input?.guestId)?.mainFrame : undefined;
  const check = await gate.authorize(owner, action, action !== 'list');
  const valid = () => { check(); if (!trustedShell(event)) throw Error('The browser page changed.'); };
  valid();
  if (action === 'unlock') return;
  const store = passwordVault();
  if (action === 'list') { const rows=await store.list(); valid(); return rows; }
  if (action === 'save') return store.save(input, valid);
  if (action === 'rename') return store.rename(input, valid);
  if (action === 'remove') return store.remove(input, valid);
  const row=await store.get(action === 'fill' ? input?.id : input);
  valid();
  if (action === 'reveal') return row.password;
  if (action === 'copy') { clipboard.writeText(row.password); return; }
  if(selection!==selections.get(owner) || !requestedFrame || ownedGuest(event,input?.guestId)?.mainFrame!==requestedFrame)return 'wrong-site';
  return fillGuest(event, input?.guestId, row, input?.fieldToken);
});

ipcMain.handle('ask-page', async (event, request) => {
  if (!trustedShell(event) || !isMac || pendingAssistants.has(event.sender.id) ||
      typeof request?.question !== 'string' || typeof request?.text !== 'string') return null;
  const helper = [path.join(process.resourcesPath, 'page-assistant'), path.join(__dirname, '../dist/page-assistant')].find(existsSync);
  if (!helper) return null;
  const owner = event.sender.id;
  pendingAssistants.add(owner);
  try {
    return await new Promise(resolve => {
      const child = spawn(helper, [], { stdio: ['pipe', 'pipe', 'ignore'] });
      let output = '';
      const stop = () => child.kill('SIGKILL');
      const timeout = setTimeout(stop, 45000);
      event.sender.once('destroyed', stop);
      child.stdin.on('error', () => {});
      child.on('error', () => resolve(null));
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', chunk => { output += chunk; if (output.length > 32768) stop(); });
      child.on('close', code => {
        clearTimeout(timeout);
        if (!event.sender.isDestroyed()) event.sender.removeListener('destroyed', stop);
        if (code !== 0) return resolve(null);
        try {
          const result = JSON.parse(output);
          resolve(typeof result?.answer === 'string' && result.answer.trim() ? { answer: result.answer, model: 'Apple Intelligence' } : null);
        } catch { resolve(null); }
      });
      child.stdin.end(JSON.stringify({ title: String(request.title ?? '').slice(0, 400), question: request.question.slice(0, 1200), text: request.text.slice(0, 9500) }));
    });
  } finally { pendingAssistants.delete(owner); }
});

const showInitial=profiles.install({ipcMain,safeStorage,trustedShell,BrowserWindow,createWindow,shells,hasTransfers:win=>downloads.list(win.webContents.id).items.some(item=>!item.done)});
app.whenReady().then(async () => {
  app.setName('Deepsearch'); // Preserve the existing macOS Safe Storage service.
  const brandIcon = path.join(__dirname, '../dist/art/deepsearch-512.png');
  app.setAboutPanelOptions({applicationName:'OOton',applicationVersion:app.getVersion(),iconPath:brandIcon});
  if (isMac && app.dock && existsSync(brandIcon)) app.dock.setIcon(brandIcon);
  if (isMac && app.isPackaged && existsSync(path.join(__dirname,'../webauthn.json'))) {
    const {team} = require('../webauthn.json');
    app.configureWebAuthn({touchID:{keychainAccessGroup:webAuthnGroup(team)}});
  }
  powerMonitor.on('suspend', () => gate.lockAll());
  powerMonitor.on('lock-screen', () => gate.lockAll());
  if (await threats.initialize()) void threats.refresh();
  else await threats.refresh();
  const refreshTimer = setInterval(() => void threats.refresh(), 15 * 60 * 1000);
  refreshTimer.unref();
  app.once('will-quit', () => clearInterval(refreshTimer));
  configureSession(guestPartition);
  configureSession(peekPartition);
  const releaseFile = path.join(__dirname, '../release-channel.json');
  const localFile = path.join(__dirname, '../local-channel.json');
  const publicFile=path.join(__dirname,'../public-channel.json');
  if (app.isPackaged && !profiles.guest && existsSync(publicFile)) {
    checkForUpdates=require('./public-updates.cjs').configurePublic({
      app,dialog,shell,config:require(publicFile),
      hasTransfers:()=>[...shells].some(id=>downloads.list(id).items.some(item=>!item.done))
    });
  } else if (isMac && app.isPackaged && !profiles.guest && !existsSync(releaseFile) && existsSync(localFile)) {
    const updater=()=>require(path.join(process.resourcesPath,'update-swap.node'));
    const native={
      anotherProfile:()=>updater().anotherProfile(),
      exchange:(installed,staged)=>updater().exchange(installed,staged)
    };
    localUpdates=require('./local-updates.cjs').configureLocal({
      app,config:require(localFile),native,
      notify:options=>dialog.showMessageBox(options),
      hasTransfers:()=>[...shells].some(id=>downloads.list(id).items.some(item=>!item.done)),
      broadcast:state=>{
        for(const id of shells)webContents.fromId(id)?.send('software-update-state',state);
      },
      restore:()=>{if(!BrowserWindow.getAllWindows().length)createWindow();}
    });
    checkForUpdates=localUpdates.menu;
  } else if (isMac) checkForUpdates = require('./mac-updates.cjs').configureUpdates({
    app, updater:require('electron').autoUpdater,
    feed:app.isPackaged && existsSync(releaseFile) ? require(releaseFile).feed : null,
    notify:options=>dialog.showMessageBox(options)
  });
  installMenu();
  const firstWindow=createWindow();
  firstWindow.once('ready-to-show',()=>void localUpdates?.start());
  showInitial(firstWindow);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { app.quit(); });
