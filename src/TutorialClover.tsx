import {useEffect, useRef, useState, type PointerEvent, type ReactNode} from 'react'

const shortcuts = [
  ['Search', 'Focus the New Tab search field.'],
  ['Qwen', 'Launch Qwen Visual Tutor (⌘ ⇧ E).'],
  ['Discover', 'Show or hide Discover. Right-click ton to switch workspace.'],
] as const

export default function TutorialClover({children}: {children:ReactNode}) {
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{id:number; x:number; y:number; dx:number; dy:number} | null>(null)
  const moved = useRef(false)
  const [offset, setOffset] = useState({x:0,y:0})
  const [hint, setHint] = useState('Drag the OO rings or tap a shortcut.')
  useEffect(() => {
    const studio = frame.current?.parentElement
    if (!studio) return
    const observer = new ResizeObserver(() => setOffset({x:0,y:0}))
    observer.observe(studio)
    return () => observer.disconnect()
  }, [])
  function move(x:number,y:number) {
    const node = frame.current
    if (!node || !node.parentElement) return
    const studio = node.parentElement.getBoundingClientRect()
    const rect = node.getBoundingClientRect()
    const left = rect.left-offset.x, top = rect.top-offset.y
    setOffset({x:Math.max(studio.left-left,Math.min(x,studio.right-left-rect.width)),
      y:Math.max(studio.top-top,Math.min(y,studio.bottom-top-rect.height))})
  }
  function onMove(event:PointerEvent) {
    const start = drag.current
    if (!start || event.pointerId !== start.id) return
    const dx=event.clientX-start.x, dy=event.clientY-start.y
    if (!moved.current && Math.hypot(dx,dy)<5) return
    moved.current=true
    move(start.dx+dx,start.dy+dy)
  }
  return <><div ref={frame} className="welcome-stage tutorial-clover" role="group" aria-label="Draggable OO ring shortcuts" tabIndex={0}
    style={{transform:'translate('+offset.x+'px,'+offset.y+'px)'}}
    onPointerDown={event=>{
      if (!event.isPrimary || event.button!==0) return
      moved.current=false
      drag.current={id:event.pointerId,x:event.clientX,y:event.clientY,dx:offset.x,dy:offset.y}
      ;(event.target as Element).setPointerCapture(event.pointerId)
    }} onPointerMove={onMove} onLostPointerCapture={()=>{drag.current=null}}
    onClickCapture={event=>{if(event.detail && moved.current){event.stopPropagation();moved.current=false}}}
    onKeyDown={event=>{
      if(event.key==='Home'){event.preventDefault();setOffset({x:0,y:0});return}
      const delta:Record<string,number[]>={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]}
      if(delta[event.key]){event.preventDefault();move(offset.x+delta[event.key][0],offset.y+delta[event.key][1])}
    }}>
    <div className="tutorial-render" aria-hidden="true">{children}</div>
    <div className="tutorial-rings">{shortcuts.map(([name,description])=><button key={name} onClick={()=>setHint(description)} title={description}>{name}</button>)}</div>
  </div><span className="tutorial-hint" aria-live="polite">{hint}</span></>
}
