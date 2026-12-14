const {readFile, writeFile} = require('node:fs/promises');
const path = require('node:path');
const {downloadList, parseList} = require('../electron/dangerous-sites.cjs');

async function build() {
  let text;
  try { ({text} = await downloadList(fetch)); }
  catch {
    text = await readFile(path.join(__dirname, '../vendor/threat-list/seed.txt'), 'utf8');
    parseList(text);
    console.log('Using the bundled threat-list snapshot for this build.');
  }
  await writeFile(process.argv[2], text);
}
build().catch(error => { console.error('Could not package the initial threat list:', error.message); process.exitCode = 1; });
