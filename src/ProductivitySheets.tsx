import {useEffect,useRef,useState} from 'react'
import ToolDialog from './ToolDialog'
import Icon from './Icons'

export function QuickPeek({url,expand,close}:{url:string;expand(url:string):void;close():void}) {
  const host=useRef<HTMLDivElement>(null),[current,setCurrent]=useState(url),[status,setStatus]=useState('Loading preview…')
  useEffect(()=>{
    const slot=host.current;if(!slot)return
    const view=document.createElement('webview') as HTMLElement & {getURL():string;setAudioMuted(value:boolean):void}
    let failed=false
    view.setAttribute('partition','untitled-peek'); view.setAttribute('aria-label','Preview webpage');view.setAttribute('src',url)
    const update=()=>{try{const next=new URL(view.getURL());if(/^https?:$/.test(next.protocol)&&!next.username&&!next.password)setCurrent(next.href)}catch{/* Guest is still attaching. */}}
    view.addEventListener('dom-ready',()=>view.setAudioMuted(true))
    view.addEventListener('did-start-loading',()=>{failed=false;setStatus('Loading preview…')})
    view.addEventListener('did-navigate',update);view.addEventListener('did-navigate-in-page',update)
    view.addEventListener('did-finish-load',()=>{update();if(!failed)setStatus('')})
    view.addEventListener('did-fail-load',e=>{const error=e as Event & {isMainFrame?:boolean;errorCode?:number};if(error.isMainFrame!==false&&error.errorCode!==-3){failed=true;setStatus('This link could not be previewed.')}})
    slot.append(view);return ()=>view.remove()
  },[url])
  return <ToolDialog label="Link preview" kind="glance-sheet" close={close}><header className="sheet-head"><button aria-label="Close" title="Close Quick Peek" onClick={close}><Icon name="stop" size={17}/></button><span title={current}>{new URL(current).host}</span><button className="expand-peek" onClick={()=>expand(current)}>Open in tab <span aria-hidden="true">↗</span></button></header><div className="glance-page" ref={host}/>{status&&<div className="glance-status" role="status">{status}</div>}</ToolDialog>
}

type Paper='Light'|'Sepia'|'Dark'
function preferences(dark:boolean):{paper:Paper;size:number} {
  try {const p=JSON.parse(localStorage.getItem('deepsearch.reader.v1')||'null');if(p&&['Light','Sepia','Dark'].includes(p.paper)&&Number.isFinite(p.size))return {paper:p.paper,size:Math.max(14,Math.min(32,p.size))}}catch{}
  return {paper:dark?'Dark':'Light',size:20}
}
export function Reader({id,url,dark,close}:{id:number;url:string;dark:boolean;close():void}) {
  const [article,setArticle]=useState<ReaderArticle|null>(),[prefs,setPrefs]=useState(()=>preferences(dark))
  useEffect(()=>{let live=true;setArticle(undefined);const request=window.nativeBrowser?.readArticle?.(id,url);if(!request)setArticle(null);else void request.then(a=>{if(live)setArticle(a)}).catch(()=>{if(live)setArticle(null)});return ()=>{live=false}},[id,url])
  useEffect(()=>{try{localStorage.setItem('deepsearch.reader.v1',JSON.stringify(prefs))}catch{}},[prefs])
  return <div className="reader-stage" onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <ToolDialog modal={false} kind={'reader-sheet paper-'+prefs.paper.toLowerCase()} label="Reader mode" close={close}>
    <header className="sheet-head"><button onClick={close} aria-label="Close" title="Close Reader Mode"><Icon name="stop" size={17}/></button><span>Reader</span><div className="reader-controls"><button aria-label="Decrease font size" disabled={prefs.size<=14} onClick={()=>setPrefs(p=>({...p,size:p.size-2}))}>A−</button><button aria-label="Increase font size" disabled={prefs.size>=32} onClick={()=>setPrefs(p=>({...p,size:p.size+2}))}>A+</button><select aria-label="Reader paper" value={prefs.paper} onChange={e=>setPrefs(p=>({...p,paper:e.target.value as Paper}))}>{['Light','Sepia','Dark'].map(p=><option key={p}>{p}</option>)}</select></div></header>
    <div className="reader-scroll">{article?<article className="reader-paper" data-paper={prefs.paper} style={{fontSize:prefs.size}}><header>{article.site&&<small>{article.site}</small>}<h1>{article.title}</h1>{article.byline&&<p className="reader-byline">{article.byline}</p>}</header>{article.blocks.map((b,i)=>{
      if(b.kind==='image')return <img key={i} src={b.url} alt={b.text} referrerPolicy="no-referrer" loading="lazy"/>
      if(b.kind==='heading')return <h2 key={i}>{b.text}</h2>
      if(b.kind==='quote')return <blockquote key={i}>{b.text}</blockquote>
      if(b.kind==='code')return <pre key={i}><code>{b.text}</code></pre>
      return <p key={i} className={'reader-'+b.kind}>{b.text}</p>
    })}</article>:<p className="reader-status" role="status">{article===undefined?'Finding the article…':'This page has no readable article.'}</p>}</div>
    </ToolDialog>
  </div>
}
