import {privacyOptions} from './privacyOptions';
import { QwenScreen } from './QwenScreen';
import { VisualTutorStatus, asksForDrawing } from './VisualTutorStatus';
import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, RefObject } from 'react';
import { wallpaperThemes, type WallpaperTheme } from './wallpapers';
import {WallpaperSettings} from './PersonalWallpapers';
import { cutNews, resetNewsCuts, sourceName, useNewsChoices } from './newsPreferences';
import {launchBackdrops, launchReactions, type LaunchBackdrop, type LaunchReaction} from './launch';
import {useReducedMotion} from './LaunchReveal';
import './overlays.css';

export interface Prefs {
  theme: 'system' | 'daylight' | 'obsidian';
  glassMaterial: 'clear' | 'system';
  launchBackdrop: LaunchBackdrop;
  launchReaction: LaunchReaction;
  blur: number;
  opacity: number;
  gesture: 'edge' | 'fan' | 'keyboard';
  depth: number;
  fingerprint:boolean;
  privateNetwork:boolean;
  rejectCookies:boolean;
  shield: boolean;
  doNotTrack: boolean;
  eco: boolean;
  wallpaperTheme: WallpaperTheme;
  showStartAds: boolean;
  showNews: boolean;
  googleSuggestions:boolean;
  showForecast:boolean;
  phoneDoodles:boolean;
  temperatureUnit:'C'|'F';
}
export const DEFAULT_PREFS: Prefs = {
  launchBackdrop: 'Live Wallpaper Veil', launchReaction: 'Crisp',
  theme: 'system', glassMaterial:'clear', blur: 32, opacity: 0.76, gesture: 'edge', depth: 0.62,
  fingerprint:true, privateNetwork:true, rejectCookies:true, shield: true, doNotTrack: true, eco: true, wallpaperTheme: 'Curated', showStartAds: true, showNews: true, googleSuggestions:false, showForecast:true, phoneDoodles:true, temperatureUnit:'C',
};

type Glyph = 'glass' | 'dock' | 'shield' | 'leaf' | 'close' | 'arrow' | 'note' | 'page' | 'check';
function Mark({ type, size = 18 }: { type: Glyph; size?: number }) {
  const paths: Record<Glyph, ReactNode> = {
    glass: <><rect x="3.3" y="5.5" width="12" height="13.2" rx="3.2"/><path d="M8.3 5.4V4.1c0-1.1.9-2 2-2h8.2c1.2 0 2.2 1 2.2 2.2v10.5c0 1.1-.9 2.1-2.1 2.1h-3"/></>,
    dock: <><rect x="2.8" y="4.5" width="18.4" height="15" rx="3.5"/><path d="M3.4 13.1h17.2M8 16.3h8"/></>,
    shield: <><path d="m12 2.7 8 3v5.5c0 4.5-3.4 7.6-8 10-4.6-2.4-8-5.5-8-10V5.7z"/><path d="m8.7 11.6 2.2 2.2 4.7-4.7"/></>,
    leaf: <><path d="M5.1 16.7C.1 6.9 10.3 4 20.7 3.3c-.3 10.9-4.2 17.6-13.6 14.9"/><path d="M3.1 21 15.9 8.3"/></>,
    close: <path d="m7 7 10 10M17 7 7 17"/>,
    arrow: <path d="M12 19V5m-5.2 5.3L12 5l5.2 5.3"/>,
    note: <><path d="M15.5 3.4H6.2c-1.4 0-2.3.9-2.3 2.4v12.4c0 1.5.9 2.4 2.3 2.4h11.5c1.4 0 2.4-.9 2.4-2.4V8z"/><path d="M15.5 3.5V8H20M8 12h8m-8 4h5"/></>,
    page: <><rect x="3" y="4" width="18" height="16" rx="3.5"/><path d="M3.3 8.6h17.4M7 12.4h7.2m-7.2 3.7h4.7"/></>,
    check: <path d="m5.1 12.3 4.2 4.1 9.6-9.7"/>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">{paths[type]}</svg>;
}

export function useDialog(onClose: () => void): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close.current();
      }
      if (event.key !== 'Tab') return;
      const controls = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea, [tabindex="0"]') ?? [])
        .filter(el => el.offsetParent !== null);
      const first = controls[0], last = controls[controls.length - 1];
      if (!first) return;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === ref.current)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (active === last || !ref.current?.contains(active))) {
        event.preventDefault(); first.focus();
      }
    }
    document.addEventListener('keydown', handleKey, true);
    return () => {
      document.removeEventListener('keydown', handleKey, true);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return ref;
}

function CloseButton({ onClose, label }: { onClose: () => void; label: string }) {
  return <button className="opt-close" type="button" aria-label={label} onClick={onClose}><Mark type="close" size={15}/></button>;
}

function Range({ label, value, min, max, step, display, onChange }: {
  label: string; value: number; min: number; max: number; step: number; display: string; onChange: (value: number) => void;
}) {
  return <label className="opt-slider">
    <span className="opt-range-label">{label}<output>{display}</output></span>
    <input type="range" min={min} max={max} step={step} value={value} aria-valuetext={display}
      style={{ '--range-fill': ((value-min)/(max-min)*100) + '%' } as CSSProperties}
      onChange={e => onChange(Number(e.target.value))}/>
  </label>;
}

function Switch({ label, detail, checked, onChange }: { label: string; detail: string; checked: boolean; onChange: () => void }) {
  return <div className="opt-switch-row">
    <div><div className="opt-row-title">{label}</div><p>{detail}</p></div>
    <button className="opt-switch" type="button" role="switch" aria-label={label} aria-checked={checked} onClick={onChange}><i/></button>
  </div>;
}

export const settingsGroups = ['Appearance', 'Tabs & Split View', 'New Tab & Discover', 'Privacy & Biometrics', 'Performance', 'Privacy & AI'] as const
export function Settings({prefs, onChange, group, query, onPasswords, onReplayLaunch}: {
  prefs: Prefs; onChange(value: Prefs):void; group:string; query:string; onPasswords():void; onReplayLaunch():void
}) {
  const choices=useNewsChoices()
  const reducedMotion = useReducedMotion()
  const update = <K extends keyof Prefs,>(key: K, value: Prefs[K]) => onChange({...prefs, [key]:value})
  const rows: {group: typeof settingsGroups[number]; terms:string; control:ReactNode}[] = [
    ...(window.nativeBrowser?.screenQwen?.visualStatus ? [{group:'Privacy & AI' as const,terms:'Qwen visual tutor model status local adapter Ollama offline page analysis',control:<VisualTutorStatus/>}] : []),
    {group:'Appearance', terms:'Theme appearance system automatic macOS daylight obsidian dark light', control:
      <div className="pref-pair"><span>Appearance</span><div className="ip-segments" aria-label="Appearance">{(['system','daylight','obsidian'] as const).map(theme=><button key={theme} aria-pressed={prefs.theme===theme} onClick={()=>update('theme',theme)}>{theme==='system'?'System':theme==='daylight'?'Light':'Dark'}</button>)}</div></div>},
    {group:'Appearance', terms:'Launch Backdrop Live Wallpaper Veil Obsidian Studio Adaptive Glass', control:
      <div className="pref-pair"><span>Launch Backdrop</span><div className="ip-segments launch-segments" role="group" aria-label="Launch Backdrop">
        {launchBackdrops.map(value => <button key={value} aria-pressed={prefs.launchBackdrop === value} onClick={() => update('launchBackdrop',value)}>{value}</button>)}
      </div></div>},
    {group:'Appearance', terms:'Launch Reaction Crisp Dynamic Minimal Reduce Motion', control:
      <div className="pref-pair"><span>Launch Reaction</span><div className="ip-segments launch-segments" role="group" aria-label="Launch Reaction">
        {launchReactions.map(value => <button key={value} aria-pressed={(reducedMotion ? 'Minimal' : prefs.launchReaction) === value}
          disabled={reducedMotion} title={reducedMotion ? 'Reduce Motion selects Minimal' : undefined} onClick={() => update('launchReaction',value)}>{value}</button>)}
      </div></div>},
    {group:'Appearance', terms:'Opening animation replay preview startup launch logo backdrop reaction motion', control:
      <div className="pref-pair"><div><strong>Opening animation</strong><small>{reducedMotion ? 'Reduce Motion is on. The preview shows a still logo.' : prefs.launchReaction==='Minimal' ? 'Minimal shows a still logo in the preview.' : 'Plays when you open a returning profile.'}</small></div>
        <button type="button" className="ip-button" onClick={onReplayLaunch}>Replay opening animation</button></div>},
    {group:'Appearance', terms:'Liquid Glass material macOS transparency', control:
      <div className="pref-pair"><span>Glass material</span><div className="ip-segments" role="group" aria-label="Glass material">
        {(['clear','system'] as const).map(mode=><button key={mode} aria-pressed={prefs.glassMaterial===mode}
          onClick={()=>update('glassMaterial',mode)}>{mode==='clear'?'Liquid Glass':'Follow macOS'}</button>)}
      </div></div>},
    {group:'Appearance', terms:'Glass blur', control:<Range label="Glass blur" min={0} max={80} step={1} value={prefs.blur} display={prefs.blur+' px'} onChange={v=>update('blur',v)}/>},
    {group:'Appearance', terms:'Glass opacity transparency', control:<Range label="Glass opacity" min={0.15} max={1} step={0.01} value={prefs.opacity} display={Math.round(prefs.opacity*100)+'%'} onChange={v=>update('opacity',v)}/>},
    {group:'New Tab & Discover', terms:'Wallpaper theme photography background my photos custom add image upload '+wallpaperThemes.join(' '), control:
      <WallpaperSettings theme={prefs.wallpaperTheme} onTheme={theme=>update('wallpaperTheme',theme)}
        doodles={prefs.phoneDoodles} onDoodles={enabled=>update('phoneDoodles',enabled)}/>},
    {group:'New Tab & Discover', terms:'Show time weather five day forecast widget city clock', control:
      <Switch label="Show time and weather" detail="Show the local clock and five-day forecast on New Tab. Automatic location uses your approximate city from GeoJS." checked={prefs.showForecast} onChange={()=>update('showForecast',!prefs.showForecast)}/>},
    {group:'New Tab & Discover', terms:'Weather temperature units Celsius Fahrenheit', control:
      <div className="pref-pair"><span>Temperature unit</span><div className="ip-segments" role="group" aria-label="Temperature unit">{(['C','F'] as const).map(unit=><button key={unit} aria-pressed={prefs.temperatureUnit===unit} aria-label={unit==='C'?'Celsius':'Fahrenheit'} onClick={()=>update('temperatureUnit',unit)}>°{unit}</button>)}</div></div>},
    {group:'New Tab & Discover', terms:'Google autocomplete search suggestions online', control:
      <Switch label="Google search suggestions" detail="Also send New Tab search text to Google for autocomplete. Saved sites and history are suggested locally." checked={prefs.googleSuggestions} onChange={()=>update('googleSuggestions',!prefs.googleSuggestions)}/>},
    {group:'New Tab & Discover', terms:'Discover show news personalized headlines stories feed', control:
      <Switch label="Show news" detail="Show Discover below Speed Dial. Recommendations use your activity on this Mac." checked={prefs.showNews} onChange={()=>update('showNews',!prefs.showNews)}/>},
    ...(choices.muted.length || choices.excluded.length || choices.hidden.length ? [{group:'New Tab & Discover' as const,terms:'News preferences restore cut out topics muted sources hidden stories',control:
      <div className="news-restore"><h3>News preferences</h3>{choices.muted.map(s=><button key={s} className="panel-action" onClick={()=>cutNews({kind:'muted',value:s},true)}>Unmute {sourceName(s)}</button>)}
      {choices.excluded.map(t=><button key={t} className="panel-action" onClick={()=>cutNews({kind:'excluded',value:t},true)}>Restore {t}</button>)}
      <button className="panel-action" onClick={resetNewsCuts}>Restore all hidden stories, sources and topics</button></div>}] : []),
    {group:'New Tab & Discover', terms:'Show advertisements ads sponsored speed dial', control:
      <Switch label="Show advertisements" detail="Include sponsored shortcuts in Speed Dial." checked={prefs.showStartAds} onChange={()=>update('showStartAds',!prefs.showStartAds)}/>},
    {group:'Tabs & Split View', terms:'Ghost Dock keyboard only bottom edge gestures URL pill fan', control:
      <div className="opt-option-list">{([
        ['edge','Bottom-edge Ghost Dock','Move to the bottom edge or swipe up from it.'],
        ['fan','URL Pill Fan','Rest the pointer on the address pill to reveal tabs.'],
        ['keyboard','Keyboard only','Press ⌘ E to show your tabs.'],
      ] as const).map(([mode,title,detail])=><button className="opt-radio-row" key={mode} aria-pressed={prefs.gesture===mode} onClick={()=>update('gesture',mode)}>
        <span><strong>{title}</strong><small>{detail}</small></span><span className="opt-radio">{prefs.gesture===mode&&<Mark type="check" size={10}/>}</span></button>)}</div>},
    {group:'Tabs & Split View', terms:'3D tab depth', control:<Range label="3D tab depth" min={0} max={1} step={0.01} value={prefs.depth} display={Math.round(prefs.depth*100)+'%'} onChange={v=>update('depth',v)}/>},
    ...privacyOptions.map(({key,label,detail})=>({group:'Privacy & Biometrics' as const,terms:label+' '+detail,control:<Switch label={label} detail={detail} checked={prefs[key]} onChange={()=>update(key,!prefs[key])}/> })),
    {group:'Privacy & Biometrics', terms:'Ad-Shield advertising tracking protection', control:<Switch label="Ad-Shield" detail="Block requests to known advertising and tracking domains." checked={prefs.shield} onChange={()=>update('shield',!prefs.shield)}/>},
    {group:'Privacy & Biometrics', terms:'Do Not Track DNT websites', control:<Switch label="Do Not Track" detail="Ask websites to avoid tracking your browsing." checked={prefs.doNotTrack} onChange={()=>update('doNotTrack',!prefs.doNotTrack)}/>},
    {group:'Privacy & Biometrics',terms:'Passwords passkeys biometric Touch ID Face ID unlock vault',control:<div className="pref-pair"><div><strong>Verify identity for Passwords</strong><small>Required to unlock, reveal, copy, or autofill.</small></div><button className="ip-button" onClick={onPasswords}>Open Passwords</button></div>},
    {group:'Tabs & Split View',terms:'Split view divider panes equal halves reset',control:<div className="pref-pair"><div><strong>Split View</strong><small>Drag to resize. Double-click the divider to restore equal panes.</small></div><span>50:50 default</span></div>},
    {group:'Performance', terms:'Eco Memory Saver sleeping background tabs', control:<Switch label="Eco Memory Saver" detail="Load restored tabs when you first select them. Open tabs keep their place." checked={prefs.eco} onChange={()=>update('eco',!prefs.eco)}/>},
  ]
  const words=query.toLowerCase().match(/\S+/g)
  const matches=rows.filter(row=>{
    if(!words)return row.group===group
    const terms=(row.group+' '+row.terms).toLowerCase()
    return words.every(word=>terms.includes(word))
  })
  return <>{settingsGroups.map(name=>{
    const visible=matches.filter(row=>row.group===name)
    return visible.length>0 && <section className="ds-group" key={name}>{words && <h2 className="ip-day">{name}</h2>}
      <div className="ds-settings-card">{visible.map(row=><div key={row.terms} className="ds-setting">{row.control}</div>)}</div></section>
  })}{!matches.length && <p className="panel-empty">No matching settings.</p>}</>
}

// Extractive reading mode works locally when the system language model is unavailable.
const COMMON_WORDS = new Set('a an and are as at be but by can do does for from had has have he her his how i in into is it its may of on or our she that the their them there these they this to was we were what when where which who why will with would you your'.split(' '));
function tokens(sentence: string) {
  return (sentence.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(w => w.length > 1 && !COMMON_WORDS.has(w));
}
function findPassages(text: string, question: string): string[] {
  const sentences = text.slice(0, 70_000).replace(/\r/g, '').split(/(?<=[.!?。！？])(?:\s+|(?=[^\x00-\x7F]))|\n+/)
    .map(s => s.trim()).filter(s => s.length >= 28).slice(0, 420);
  const corpus = [...new Set(sentences)];
  if (!corpus.length) return question ? [] : [text.trim().slice(0, 500)].filter(Boolean);
  const words = corpus.map(s => new Set(tokens(s)));
  const counts = new Map<string, number>();
  for (const set of words) for (const word of set) counts.set(word, (counts.get(word) ?? 0) + 1);
  const query = new Set(tokens(question));
  return corpus.map((sentence, i) => {
    let score = 0;
    for (const w of words[i]) {
      const n = counts.get(w) ?? 1;
      score += query.size ? (query.has(w) ? Math.log(1 + corpus.length / n) : 0) : Math.log(n + 1);
    }
    score /= Math.sqrt(Math.max(1, words[i].size));
    return { sentence, i, score };
  }).filter(s => !question || (query.size > 0 && s.score > 0))
    .sort((a, b) => b.score - a.score || a.i - b.i).slice(0, question ? 2 : 3)
    .sort((a, b) => a.i - b.i).map(s => s.sentence.length > 580 ? s.sentence.slice(0, 577) + '…' : s.sentence);
}

interface Reading { label: string; passages: string[]; source: string }

function noteKey(url: string) {
  let page = url || 'start';
  try { const u = new URL(page); u.hash = ''; page = u.href; } catch { /* local start page */ }
  return 'untitled:quick-note:' + page;
}

export function Drawer({ onClose, pageTitle, pageUrl, readText, onVisualExplain, onQwenActivity }: {
  onQwenActivity?(active:boolean):void; onClose: () => void; pageTitle: string; pageUrl: string; readText: () => Promise<string>; onVisualExplain?:(question:string)=>void;
}) {
  const [tool, setTool] = useState<'assistant'|'qwen'|'notes'>('assistant');
  const [question, setQuestion] = useState('');
  const [reading, setReading] = useState<Reading | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [note, setNote] = useState('');
  const [noteState, setNoteState] = useState('');
  const dialog = useDialog(onClose);
  const job = useRef(0);
  const titleId = useId();
  const key = noteKey(pageUrl);
  useEffect(() => {
    setReading(null); setNotice(''); setBusy(false); setQuestion(''); setNoteState('');
    try { setNote(localStorage.getItem(key) ?? ''); }
    catch { setNote(''); setNoteState('Storage unavailable'); }
    return () => { job.current++; };
  }, [key]);
  function saveNote(value: string) {
    setNote(value);
    try {
      if (value.length) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
      setNoteState(value.length ? 'Saved on this Mac' : '');
    } catch { setNoteState('Could not save on this Mac'); }
  }
  async function ask(input = '') {
    if (onVisualExplain && asksForDrawing(input)) { onVisualExplain(input); return; }
    const id = ++job.current;
    setNotice(''); setBusy(true); setReading(null);
    try {
      const text = (await readText()).trim();
      if (id !== job.current) return;
      if (!text) {
        setNotice('Open a webpage with readable text to use the page assistant.');
        return;
      }
      const host = window.nativeBrowser;
      const response = await host?.askPage?.({
        title: pageTitle, text: text.slice(0, 24000),
        question: input || 'Summarize the main points of this page in three short sentences.',
      }).catch(() => null);
      if (id !== job.current) return;
      const answer = response?.answer.trim();
      if (answer) setReading({ label: input || 'Summary', passages: [answer], source: response?.model || 'On-device model' });
      else {
        const passages = findPassages(text, input);
        if (!passages.length) setNotice('No matching passage found. Try a name or phrase from the page.');
        else setReading({ label: input || 'Key passages', passages, source: 'Local text extracts' });
      }
    } catch {
      if (id === job.current) setNotice('Page text is unavailable. Try again after the page finishes loading.');
    } finally { if (id === job.current) setBusy(false); }
  }
  let hostLabel = '';
  try { hostLabel = new URL(pageUrl).hostname.replace(/^www\./, ''); } catch { /* local start page */ }
  return <div className="opt-scrim opt-drawer-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className="opt-panel opt-drawer">
      <header className="opt-head"><h1 id={titleId}>{tool === 'assistant' ? 'Page Assistant' : tool === 'qwen' ? 'Screen Assistant' : 'Quick Notes'}</h1><CloseButton onClose={onClose} label="Close page tools"/></header>
      <div className="opt-segments" role="group" aria-label="Page tools">
        <button aria-pressed={tool === 'assistant'} onClick={() => setTool('assistant')}><Mark type="page" size={15}/>Assistant</button>
        {window.nativeBrowser?.screenQwen && <button aria-pressed={tool === 'qwen'} onClick={() => setTool('qwen')}><Mark type="dock" size={15}/>Qwen</button>}
        <button aria-pressed={tool === 'notes'} onClick={() => setTool('notes')}><Mark type="note" size={15}/>Quick Notes</button>
      </div>
      {tool !== 'qwen' && <div className="opt-context"><span className="opt-context-icon"><Mark type="page" size={18}/></span>
        <div><strong>{pageTitle || hostLabel || 'New Tab'}</strong><small>{hostLabel || 'Start page'}</small></div>
      </div>}
      {tool === 'assistant' && onVisualExplain && <VisualTutorStatus onExplain={()=>onVisualExplain(question)}/>}
      {tool === 'qwen' ? <QwenScreen onVisualExplain={onVisualExplain} onActivity={onQwenActivity}/> : tool === 'assistant' ? <>
        <div className="opt-reading-area" aria-live="polite" aria-busy={busy}>
          {busy ? <p className="opt-feedback">Reading this page…</p> : notice ? <p className="opt-feedback">{notice}</p> : reading ? <article className="opt-reading"><h2>{reading.label}</h2>{reading.passages.map((s, i) => <p key={i}>{s}</p>)}<small>{reading.source}</small></article>
            : <p className="opt-feedback">Summarize the page or ask a question about its text.</p>}
        </div>
        <button className="opt-summary" disabled={busy} onClick={() => { void ask(); }}><Mark type="page" size={15}/>Summarize page</button>
        <form className="opt-prompt" onSubmit={e => { e.preventDefault(); const q = question.trim(); if (q && !busy) { void ask(q); setQuestion(''); } }}>
          <input aria-label="Question about this page" placeholder="Ask about this page…" value={question} onChange={e => setQuestion(e.target.value)} maxLength={1200}/>
          <button type="submit" disabled={!question.trim() || busy} aria-label="Ask question"><Mark type="arrow" size={15}/></button>
        </form>
      </> : <>
        <textarea className="opt-notepad" aria-label="Notes for this page" placeholder="Write a note for this page…" value={note} onChange={e => saveNote(e.target.value)} spellCheck/>
        <small className="opt-note-status" role="status">{noteState || (note ? 'Saved on this Mac' : 'Notes are saved on this Mac')}</small>
      </>}
    </div>
  </div>;
}
