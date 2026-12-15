import {useEffect, useLayoutEffect, useRef, type ReactNode} from 'react'
import './phone-discover.css'

type Props = {
  id:string
  open:boolean
  children:ReactNode
  dismiss():void
  afterClose():void
}

// A modal dialog escapes the scrolling New Tab pane (including either half of
// Split View). The dock stays in place, inert, until the sheet has slid away.
export default function PhoneDiscover({id, open, children, dismiss, afterClose}:Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const feed = useRef<HTMLDivElement>(null)
  const start = useRef<{x:number;y:number;pointer?:number} | null>(null)

  useLayoutEffect(() => {
    const sheet = dialog.current!
    start.current = null
    sheet.removeAttribute('data-dragging')
    sheet.style.removeProperty('--pull')
    if (open) {
      if (!sheet.open) sheet.showModal()
      feed.current!.scrollTop = 0
      // Resolve the closed transform before starting the opening transition.
      sheet.getBoundingClientRect()
      sheet.setAttribute('data-raised','')
    } else if (sheet.open) {
      sheet.removeAttribute('data-raised')
      const finish = () => {
        if (!sheet.hasAttribute('data-raised')) sheet.close()
      }
      const slide = sheet.getAnimations().find(a => 'transitionProperty' in a && a.transitionProperty === 'transform')
      if (slide) void slide.finished.then(finish,finish)
      else finish() // Reduced motion, or dismissed before the first paint.
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const back = (event:Event) => {
      const sheet = dialog.current
      if (!sheet?.open) return
      event.stopImmediatePropagation()
      const menu = sheet.querySelector<HTMLElement>(':popover-open')
      if (menu) menu.hidePopover()
      else dismiss()
    }
    window.addEventListener('ooton-back',back,true)
    return () => window.removeEventListener('ooton-back',back,true)
  }, [open,dismiss])

  function drag(x:number,y:number,release=false) {
    const from = start.current
    if (!from) return
    const sheet = dialog.current!
    const dy = y-from.y, dx = Math.abs(x-from.x)
    if (from.pointer === undefined && (feed.current!.scrollTop>0 || dy < -6 || (dx>8 && dx>dy))) {
      reset()
      return
    }
    if (release) {
      reset()
      if (dy >= Math.min(76,sheet.clientHeight*.18) && dy>dx) dismiss()
    } else if (dy>4 || sheet.hasAttribute('data-dragging')) {
      sheet.setAttribute('data-dragging','')
      sheet.style.setProperty('--pull',Math.max(0,dy)+'px')
    }
  }
  function reset() {
    start.current = null
    dialog.current!.removeAttribute('data-dragging')
    dialog.current!.style.removeProperty('--pull')
  }

  return <dialog ref={dialog} id={id} aria-label="Discover" className="discover-sheet"
    onCancel={event=>{event.preventDefault();dismiss()}} onClose={afterClose}
    onKeyDown={event=>{
      if (event.key !== 'Escape') return
      event.stopPropagation()
      if (!event.currentTarget.querySelector(':popover-open')) {
        event.preventDefault()
        dismiss()
      }
    }}
    onClick={event=>{
      if (event.target===event.currentTarget && event.clientY<event.currentTarget.getBoundingClientRect().top) dismiss()
    }}>
    <div className="discover-grip" aria-hidden="true"
      onPointerDown={e=>{
        if (e.button!==0 || !e.isPrimary) return
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current={x:e.clientX,y:e.clientY,pointer:e.pointerId}
      }}
      onPointerMove={e=>{if(start.current?.pointer===e.pointerId) drag(e.clientX,e.clientY)}}
      onPointerUp={e=>{if(start.current?.pointer===e.pointerId) drag(e.clientX,e.clientY,true)}}
      onLostPointerCapture={reset} onPointerCancel={reset}/>
    <div ref={feed} className="discover-scroll" tabIndex={-1}
      onTouchStart={e=>{
        // A swipe that begins partway through the feed only scrolls the stories.
        if(e.touches.length!==1 || e.currentTarget.scrollTop>0 ||
          (e.target as Element).closest('.topic-strip,.story-menu')) {reset();return}
        start.current={x:e.touches[0].clientX,y:e.touches[0].clientY}
      }}
      onTouchMove={e=>{if(e.touches.length===1) drag(e.touches[0].clientX,e.touches[0].clientY)}}
      onTouchEnd={e=>{const t=e.changedTouches[0];if(t)drag(t.clientX,t.clientY,true)}}
      onTouchCancel={reset}>
      {children}
    </div>
  </dialog>
}
