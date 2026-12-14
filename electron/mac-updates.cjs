function publisherFeed(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    throw Error('Use a publisher-controlled HTTPS URL for the release feed.');
  return url.href;
}

// The URL comes only from the signed app's packaged release configuration.
function configureUpdates({app, updater, feed, notify, interval = setInterval}) {
  let busy = false, ready = false, interactive = false;
  async function report(message) { await notify({message, buttons:['OK']}); }
  function check(manual = false) {
    if (!feed) { if (manual) void report('This build uses manual updates.'); return; }
    if (ready) { if (manual) void promptRestart(); return; }
    interactive ||= manual;
    if (busy) return;
    busy = true;
    try { updater.checkForUpdates(); } catch { failed(); }
  }
  function failed() {
    busy = false;
    if (interactive) void report('OOton could not check for updates. Try again when online.');
    interactive = false;
  }
  async function promptRestart() {
    const result = await notify({message:'An OOton update is ready.', detail:'Restart to install the verified update.',
      buttons:['Later','Restart and update'], defaultId:0, cancelId:0});
    if (result.response === 1) updater.quitAndInstall();
  }
  if (feed) {
    updater.setFeedURL({url:publisherFeed(feed), serverType:'json'});
    updater.on('error', failed);
    updater.on('update-not-available', () => {
      busy = false;
      if (interactive) void report('You have the latest published OOton build.');
      interactive = false;
    });
    updater.on('update-downloaded', () => { busy = false; ready = true; interactive = false; void promptRestart(); });
    const timer = interval(() => check(), 4 * 60 * 60 * 1000);
    timer.unref();
    app.once('will-quit', () => clearInterval(timer));
    check();
  }
  return () => check(true);
}
module.exports = {publisherFeed, configureUpdates};
