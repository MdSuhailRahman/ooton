const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const cwd = path.resolve(__dirname, '..');
const config = require('../package.json').build.dmg;

test('Retina installer artwork matches the logical Finder window', () => {
  const art = readFileSync(path.join(cwd, config.background));
  assert.equal(art.toString('ascii', 12, 16), 'IHDR');
  assert.equal(art.readUInt32BE(16), config.window.width * 2);
  assert.equal(art.readUInt32BE(20), config.window.height * 2);
  const density = art.indexOf('pHYs');
  assert.ok(density > 0);
  assert.equal(Math.round(art.readUInt32BE(density + 4) * 0.0254), 144);
});

test('packaging removes injected FinderInfo only from the signed app', {skip:process.platform !== 'darwin'}, () => {
  execFileSync('python3', ['-B', 'tests/dmg-catalog.py'], {cwd});
});

test('Finder reads both icon coordinates and the image alias from the layout leaf', {skip:process.platform !== 'darwin'}, () => {
  const buffer = execFileSync('python3', ['-B', '-c', [
    "import sys,runpy; m=runpy.run_path('scripts/package-dmg.py')",
    "sys.stdout.buffer.write(m['finder_store'](m['background_alias'](123456,19,21,123460)))"
  ].join(';')], {cwd});
  assert.equal(buffer.toString('ascii', 4, 8), 'Bud1');
  const table = 4 + buffer.readUInt32BE(8);
  const block = id => 4 + (buffer.readUInt32BE(table + 8 + id * 4) & ~31);
  const dsdb = buffer.indexOf('DSDB', table);
  const header = block(buffer.readUInt32BE(dsdb + 4));
  let cursor = block(buffer.readUInt32BE(header)) + 4;
  const count = buffer.readUInt32BE(cursor);
  const values = new Map();
  cursor += 4;
  for (let i=0; i<count; i++) {
    const size = buffer.readUInt32BE(cursor) * 2;
    cursor += 4;
    const name = Buffer.from(buffer.subarray(cursor, cursor + size)).swap16().toString('utf16le');
    cursor += size;
    const key = buffer.toString('ascii', cursor, cursor+4);
    const kind = buffer.toString('ascii', cursor+4, cursor+8);
    cursor += 8;
    const length = kind === 'blob' ? buffer.readUInt32BE(cursor) : 4;
    if (kind === 'blob') cursor += 4;
    values.set(name + '/' + key, buffer.subarray(cursor, cursor+length));
    cursor += length;
  }
  for(const [name, x] of [['OOton.app',165], ['Applications',375]]) {
    const loc = values.get(name + '/Iloc');
    assert.deepEqual([loc.readUInt32BE(0), loc.readUInt32BE(4)], [x,195]);
  }
  assert.equal(values.get('./vstl').toString(), 'icnv');
  assert.equal(values.get('./icvl').toString(), 'icnv');
  const plistKey = (record, key) => execFileSync('plutil', ['-extract', key, 'raw', '-o','-', '-'], {input:values.get('./' + record)}).toString().trim();
  assert.equal(plistKey('bwsp','WindowBounds'), '{{100, 100}, {540, 340}}');
  assert.equal(plistKey('icvp','backgroundType'), '2');
  const alias = Buffer.from(plistKey('icvp','backgroundImageAlias'), 'base64');
  assert.equal(alias.readUInt16BE(4), alias.length);
  assert.equal(alias.readUInt32BE(38), 123456);
  assert.equal(alias.readUInt32BE(46), 19);
  assert.equal(alias.readUInt32BE(114), 21);
  assert.equal(alias.readUInt32BE(118), 123460);
  assert.equal(alias.readInt16BE(130), -1);
  assert.equal(alias.readInt16BE(132), -1);
  assert.ok(alias.includes(Buffer.from('/.background/dmg-background.png')));
  const bookmark = values.get('./pBBk');
  assert.equal(bookmark.toString('ascii', 0, 4), 'alis');
  assert.equal(bookmark.readUInt32LE(4), bookmark.length);
  assert.ok(bookmark.includes(alias));
  assert.deepEqual(Buffer.from(plistKey('icvp','backgroundImageBoomark'), 'base64'), bookmark);
  assert.equal(bookmark.includes(Buffer.from('/Users/')), false);
});
