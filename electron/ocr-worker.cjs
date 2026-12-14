const {parentPort, workerData} = require('node:worker_threads');
const fs = require('node:fs');
const path = require('node:path');

async function recognize() {
  const folder = path.join(__dirname,'../vendor/screen-ocr');
  const engine = require(path.join(folder,'core.cjs'));
  const wasm = await engine({wasmBinary:fs.readFileSync(path.join(folder,'core.wasm')),print:()=>{},printErr:()=>{}});
  wasm.FS.writeFile('/eng.traineddata',fs.readFileSync(path.join(folder,'eng.traineddata')));
  wasm.FS.writeFile('/input',new Uint8Array(workerData.bytes));
  const api = new wasm.TessBaseAPI();
  try {
    if (api.Init('/', 'eng', 1) !== 0 || api.SetImageFile(1,0) !== 0) throw Error('OCR could not start');
    api.SetPageSegMode(11);
    api.SetVariable('user_defined_dpi','150');
    api.Recognize(null);
    const lines = new Map();
    for (const row of api.GetTSVText().trim().split('\n')) {
      const [level, page, block, paragraph, line, , x, y, w, h, confidence, ...text] = row.split('\t');
      const word=text.join(' ').trim();
      if (level !== '5' || Number(confidence)<28 || !word) continue;
      const key=[page,block,paragraph,line].join('/');
      let item=lines.get(key);
      if (!item) { item={x:Number(x),y:Number(y),right:Number(x),bottom:Number(y),words:[]}; lines.set(key,item); }
      item.right=Math.max(item.right,Number(x)+Number(w)); item.bottom=Math.max(item.bottom,Number(y)+Number(h));
      item.words.push(word);
    }
    return Array.from(lines.values()).slice(0,220).map(item=>{
      const col=Math.min(2,Math.max(0,Math.floor(1.5*(item.x+item.right)/workerData.width)));
      const row=Math.min(2,Math.max(0,Math.floor(1.5*(item.y+item.bottom)/workerData.height)));
      return '['+['top','middle','bottom'][row]+' '+['left','center','right'][col]+'] '+item.words.join(' ').slice(0,350);
    });
  } finally { api.End(); if (wasm.destroy) wasm.destroy(api); }
}
recognize().then(lines=>parentPort.postMessage({lines}),()=>parentPort.postMessage({error:true}));
