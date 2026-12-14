import {useLayoutEffect,useRef} from 'react'
import type {ShortcutEditor} from './ShortcutPopover'
import type {Site} from './startSites'
export type ShortcutTarget=ShortcutEditor & {original:Site;x:number;y:number}
export default function ShortcutMenu({target,close,split,edit,remove}:{target:ShortcutTarget;close():void;split():void;edit():void;remove():void}){
  const ref=useRef<HTMLDivElement>(null),onDismiss=useRef(close)
  onDismiss.current=close
  useLayoutEffect(()=>{
    const el=ref.current!
    el.showPopover()
    const b=el.getBoundingClientRect()
    el.style.left=Math.max(6,Math.min(target.x,innerWidth-b.width-6))+'px'
    el.style.top=Math.max(6,Math.min(target.y,innerHeight-b.height-6))+'px'
    el.querySelector('button')?.focus({preventScroll:true})
    const outside=(event:PointerEvent)=>{if(!event.composedPath().includes(el))onDismiss.current()}
    document.addEventListener('pointerdown',outside,true)
    return ()=>{document.removeEventListener('pointerdown',outside,true);el.hidePopover()}
  },[target])
  return <div ref={ref} popover="manual" role="menu" aria-label={target.original.title+' actions'} className="tab-context shortcut-menu"
    onKeyDown={event=>{
      const buttons=Array.from(event.currentTarget.querySelectorAll('button')),i=buttons.indexOf(document.activeElement as HTMLButtonElement)
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();buttons[(i+buttons.length+(event.key==='ArrowDown'?1:-1))%buttons.length].focus()}
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();target.anchor?.focus({preventScroll:true})}
    }}>
    <button role="menuitem" onClick={split}>Open in Split View</button>
    <button role="menuitem" onClick={edit}>Edit Shortcut</button>
    <button role="menuitem" onClick={remove}>Remove</button>
  </div>
}
