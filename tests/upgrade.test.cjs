const {test}=require('node:test')
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const {bindKeyboard}=require('../electron/shortcuts.cjs')
const {readFileSync}=require('node:fs')
const {createHash}=require('node:crypto')
const vm=require('node:vm'),ts=require('typescript')

function source(name,globals={}){
  const code=readFileSync(require.resolve('../src/'+name+'.ts'),'utf8'),exports={}
  const js=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  vm.runInNewContext(js,{exports,...globals})
  return exports
}
for(const mac of [true,false])test((mac?'Option':'Alt')+' T toggles once and leaves reopen and Ctrl Alt T intact',()=>{
  const actions=[],events=new EventEmitter()
  bindKeyboard(events,command=>actions.push(command),mac)
  let consumed=0
  function send(mod){events.emit('before-input-event',{preventDefault(){consumed++}},{key:mac?'†':'t',type:'keyDown',code:'KeyT',...mod})}
  send({alt:true})
  send({alt:true,isAutoRepeat:true})
  send({alt:true,control:true})
  send({alt:true,isComposing:true})
  send({key:'T',shift:true,control:!mac,meta:mac})
  assert.deepEqual(actions,['tab-layout','reopen-tab'])
  assert.equal(consumed,3)
})
test('phone profile switch preserves the old session until reload and isolates new writes',()=>{
  const map=new Map(),localStorage={setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k)}
  const globals={window:{},localStorage,location:{reload(){}},crypto:global.crypto}
  const personal=source('mobileProfile',globals)
  personal.addPhoneProfile('School')
  const next=source('mobileProfile',globals)
  assert.equal(personal.phoneKey('session'),'session')
  assert.equal(next.phoneProfile.name,'School')
  assert.equal(next.phoneKey('session'),'session.'+next.phoneProfile.id)
  assert.throws(()=>next.addPhoneProfile('school'))
  assert.throws(()=>next.switchPhoneProfile('missing'))
  next.switchPhoneProfile('Default')
  assert.equal(source('mobileProfile',globals).phoneKey('session'),'session')
})
test('Tutor vocabulary keeps offsets for punctuation, accents and multi-piece words',()=>{
  const {wordPieces}=source('mobileTutor')
  const text='Éclair, playing!'
  const words=new Map([['eclair',9],[',',10],['play',11],['##ing',12]])
  const tokens=Array.from(wordPieces(text,words))
  assert.deepEqual(tokens.map(x=>x.id),[9,10,11,12,100])
  assert.deepEqual(tokens.map(x=>text.slice(x.start,x.end)),['Éclair',',','play','ing','!'])
})
test('packaged local model matches the pinned quantized weights',()=>{
  assert.equal(createHash('sha256').update(readFileSync('vendor/mobile-tutor/model.onnx')).digest('hex'),'a59cc2b740b9ad10299e3280bc9e7ef325a3fa98b9e39f1d9a8ebfb9d2384083')
})
