const {constants} = require('node:fs');
const {open} = require('node:fs/promises');
const {fileURLToPath} = require('node:url');
const {Readable} = require('node:stream');
const {isTabURL} = require('./tab-url.cjs');

// Local HTML can run its own inline scripts in an opaque sandbox. Its resources
// must be embedded so opening an attachment cannot expose adjacent local files.
async function serveLocalHTML(request) {
  if (request.method !== 'GET' || !request.url.startsWith('file:') || !isTabURL(request.url, true))
    return new Response(null, {status: 403});
  let file;
  try {
    file = await open(fileURLToPath(request.url), constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
    if (!(await file.stat()).isFile()) { await file.close(); return new Response(null, {status: 403}); }
    return new Response(Readable.toWeb(file.createReadStream()), {headers: {
      'Content-Type': 'text/html',
      'Content-Security-Policy': "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Cache-Control':'no-store'
    }});
  } catch { await file?.close().catch(() => {}); return new Response(null, {status: 404}); }
}
module.exports = {serveLocalHTML};
