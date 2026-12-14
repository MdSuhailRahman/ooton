const zoomHost = host => ['zoom.us', 'zoom.com', 'zoomgov.com'].some(domain => host === domain || host.endsWith('.' + domain));

function canOpenZoom(source, target) {
  try {
    if (typeof target !== 'string' || target.length > 8192 || /[\s\\\x00-\x1f]/.test(target)) return false;
    const page = new URL(source), link = new URL(target);
    return page.protocol === 'https:' && zoomHost(page.hostname) && !page.port &&
      !page.username && !page.password && ['zoommtg:', 'zoomus:'].includes(link.protocol) &&
      zoomHost(link.hostname) && !link.username && !link.password && !link.port &&
      /^\/join\/?$/i.test(link.pathname) && !link.hash;
  } catch { return false; }
}

function createZoomLauncher({confirm, launch, failed}) {
  const pending = new WeakSet();
  return async (guest, win, target, source) => {
    if (!win || win.isDestroyed() || !guest || guest.isDestroyed() || pending.has(guest)) return;
    const frame = guest.mainFrame, page = guest.getURL();
    if (!canOpenZoom(page, target) || !canOpenZoom(source, target)) return;
    pending.add(guest);
    try {
      if (!await confirm(win) || win.isDestroyed() || guest.isDestroyed() ||
          guest.mainFrame !== frame || page !== guest.getURL()) return;
      try { await launch(target); }
      catch { if (!win.isDestroyed()) await failed(win); }
    } finally { pending.delete(guest); }
  };
}
module.exports = {canOpenZoom, createZoomLauncher};
