import {useEffect,useMemo,useRef,useState} from 'react'
import {useVisits} from './browsingHistory'
import {calculate,cachedRates,currencyQuery,currentRates,paletteHits,type PaletteHit} from './palette'
import type {BrowserTab} from './session'
import type {Site} from './startSites'
import Icon,{type Glyph} from './Icons'
import ToolDialog from './ToolDialog'

const marks:Record<PaletteHit['kind'],Glyph>={Tab:'workspaces',Favorite:'star',History:'history',Page:'file',Command:'split',Pair:'split'}
type Props={tabs:BrowserTab[];favorites:Site[];actions?:PaletteHit[];choose(row:PaletteHit):void;search(query:string):void;close():void}
export function isOmniboxQuery(value:string) {
  return /^@(tabs|history|bookmarks)(?:\s|$)/i.test(value.trimStart()) || calculate(value)!==undefined || !!currencyQuery(value)
}
export default function CommandPalette(props:Props & {onSavePair(name:string):string}) {
  const [value,setValue]=useState('')
  const [naming,setNaming]=useState(false),[name,setName]=useState(''),[error,setError]=useState('')
  const input=useRef<HTMLInputElement>(null)
  useEffect(()=>{input.current?.focus()},[])
  return <ToolDialog kind="command-sheet" label="Command palette" close={props.close}>
    {naming?<form className="pair-form" onSubmit={e=>{
      e.preventDefault()
      const problem=props.onSavePair(name.trim())
      if(problem)setError(problem)
      else props.close()
    }}>
      <label htmlFor="split-pair-name">Name this split pair</label>
      <input id="split-pair-name" autoFocus maxLength={80} placeholder="Study" value={name} onChange={e=>{setName(e.target.value);setError('')}}/>
      {error&&<p role="alert">{error}</p>}
      <div><button type="button" onClick={()=>{setNaming(false);requestAnimationFrame(()=>input.current?.focus())}}>Cancel</button>
      <button type="submit" disabled={!name.trim()}>Save pair</button></div>
    </form>:<><div className="command-field"><Icon name="search" size={21}/><input ref={input} aria-label="Search commands"
      placeholder="Search tabs, favorites, or history" autoComplete="off" spellCheck={false} value={value} onChange={e=>setValue(e.target.value)}/><kbd>esc</kbd></div>
    <OmniboxResults {...props} value={value} field={input} choose={row=>{
      if(row.kind==='Command' && row.id==='save-pair'){setNaming(true);return}
      props.choose(row)
    }}/></>}
  </ToolDialog>
}
export function OmniboxResults({tabs,favorites,actions,choose,search,value,field,inline=false}:Omit<Props,'close'>&{value:string;field:React.RefObject<HTMLInputElement|null>;inline?:boolean}){
  const [active,setActive]=useState(0),[rates,setRates]=useState(cachedRates),[failed,setFailed]=useState(false)
  const list=useRef<HTMLDivElement>(null),visits=useVisits()
  const amount=calculate(value),pair=currencyQuery(value),pairKey=pair?pair.from+'-'+pair.to:''
  const result=amount!==undefined||!!pair
  const rows=useMemo(()=>result?[]:paletteHits(value,tabs,favorites,visits,actions?.filter(a=>!a.id.startsWith('remove-pair:') || /^remove/i.test(value.trim()))),[result,value,tabs,favorites,visits,actions])
  const canSearch=!result&&!!value.trim()&&!/^@/.test(value.trim());const total=rows.length+Number(canSearch)
  const selected=Math.max(0,Math.min(active,total-1))
  useEffect(()=>{setActive(0)},[value])
  useEffect(()=>{list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest'})},[selected])
  useEffect(()=>{
    if(!pairKey)return
    let current=true;setFailed(false)
    void currentRates().then(r=>{if(current)setRates(r)}).catch(()=>{if(current)setFailed(true)})
    return ()=>{current=false}
  },[pairKey])
  function pick(index:number){if(rows[index])choose(rows[index]);else if(canSearch)search(value.trim())}
  const from=pair&&rates?.values[pair.from],to=pair&&rates?.values[pair.to]
  const converted=pair&&from&&to?pair.amount*to/from:undefined
  useEffect(()=>{
    const input=field.current
    if(!input)return
    input.setAttribute('aria-controls','palette-results')
    input.setAttribute('aria-autocomplete','list')
    if(total)input.setAttribute('aria-activedescendant','palette-'+selected)
    function keys(e:KeyboardEvent){
      if(e.isComposing)return
      if(total&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
        e.preventDefault();setActive((selected+total+(e.key==='ArrowDown'?1:-1))%total)
      }
      if(e.key==='Enter'){e.preventDefault();if(total)pick(selected)}
    }
    input.addEventListener('keydown',keys)
    return ()=>{input.removeEventListener('keydown',keys);for(const key of ['aria-controls','aria-autocomplete','aria-activedescendant'])input.removeAttribute(key)}
  })
  return <div className={inline?'omnibox-inline':'omnibox-content'} onMouseDown={inline?e=>e.preventDefault():undefined}>
    {result&&<section className="command-answer" role="status">
      {amount!==undefined?<><small>Calculator</small><output>{new Intl.NumberFormat(undefined,{maximumSignificantDigits:14}).format(amount)}</output></>:pair&&<><small>Currency conversion</small>
        <output>{converted!==undefined?new Intl.NumberFormat(undefined,{style:'currency',currency:pair.to,currencyDisplay:'code',maximumFractionDigits:4}).format(converted):rates?'Rate unavailable':failed?'Rates unavailable offline':'Getting rates…'}</output>
        <span>{pair.amount.toLocaleString()} {pair.from}{rates?' · '+(rates.next<=Date.now()?'Cached rate · ':'')+new Date(rates.asOf).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'}):''}</span>
        <button type="button" className="rate-source" onClick={()=>choose({id:'rate-source',kind:'Favorite',title:'ExchangeRate-API',detail:'',url:'https://www.exchangerate-api.com/'})}>Rates by ExchangeRate-API ↗</button></>}
    </section>}
    <div className="palette-results" ref={list} role="listbox" id="palette-results" aria-label="Command results">{rows.map((r,i)=><div role="option" id={'palette-'+i} aria-selected={i===selected} key={r.kind+r.id}><button type="button" tabIndex={-1} onPointerMove={()=>setActive(i)} onClick={()=>pick(i)}><Icon name={marks[r.kind]} size={16}/><span>{r.title}<small>{r.detail}</small></span><em>{r.kind}</em></button></div>)}
      {canSearch&&<div role="option" id={'palette-'+rows.length} aria-selected={selected===rows.length}><button type="button" tabIndex={-1} onClick={()=>search(value.trim())}><Icon name="globe" size={16}/><span>Search Google for “{value.trim()}”</span></button></div>}</div>
    {!result&&!total&&<p className="palette-empty">No matches</p>}
    {!value&&<footer>@tabs <i>·</i> @history <i>·</i> @bookmarks <i>·</i> EUR to BDT</footer>}
  </div>
}
