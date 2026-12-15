type Runtime=typeof import('onnxruntime-web')
type Model={ort:Runtime;model:import('onnxruntime-web').InferenceSession;words:Map<string,number>}
let pending:Promise<Model>|undefined
async function load():Promise<Model>{
  const root=new URL('./tutor/',document.baseURI).href
  const ort:Runtime=await import(/* @vite-ignore */ root+'runtime.js')
  async function asset(name:string){
    const response=await fetch(root+name)
    if(!response.ok)throw Error('Missing offline asset')
    return response
  }
  ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths={mjs:root+'module.js'}
  ort.env.wasm.wasmBinary=await (await asset('ort-wasm-simd-threaded.wasm')).arrayBuffer()
  const model=await ort.InferenceSession.create(new Uint8Array(await (await asset('model.onnx')).arrayBuffer()),{executionProviders:['wasm']})
  const vocab=await (await asset('vocab.txt')).text()
  return {ort,model,words:new Map(vocab.split(/\r?\n/).map((w,i)=>[w,i]))}
}
export function wordPieces(text:string,words:Map<string,number>){
  type Token={id:number;start:number;end:number}
  const out:Token[]=[]
  for(const match of text.matchAll(/[\p{L}\p{N}]+|[^\s]/gu)){
    const word=match[0].normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
    const pos=match.index!,pieces:Token[]=[]
    let start=0
    while(start<word.length&&word.length<=100){
      let end=word.length,id:number|undefined
      while(end>start){
        id=words.get((start?'##':'')+word.slice(start,end))
        if(id!==undefined)break
        end--
      }
      if(id===undefined)break
      pieces.push({id,start:pos+start,end:pos+end})
      start=end
    }
    if(start!==word.length)out.push({id:100,start:pos,end:pos+match[0].length})
    else out.push(...pieces)
  }
  return out
}
export async function answerQuestion(question:string,passage:string){
  pending??=load().catch(err=>{pending=undefined;throw err})
  const {ort,model,words}=await pending
  const prefix=[101,...wordPieces(question,words).slice(0,48).map(t=>t.id),102]
  const text=wordPieces(passage,words).slice(0,300)
  const ids=[...prefix,...text.map(t=>t.id),102]
  const tensor=(values:number[])=>new ort.Tensor('int64',BigInt64Array.from(values,BigInt),[1,ids.length])
  const inputs:Record<string,import('onnxruntime-web').Tensor>={input_ids:tensor(ids),attention_mask:tensor(ids.map(()=>1))}
  if(model.inputNames.includes('token_type_ids'))inputs.token_type_ids=tensor(ids.map((_,i)=>Number(i>=prefix.length)))
  const output=await model.run(inputs)
  const first=output.start_logits.data as Float32Array,last=output.end_logits.data as Float32Array
  let best=first[0]+last[0],result=''
  for(let i=0;i<text.length;i++)for(let j=i;j<Math.min(i+32,text.length);j++){
    const score=first[prefix.length+i]+last[prefix.length+j]
    if(score>best){best=score;result=passage.slice(text[i].start,text[j].end)}
  }
  return result||'I couldn’t find an answer in this passage. Try a shorter excerpt or rephrase the question.'
}
