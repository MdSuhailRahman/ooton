const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const {repository,partition,guestContext}=require('../electron/profiles.cjs');
const {bindKeyboard}=require('../electron/shortcuts.cjs');
const appearance={name:'Sage',icon:'study',accent:'sage'};
function scratch(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ooton-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
function source(name,modules={},globals={}) {
  const file=path.join(__dirname,'../src',name),out={};
  const {outputText}=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}});
  vm.runInNewContext(outputText,{require:k=>Object.hasOwn(modules,k)?modules[k]:k==='./mobileProfile'?source('mobileProfile.ts',{},globals):require(k),exports:out,URL,crypto:global.crypto,...globals},{filename:file});
  return out;
}
test('migration copies legacy shell state, encrypted vault and guest cookie partition only into Default',t=>{
  const dir=scratch(t),old=path.join(dir,'Untitled'),repo=repository(path.join(dir,'Ooton'));
  const fixture={'Local Storage/leveldb/000101.ldb':'old favorites and tabs','Partitions/untitled-web/Cookies':'cookie fixture','passwords.v1.enc':'opaque fixture'};
  for(const [p,s] of Object.entries(fixture)){const dst=path.join(old,p);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.writeFileSync(dst,s);}
  const initial=repo.create({...appearance,name:'Default'},'Default',old);
  const second=repo.create(appearance);
  assert.ok(initial.hasCompletedOnboarding);assert.equal(second.hasCompletedOnboarding,false);
  assert.notEqual(partition(second.id),partition(initial.id));assert.equal(partition(second.id),'persist:profile-'+second.id);
  for(const [p,s] of Object.entries(fixture)){
    const relative=p.replace('untitled-web','profile-default');
    assert.equal(fs.readFileSync(path.join(repo.directory('Default'),relative),'utf8'),s);
    assert.equal(fs.existsSync(path.join(repo.directory(second.id),relative)),false);
    assert.equal(fs.readFileSync(path.join(old,p),'utf8'),s);
  }
  repo.complete(second.id);repo.update(second.id,{...appearance,name:'Study'});repo.activate(second.id);
  const restart=repository(path.join(dir,'Ooton'));assert.equal(restart.get(second.id).hasCompletedOnboarding,true);assert.equal(restart.last(),second.id);
  assert.throws(()=>repo.get('../Default'));assert.throws(()=>repo.create({...appearance,name:' '}));
});
test('Guest sessions never register a persistent partition or affect the last-used profile',t=>{
  const repo=repository(scratch(t));repo.create(appearance,'Default');const a=guestContext(),b=guestContext();
  t.after(()=>[a,b].forEach(g=>fs.rmSync(g.directory,{recursive:true,force:true})));
  assert.ok(a.guest&&a.hasCompletedOnboarding);assert.ok(!a.partition.startsWith('persist:'));assert.notEqual(a.partition,b.partition);assert.notEqual(a.directory,b.directory);
  assert.deepEqual(repo.list().map(p=>p.id),['Default']);assert.equal(repo.last(),'Default');
});
test('only unfinished profiles select Welcome, preserving existing tabs and legacy route aliases',()=>{
  const routes=source('internalRoutes.ts');
  const globals={window:{},localStorage:{getItem:()=>JSON.stringify({workspace:'Work',selected:{Work:'site'},tabs:[{id:'site',url:'https://example.com',workspace:'Work'}]})}};
  const {initialSession}=source('session.ts',{'./internalRoutes':routes,'../electron/tab-url.cjs':require('../electron/tab-url.cjs')},globals);
  for(const [profile,count] of [[{hasCompletedOnboarding:false},1],[{hasCompletedOnboarding:true},0],[{guest:true},0]]){
    const s=initialSession(profile),matches=s.tabs.filter(t=>t.url==='ooton://welcome');assert.equal(matches.length,count);
    assert.equal(s.selected.Work,count?matches[0].id:'site');assert.ok(s.tabs.some(t=>t.id==='site'));
  }
  assert.equal(routes.internalRoute('deepsearch://history'),'history');assert.equal(routes.internalURL('settings'),'ooton://settings');
});
test('profile badge changes monogram, SF-style icon and guest portrait across profiles; keyboard opens switcher',()=>{
  const {ProfileIcon}=source('Profiles.tsx',{'./profiles.css':{},'./personalPhotos':source('personalPhotos.ts'),'./Icons':{default:({name})=>React.createElement('i',null,name)},'./ToolDialog':{}});
  const draw=profile=>renderToStaticMarkup(React.createElement(ProfileIcon,{profile}));
  const initial=draw({...appearance,name:'Sample',icon:'initial'});assert.match(initial,/>S<\/span>/);
  assert.match(draw(appearance),/>study</);assert.match(draw({...appearance,icon:'guest'}),/<circle/);
  assert.match(draw({...appearance,name:'Sample',photo:'data:image/webp;base64,AAAA'}), /<img [^>]*src="data:image\/webp;base64,AAAA"/);
  assert.notEqual(initial,draw({...appearance,accent:'blue',icon:'initial'}));
  const events=new(require('node:events').EventEmitter)(),commands=[];bindKeyboard(events,c=>commands.push(c),true);
  events.emit('before-input-event',{preventDefault(){}},{type:'keyDown',meta:true,shift:true,key:'M'});assert.deepEqual(commands,['profiles']);
});
test('studio releases its bake resources immediately and reflection texture on unmount, including failed initialization',()=>{
  const released=[];let fail=false;
  class Generator{fromScene(){if(fail)throw Error('No graphics context');return {texture:'reflection',dispose(){released.push('target')}}}dispose(){released.push('generator')}}
  class Room{dispose(){released.push('room')}}
  const {installStudioEnvironment}=source('welcomeStudio.ts',{three:{PMREMGenerator:Generator},'three/examples/jsm/environments/RoomEnvironment.js':{RoomEnvironment:Room}});
  const scene={};const close=installStudioEnvironment({},scene,()=>released.push('frame'));
  assert.equal(scene.environment,'reflection');assert.deepEqual(released,['frame','generator','room']);
  close();assert.equal(scene.environment,null);assert.equal(released.at(-1),'target');fail=true;
  assert.throws(()=>installStudioEnvironment({},scene,()=>{}));assert.deepEqual(released.slice(-2),['generator','room']);
});
test('focus presets merge into this workspace and profile once and preserve the selected tab',()=>{
  const routes=source('internalRoutes.ts'),session=source('session.ts',{'./internalRoutes':routes,'../electron/tab-url.cjs':require('../electron/tab-url.cjs')});
  const {seedWorkspaceTabs,focusPresets}=source('welcomePresets.ts',{'./session':session});
  const first=session.freshSession(),id=first.selected.Work;
  const saved=new Map(),store={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)};
  const {saveSite,seedStartSites}=source('startSites.ts',{'./session':session,'./wallpapers':{}},{localStorage:store});
  saveSite('favorites','Work',{title:'Mine',url:'https://example.org/'});
  for(const preset of Object.keys(focusPresets)){
    const sites=focusPresets[preset],seeded=seedWorkspaceTabs(first,'Work',preset);
    assert.equal(seeded.selected.Work,id);assert.equal(seeded.tabs.length,first.tabs.length+sites.length);
    assert.equal(seedWorkspaceTabs(seeded,'Work',preset),seeded);
    seedStartSites('Work',sites);seedStartSites('Work',sites);
    const data=JSON.parse(store.getItem('untitled.start-page.v1'));
    assert.deepEqual(data.shortcuts.Work.slice(0,3).map(s=>s.url),Array.from(sites,s=>s.url));
    assert.equal(new Set(data.favorites.map(s=>s.url)).size,data.favorites.length);
    assert.ok(data.favorites.some(s=>s.title==='Mine'));assert.equal(data.shortcuts.Study[0].title,'Wikipedia');
  }
});

test('launch reveal is scoped to returning profiles and honors the selected reaction and Reduce Motion',()=>{
  const {shouldReveal,revealDuration}=source('launch.ts');
  assert.equal(shouldReveal({hasCompletedOnboarding:true}),true);
  for(const profile of [undefined,{hasCompletedOnboarding:false},{guest:true,hasCompletedOnboarding:true}]) {
    assert.equal(shouldReveal(profile),false);
  }
  assert.equal(revealDuration('Crisp',false),360);
  assert.equal(revealDuration('Dynamic',false),440);
  assert.equal(revealDuration('Minimal',false),0);
  for(const choice of ['Crisp','Dynamic','Minimal']) assert.equal(revealDuration(choice,true),0);
});

test('startup inserts separate ring and wordmark layers only for animated reactions',()=>{
  const launch=source('launch.ts');
  const {default:Reveal}=source('LaunchReveal.tsx',{'./launch':launch,'./launch.css':{}});
  function render(reaction,backdrop,preview=false){
    return renderToStaticMarkup(React.createElement(Reveal,{reaction,backdrop,preview,wallpaper:'./wallpapers/meadow.jpg'}));
  }
  const normal=render('Crisp','Live Wallpaper Veil');
  assert.match(normal,/class="launch-impact"/);
  assert.match(normal,/class="launch-ring-left" src="\.\/art\/ooton-ring-left\.png"/);
  assert.match(normal,/class="launch-ring-right" src="\.\/art\/ooton-ring-right\.png"/);
  assert.match(normal,/--launch-duration:360ms/);
  assert.match(normal,/background-image:url\(\.\/wallpapers\/meadow.jpg\)/);
  const dynamic=render('Dynamic','Obsidian Studio');
  assert.match(dynamic,/--launch-duration:440ms/);
  assert.doesNotMatch(dynamic,/background-image/);
  assert.equal(render('Minimal','Adaptive Glass'),'');
  assert.match(render('Minimal','Adaptive Glass',true),/data-still="true"/);
});

test('launch starts on a visible paint after native show and logo decode, and cancels on unmount',async()=>{
  const document=Object.assign(new EventTarget(),{hidden:true});
  const frames=new Map();
  let frame=0,started=0,dismissed=0,show,decode;
  const shown=new Promise(resolve=>{show=resolve});
  const image=new Promise(resolve=>{decode=resolve});
  const stage={querySelectorAll:()=>[{decode:()=>image}]};
  const {prepareReveal}=source('launch.ts',{},{
    window:{nativeBrowser:{whenWindowShown:()=>shown}}, document,
    requestAnimationFrame:fn=>{frames.set(++frame,fn);return frame},
    cancelAnimationFrame:id=>frames.delete(id),
  });
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  function paint(){const jobs=[...frames.values()];frames.clear();jobs.forEach(fn=>fn());}
  function prepare(){return prepareReveal(stage,()=>++started,()=>++dismissed);}
  const cancel=prepare();
  decode();await flush();
  assert.equal(frames.size,0);
  show(true);await flush();
  assert.equal(frames.size,0);
  document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));
  paint();assert.equal(started,0);
  paint();assert.equal(started,1);
  cancel();
  const cancelReplay=prepare();await flush();paint();cancelReplay();paint();
  assert.equal(started,1);
  assert.equal(dismissed,0);
});
