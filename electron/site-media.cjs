// Permissions belong to the requesting document in a normal browser tab.
function siteOrigin(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || (url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) return url.origin;
  } catch {}
  return null;
}

function installSiteMedia(profile, {normal, owner, confirmDevices, allowDevice, chooseDisplay, pageFor, requestZoom, siteShield, osBlocked}) {
  const documents = new WeakMap();
  function documentFor(page, url, main) {
    if (!normal || !main || !page || page.isDestroyed() || !owner(page)) return null;
    const origin = siteOrigin(url);
    if (!origin || siteOrigin(page.getURL()) !== origin || page.mainFrame.origin !== origin) return null;
    let record = documents.get(page);
    if (!record) {
      record = {origin, frame:page.mainFrame, grants:new Map()};
      documents.set(page,record);
      const navigate = details => {
        if (details.isMainFrame && !details.isSameDocument) clear();
      };
      const clear = () => {
        documents.delete(page);
        page.removeListener('did-start-navigation',navigate);
        page.removeListener('destroyed',clear);
      };
      page.on('did-start-navigation',navigate);
      page.once('destroyed',clear);
    }
    return record.origin === origin && record.frame === page.mainFrame ? record : null;
  }
  const revision = (origin,type) => siteShield?.revision(origin,type) ?? 0;
  const denied = (origin,type) => siteShield?.denies(origin,type) === true;
  function status(page,url,type) {
    const record = documentFor(page,url,true);
    if (!record || denied(record.origin,type)) return 'blocked';
    if (osBlocked?.(type)) return 'system-blocked';
    return record.grants.get(type) === revision(record.origin,type) ? 'allowed-once' : 'ask';
  }
  profile.setPermissionCheckHandler((page,permission,url,details) => {
    if (permission === 'fullscreen') return normal;
    if (permission !== 'media') return false;
    return details.isMainFrame && status(page,url,details.mediaType) === 'allowed-once';
  });
  profile.setPermissionRequestHandler((page,permission,done,details) => {
    if (permission === 'openExternal') {
      done(false);
      if (normal && page && details.externalURL && details.requestingUrl)
        requestZoom?.(page, details.externalURL, details.requestingUrl);
      return;
    }
    if (permission === 'fullscreen') return done(normal);
    if (!['media','display-capture'].includes(permission)) return done(false);
    const url = details.securityOrigin || details.requestingUrl;
    const record = documentFor(page,url,details.isMainFrame);
    if (!record) return done(false);
    // Display capture always goes through a source chooser.
    if (permission === 'display-capture') return done(true);
    const types = [...new Set(details.mediaTypes || [])];
    if (!types.length || !types.every(t=>t==='audio' || t==='video') || record.pending) return done(false);
    if (types.some(type=>denied(record.origin,type))) return done(false);
    const versions = types.map(type=>revision(record.origin,type));
    const missing = types.filter(type=>status(page,url,type) !== 'allowed-once');
    if (!missing.length) return done(true);
    record.pending = true;
    const current = () => !page.isDestroyed() && documents.get(page) === record &&
      page.mainFrame === record.frame && page.mainFrame.origin === record.origin && !!owner(page) &&
      types.every((type,i)=>!denied(record.origin,type) && revision(record.origin,type)===versions[i]);
    (async () => {
      if (!await confirmDevices(owner(page),record.origin,missing) || !current()) return false;
      for (const type of missing) {
        if (!await allowDevice(type) || !current()) return false;
      }
      missing.forEach(type=>record.grants.set(type,revision(record.origin,type)));
      return true;
    })().catch(()=>false).finally(()=>{record.pending=false}).then(done);
  });
  profile.setDisplayMediaRequestHandler((request,done) => {
    (async () => {
      const {frame,securityOrigin,userGesture,videoRequested} = request;
      if (!normal || !frame || frame.detached || !userGesture || !videoRequested) return null;
      const page = pageFor(frame);
      const record = documentFor(page,securityOrigin,frame===page?.mainFrame);
      if (!record) return null;
      const video = await chooseDisplay(owner(page),record.origin);
      return video && !frame.detached && documentFor(page,securityOrigin,true)===record ? {video} : null;
    })().catch(()=>null).then(done).catch(()=>{}); // A closed requesting frame can invalidate its callback.
  },{useSystemPicker:normal});
  return {status, canRequest:url=>!!siteOrigin(url)};
}

module.exports = {installSiteMedia};
