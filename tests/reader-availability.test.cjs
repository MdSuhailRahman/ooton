const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');

const preload = readFileSync(require.resolve('../electron/guest.cjs'), 'utf8');
const site = 'https://lesson.test/';
const text = 'Compare the two diagrams and explain how the shape changes during each stage. ';

function fixture() {
  const handlers = new Map(), timers = new Map(), events = [];
  const container = {querySelector: () => true};
  const doc = {body:{}, hidden:false, addEventListener(){}, paragraphs:[], querySelector:() => true,
    getElementsByTagName() { return this.paragraphs; }};
  let mutations;
  function paragraph({words=text, article=true, excluded=false, visible=true, links=[]} = {}) {
    return {textContent:words, parentElement:container, checkVisibility:() => visible, getElementsByTagName:() => links,
      closest(selector) {
        if (selector.startsWith('nav,')) return excluded ? container : null;
        if (selector.startsWith('article,')) return article ? container : null;
        return container;
      }};
  }
  const location = {href:site};
  const context = vm.createContext({document:doc,location, process:{isMainFrame:false},
    require:() => ({ipcRenderer:{on:(event,handler) => handlers.set(event,handler)}}),
    window:{addEventListener(){},navigation:{addEventListener:(event,f) => handlers.set(event,f)}},
    MutationObserver:class {
      constructor(fn){this.fn=fn;} observe(){mutations=this.fn;} disconnect(){mutations=null;}
    },
    setTimeout(fn){timers.set(1,fn);return 1;},clearTimeout(id){timers.delete(id);},
    emit:(channel,payload) => events.push({channel, ...payload})
  });
  vm.runInContext(preload,context);
  return {doc, location, events, paragraph, watch:()=>vm.runInContext('watchReader(emit)',context),
    read:()=>vm.runInContext('hasReaderContent(document)',context), handlers,
    flush(){const fn=timers.get(1);timers.clear();fn?.();},
    changed(){mutations?.([{target:{nodeType:1,closest:()=>true},addedNodes:[],removedNodes:[]}]);}};
}

test('contextual Reader recognizes article and study prose and ignores hidden, navigation and link lists', () => {
  const f=fixture();
  for (const props of [{words:'Sign in'}, {visible:false}, {excluded:true}, {links:[{textContent:text}]}]) {
    f.doc.paragraphs=[f.paragraph(props)]; assert.equal(f.read(),false);
  }
  f.doc.paragraphs=[f.paragraph()]; assert.equal(f.read(),true);
  f.doc.paragraphs=[f.paragraph({article:false,words:text.repeat(5)})]; assert.equal(f.read(),true);
});

test('Reader discovery follows SPA content, binds each report to its URL and sleeps on background tabs', () => {
  const f=fixture();
  f.watch();
  f.location.href=site+'unit';
  f.handlers.get('currententrychange')();
  f.doc.paragraphs=[f.paragraph()];
  f.changed();f.flush();
  f.changed();f.flush();
  f.handlers.get('reader-visibility')(null,false);
  f.doc.paragraphs=[];f.changed();f.flush();
  assert.equal(f.events.length,2);
  f.handlers.get('reader-visibility')(null,true);
  assert.deepEqual(f.events.map(e => [e.url,e.available]),[[site,false],[site+'unit',true],[site+'unit',false]]);
});
