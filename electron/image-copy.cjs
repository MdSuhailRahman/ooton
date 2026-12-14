// Only attached to normal browser tabs. No image URLs, byte buffers or clipboard
// contents need to cross the boundary between a site and the browser.
function watchImageCopy(guest, host, Menu, BrowserWindow) {
  function copyAt(x, y) {
    if (guest.isDestroyed() || host.isDestroyed() ||
        ![x,y].every(n => Number.isInteger(n) && n >= 0 && n < 0x7fffffff)) return false;
    guest.copyImageAt(x,y);
    return true;
  }

  // The isolated preload rechecks the original hit after the shell button click.
  guest.ipc.handle('copy-guest-image', (event, x, y) => {
    if (guest.isDestroyed() || event.sender !== guest || !event.senderFrame ||
        event.senderFrame !== guest.mainFrame || ![x,y].every(n => Number.isFinite(n) && n >= 0)) return false;
    const zoom = guest.getZoomFactor();
    return copyAt(Math.round(x * zoom), Math.round(y * zoom));
  });

  guest.on('context-menu', (event, params) => {
    if (params.mediaType !== 'image' || !params.hasImageContents || host.isDestroyed()) return;
    const owner = BrowserWindow.fromWebContents(host);
    if (!owner || owner.isDestroyed()) return;
    const {x, y, frame} = params;
    const page = guest.mainFrame;
    event.preventDefault();
    Menu.buildFromTemplate([{
      label: 'Copy Image',
      click() {
        if (guest.isDestroyed() || page !== guest.mainFrame || frame?.isDestroyed()) return;
        // Context menu coordinates are already in device-independent pixels.
        copyAt(x,y);
      },
    }]).popup({window:owner});
  });
}

module.exports = {watchImageCopy};
