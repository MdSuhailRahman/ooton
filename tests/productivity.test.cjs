const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const js=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/productivity.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022}}).outputText;
test('palette scopes, fuzzy matching, arithmetic precedence and currency syntax',async()=>{
 const {searchChoices,calculate,currencyRequest}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
 const entries=['tabs','bookmarks','history','pages'].map(group=>({group,label:'Deepsearch',url:'https://example.org'}));
 for(const group of ['tabs','bookmarks','history'])assert.deepEqual(searchChoices('@'+group+' dpsr',entries),entries.filter(e=>e.group===group));
 assert.equal(calculate('-(3 + 4) * 2 + 6 / 3'),-12);assert.equal(calculate('1/0'),undefined);assert.equal(calculate('alert(1)'),undefined);
 assert.deepEqual(currencyRequest('EUR to BDT'),{from:'EUR',to:'BDT',amount:1});assert.equal(currencyRequest('12.5 eur in bdt').amount,12.5);
});
