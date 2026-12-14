const {createHash} = require('node:crypto');
function webAuthnGroup(team) {
  if (!/^[A-Z0-9]{10}$/.test(team || '')) throw Error('Use the 10-character Apple team ID.');
  return team + '.local.deepsearch.browser.webauthn';
}
function installAccountChooser(profile, {ownerFor, choose, remember}) {
  profile.on('select-webauthn-account', (event, details, done) => {
    event.preventDefault();
    (async () => {
      const frame = details.frame, owner = frame && ownerFor(frame);
      if (!owner || !details.accounts?.length) return;
      const origin = frame.origin, url = new URL(origin), rp = details.relyingPartyId;
      if (!(url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost')) ||
          !(url.hostname === rp || url.hostname.endsWith('.'+rp))) return;
      const index = await choose(owner, rp, details.accounts.map(a => String(a.name || a.displayName || 'Passkey').slice(0,160)));
      const account = details.accounts[index];
      if (!account || !Number.isInteger(index) || index < 0 || frame.detached || frame.origin !== origin || ownerFor(frame) !== owner) return;
      const reference = {id:'pk-'+createHash('sha256').update(rp+'\0'+account.credentialId).digest('hex'),
        kind:'passkey', origin, rp, username:String(account.name || account.displayName || ''), selectedAt:Date.now()};
      // This is public selection metadata. Chromium and the authenticator retain the key material.
      void Promise.resolve().then(() => remember(reference)).catch(() => {});
      return account.credentialId;
    })().then(id => done(id), () => done());
  });
}
module.exports = {webAuthnGroup, installAccountChooser};
