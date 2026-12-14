const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = readFileSync(require.resolve('../src/searchSuggestions.ts'), 'utf8');
const compiled = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022}});
const exportsUnderTest = {};
vm.runInNewContext(compiled.outputText, {exports:exportsUnderTest, URL});

test('suggestions stop reading imported bookmarks once six unique results are available', () => {
  const site = n => ({title:'Example ' + n,url:'https://example.org/' + n});
  const untouched = {get title(){throw new Error('Read beyond the result limit')}};
  const favorites = [site(0),site(0),site(1),site(2),site(3),site(4),untouched];
  const rows = exportsUnderTest.searchSuggestions('example', [untouched], favorites, [untouched], []);
  assert.deepEqual(Array.from(rows,r=>r.label), ['example','Example 0','Example 1','Example 2','Example 3','Example 4']);
});

test('sparse queries still reach history and remote suggestions after favorites and shortcuts', () => {
  const site = host => ({title:host,url:'https://'+host+'.example'});
  const rows = exportsUnderTest.searchSuggestions('bird',[site('birdwatch')],[site('birdlife'),site('books')],[site('birdwatch'),site('birding')],['bird','bird migration']);
  assert.deepEqual(Array.from(rows,r=>r.detail), ['Google Search','Favorite','Speed Dial','History','Google suggestion']);
});
