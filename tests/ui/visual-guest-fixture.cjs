const {EventEmitter} = require('node:events');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

async function lessonGuest(browser, viewport={width:960,height:680}) {
  const page=await browser.newPage({viewport,deviceScaleFactor:1});
  const file=path.join(__dirname,'visual-lesson.html');
  await page.goto(pathToFileURL(file).href);
  const cdp=await page.context().newCDPSession(page);
  const {frameTree}=await cdp.send('Page.getFrameTree');
  const {executionContextId}=await cdp.send('Page.createIsolatedWorld',{frameId:frameTree.frame.id,worldName:'Deepsearch tutor test'});
  async function evaluate(expression) {
    const result=await cdp.send('Runtime.evaluate',{contextId:executionContextId,expression,returnByValue:true,awaitPromise:true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  // Expose the closed shadow root in this fixture's test world only, to inspect painted elements.
  await evaluate('const attach=Element.prototype.attachShadow; Element.prototype.attachShadow=function(o){const s=attach.call(this,o);if(this.hasAttribute("data-deepsearch-ink"))globalThis.testInk=s;return s;}');
  const guest=Object.assign(new EventEmitter(),{
    id:20,isDestroyed:()=>page.isClosed(),getURL:()=>page.url(),
    captures:0, steps:null, source:null,
    async capturePage(){
      this.captures++;
      const png=await page.screenshot();
      return {isEmpty:()=>false,getSize:()=>page.viewportSize(),toPNG:()=>png};
    },
    async executeJavaScriptInIsolatedWorld(_id,[{code}]){
      const marker='globalThis.__deepsearchVisualTutor?.show(';
      if (code.startsWith(marker)) {
        const [,steps,source]=JSON.parse('['+code.slice(marker.length,-1)+']');
        this.steps=steps;this.source=source;
      }
      return evaluate(code);
    }
  });
  const ui=async expr=>evaluate('(()=>{const root=globalThis.testInk;'+expr+'})()');
  const click=async label=>{
    const rect=await ui('const b=root.querySelector('+JSON.stringify('button[aria-label="'+label+'"]')+').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]');
    await page.mouse.click(...rect);
  };
  return {page,guest,evaluate,ui,click};
}

module.exports={lessonGuest};
