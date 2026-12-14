import { useEffect, useRef, useState } from 'react';
import { VisualTutorStatus, asksForDrawing } from './VisualTutorStatus';

export function QwenScreen({onVisualExplain,onActivity}: {onActivity?(active:boolean):void;onVisualExplain?:(question:string)=>void}) {
  const api = window.nativeBrowser?.screenQwen;
  const [ready, setReady] = useState(false);
  const [checked, setChecked] = useState(false);
  const [snapshot, setSnapshot] = useState<ScreenSnapshot | null>(null);
  const [turns, setTurns] = useState<QwenTurn[]>([]);
  const [question, setQuestion] = useState('');
  const [kind, setKind] = useState<ScreenKind>('area');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const processing=Boolean(busy);
  useEffect(()=>{
    if(processing){onActivity?.(true);return ()=>onActivity?.(false);}
  },[processing,onActivity]);
  const alive = useRef(false);
  const token = useRef('');
  const running = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    alive.current = true;
    let current = true;
    async function status() {
      const result = await api?.status().catch(() => undefined);
      if (current) { setReady(Boolean(result?.ready)); setChecked(true); }
    }
    void status();
    window.addEventListener('focus',status);
    return () => {
      current = false; alive.current = false;
      window.removeEventListener('focus',status);
      if (running.current) void api?.cancel(token.current).catch(() => {});
    };
  }, [api]);
  useEffect(() => { end.current?.scrollIntoView({block:'nearest'}); }, [turns.length]);
  async function perform(label: string, work: (id:string)=>Promise<void>) {
    if (!api || running.current) return;
    running.current = true;
    const id = crypto.randomUUID();
    token.current = id;
    setBusy(label); setNotice('');
    try { await work(id); }
    catch (err) { if (alive.current) setNotice(err instanceof Error ? err.message : 'The operation could not finish.'); }
    finally { running.current = false; if (alive.current) setBusy(''); }
  }
  function connect() {
    void perform('Connecting…',async () => {
      const result = await api!.connect();
      if (!alive.current || result.cancelled) return;
      if (result.error) throw Error(result.error);
      setReady(Boolean(result.ready));
    });
  }
  function capture() {
    void perform(kind === 'image' ? 'Opening screenshot…' : 'Capturing…', async id => {
      const result = await api!.capture(id,kind);
      if (!alive.current || result.cancelled) return;
      if (result.error || !result.image) throw Error(result.error || 'The snapshot could not be opened.');
      setSnapshot(result.image); setTurns([]);
    });
  }
  function ask() {
    const text=question.trim();
    if (onVisualExplain && asksForDrawing(text)) { onVisualExplain(text); return; }
    if (!ready || !text) return;
    void perform('Qwen is answering…',async id => {
      const result=await api!.ask(id,{question:text,observation:snapshot?.observation || '',history:turns.slice(-4)});
      if (!alive.current) return;
      if (result.error || !result.answer) {
        const status = await api!.status().catch(() => null);
        if (alive.current) setReady(Boolean(status?.ready));
        throw Error(result.error || 'Qwen could not answer.');
      }
      setTurns(old=>[...old.slice(-18),{role:'user',content:text},{role:'assistant',content:result.answer!}]);
      setQuestion('');
    });
  }
  return <div className="qwen-screen">
    {onVisualExplain && <VisualTutorStatus onExplain={()=>onVisualExplain(question)}/>}
    <div className="qwen-model"><div><strong>Qwen 2.5</strong><small>{checked ? ready ? 'Your adapter · on this Mac' : 'Chat-Starter is disconnected' : 'Checking model…'}</small></div>
      <button type="button" className="opt-summary" disabled={!!busy} onClick={connect}>{ready ? 'Change folder' : 'Connect folder'}</button></div>
    <div className="qwen-log" aria-live="polite">
      {snapshot && <div className="qwen-frame"><img src={snapshot.preview} alt="Attached screenshot"/>
        <div><small>Snapshot · {snapshot.width} × {snapshot.height}</small>
          <button disabled={!!busy} onClick={()=>{setSnapshot(null);setTurns([]);setNotice('');}}>Remove</button></div>
        <details><summary>What Qwen can read</summary><pre>{snapshot.observation}</pre></details>
      </div>}
      {!snapshot && !turns.length && <p className="qwen-hint">Attach a snapshot to ask about visible text, colors or an image.</p>}
      {turns.map((turn,i)=><article className="qwen-turn" key={i}><small>{turn.role==='user'?'You':'Qwen'}</small><p>{turn.content}</p></article>)}
      <div ref={end}/>
    </div>
    {!!notice && <p role="alert" className="qwen-notice">{notice}</p>}
    <div className="qwen-tools"><select aria-label="Screenshot source" value={kind} disabled={!!busy} onChange={e=>setKind(e.target.value as ScreenKind)}>
      <option value="area">Area or window</option><option value="display">Entire main display</option><option value="image">Image file</option>
    </select><button type="button" disabled={!!busy} onClick={capture}>{kind==='image'?'Open image…':kind==='area'?'Select…':'Capture once'}</button></div>
    <form className="opt-prompt" onSubmit={e=>{e.preventDefault();ask();}}>
      <input aria-label="Ask Qwen" placeholder={snapshot?'Ask about this snapshot…':'Ask Qwen…'} value={question} onChange={e=>setQuestion(e.target.value)} maxLength={1600}/>
      <button type="submit" aria-label="Send to Qwen" disabled={(!ready && !(onVisualExplain && asksForDrawing(question))) || !question.trim() || !!busy}>↑</button>
    </form>
    {busy && <small className="qwen-status" role="status">{busy}</small>}
  </div>;
}
