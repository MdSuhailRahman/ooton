// Chromium supplies the live popup contents, including its opener and blob loader.
const { BrowserWindow, WebContentsView, ipcMain } = require('electron');
const {isTabURL} = require('./tab-url.cjs');
const previews = new Map();

function configurePreviews(trustedShell) {
  ipcMain.on('preview-control', (event, id, action, bounds) => {
    const entry = previews.get(id);
    if (!trustedShell(event) || entry?.owner !== event.sender.id) return;
    const {view} = entry, page = view.webContents;
    if (action === 'close') page.close();
    else if (action === 'reload') page.reload();
    else if (action === 'back' && page.navigationHistory.canGoBack()) page.navigationHistory.goBack();
    else if (action === 'forward' && page.navigationHistory.canGoForward()) page.navigationHistory.goForward();
    else if (action === 'hide') view.setVisible(false);
    else if (action === 'place' && bounds && ['x','y','width','height'].every(k=>Number.isInteger(bounds[k]))) {
      view.setBounds(bounds);
      view.setVisible(true);
    }
  });
}
function openPreview(host, guest, url, bindKeys) {
  return {action:'allow', createWindow(options) {
    const win = BrowserWindow.fromWebContents(host);
    const view = new WebContentsView({webContents:options.webContents,webPreferences:{
      session:guest.session,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true
    }});
    const page = view.webContents, id = page.id;
    previews.set(id,{owner:host.id,view});
    view.setVisible(false);
    win.contentView.addChildView(view);
    const send = message => {if (!host.isDestroyed()) host.send('shell-command',message)};
    const close = () => {if (!page.isDestroyed()) page.close()};
    host.once('destroyed',close);
    page.once('destroyed',()=>{
      previews.delete(id);host.removeListener('destroyed',close);
      if (!win.isDestroyed()) win.contentView.removeChildView(view);
      send({type:'preview-closed',previewId:id});
    });
    page.setWindowOpenHandler(({url:next})=>{
      if (isTabURL(next)) return openPreview(host,page,next,bindKeys);
      return {action:'deny'};
    });
    const guard = event=>{if(event.isMainFrame && !isTabURL(event.url))event.preventDefault()};
    page.on('will-frame-navigate',guard);page.on('will-redirect',guard);
    const update=()=>send({type:'preview-update',previewId:id,url:page.getURL()||'about:blank',title:page.getTitle(),
      canBack:page.navigationHistory.canGoBack(),canForward:page.navigationHistory.canGoForward()});
    for(const name of ['page-title-updated','did-navigate','did-navigate-in-page','did-stop-loading'])page.on(name,update);
    bindKeys(page,send);
    send({type:'open-url',url,previewId:id});
    return page;
  }};
}
function previewOwner(page) {
  const entry = previews.get(page.id);
  return entry?.view.webContents === page ? entry.owner : undefined;
}
module.exports={configurePreviews,openPreview,previewOwner};
