const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');

const source = fs.readFileSync(require.resolve('../src/CloverLens.tsx'), 'utf8');
const compiled = ts.transpileModule(source, {compilerOptions:{
  jsx:ts.JsxEmit.ReactJSX, module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022,
}});
const lens = {};
vm.runInNewContext(compiled.outputText, {exports:lens, require:name=>name.endsWith('.css') ? {} : require(name)});

function Stage({active}) {
  const {filterId, style} = lens.useOpticalGlass();
  return React.createElement('section', {style}, React.createElement(lens.CloverLens, {
    filterId, drawerId:'feed-'+filterId, discoverVisible:active, typing:active, busy:active,
  }));
}

test('each OO mark in split view binds its own optical filter and exposes three independent native logo actions', () => {
  const html = renderToStaticMarkup(React.createElement('main', null,
    React.createElement(Stage,{active:true}), React.createElement(Stage,{active:false})));
  const stages = [...html.matchAll(/<section\b.*?<\/section>/gs)].map(match=>match[0]);
  assert.equal(stages.length, 2);

  const expected = ['Focus search','Launch Qwen Visual Tutor','Toggle Discover news'];
  const ids = stages.map((stage, index) => {
    const id = /<filter id="([^"]+)"/.exec(stage)?.[1];
    assert.ok(id, 'the lens defines an optical filter');
    assert.ok(stage.includes('--optical-edge:url(&quot;#'+id+'&quot;)'));
    for (const asset of ['ooton-ring-left.png','ooton-ring-right.png','ooton-ton.png']) {
      assert.ok(stage.includes('src="./art/'+asset+'"'));
    }
    assert.match(stage, /<feDisplacementMap\b/);
    const buttons = stage.match(/<button\b[^>]*>/g) || [];
    assert.deepEqual(buttons.map(button=>/aria-label="([^"]+)"/.exec(button)?.[1]), expected);
    for (const button of buttons) {
      assert.match(button, /type="button"/);
      assert.doesNotMatch(button, /\bdisabled\b|tabindex="-1"/i);
    }
    const active = String(index===0);
    assert.ok(stage.includes('data-typing="'+active+'"'));
    assert.ok(stage.includes('data-busy="'+active+'"'));
    assert.ok(buttons[2].includes('aria-controls="feed-'+id+'"'));
    assert.ok(buttons[2].includes('aria-keyshortcuts="Shift+F10"'));
    assert.ok(buttons[2].includes('aria-pressed="'+active+'"'));
    return id;
  });
  assert.notEqual(ids[0], ids[1]);
});

test('logo zones invoke their actions and the wordmark opens workspaces from mouse or keyboard', () => {
  const calls = [];
  const mark = lens.CloverLens({
    filterId:'glass', drawerId:'feed', discoverVisible:false, typing:false, busy:false,
    onSearch:()=>calls.push('search'), onTutor:()=>calls.push('qwen'),
    onDiscover:()=>calls.push('discover'), onWorkspaces:()=>calls.push('workspaces'),
  });
  const buttons = [];
  function collect(node) {
    if (!React.isValidElement(node)) return;
    if (node.type==='button') buttons.push(node.props);
    else React.Children.forEach(node.props.children, collect);
  }
  collect(mark);
  for (const button of buttons) button.onClick();
  const ton = buttons.find(button=>button['aria-controls']==='feed');
  let prevented = 0;
  const preventDefault = ()=>{prevented++};
  ton.onContextMenu({preventDefault});
  ton.onKeyDown({key:'F10',shiftKey:true,preventDefault});
  ton.onKeyDown({key:'ContextMenu',preventDefault});
  ton.onKeyDown({key:'F10',shiftKey:false,preventDefault});
  assert.equal(prevented,3);
  assert.deepEqual(calls,['search','qwen','discover','workspaces','workspaces','workspaces']);
});
