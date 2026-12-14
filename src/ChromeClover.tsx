import {useId, useLayoutEffect, useRef} from 'react'
import {createPortal} from 'react-dom'
import Icon from './Icons'
import {type Workspace, workspaces} from './session'
import './dock-island.css'

type Props = {
  workspace: Workspace
  menuOpen: boolean
  onHome(): void
  onMenu(): void
  onClose(): void
  onWorkspace(workspace: Workspace): void
}

export default function ChromeClover({workspace, menuOpen, onHome, onMenu, onClose, onWorkspace}: Props) {
  const anchor = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const hintId = useId()
  const shell = menuOpen ? anchor.current?.closest('.browser-shell') : null

  useLayoutEffect(() => {
    const button = anchor.current, popup = menu.current
    const dock = button?.closest('.rail-island'), layer = popup?.parentElement
    if (!menuOpen || !button || !popup || !dock || !layer) return

    const positionMenu = () => {
      const edge = dock.getBoundingClientRect(), viewport = layer.getBoundingClientRect()
      const top = button.getBoundingClientRect().top - viewport.top
      popup.style.top = Math.max(8, Math.min(top, viewport.height - popup.offsetHeight - 8)) + 'px'
      popup.style.left = Math.max(8, Math.min(edge.right - viewport.left + 8, viewport.width - popup.offsetWidth - 8)) + 'px'
    }
    positionMenu()
    popup.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({preventScroll:true})
    const observer = new ResizeObserver(positionMenu)
    observer.observe(layer)
    observer.observe(dock)
    dock.addEventListener('scroll',positionMenu,true)
    return () => {
      observer.disconnect()
      dock.removeEventListener('scroll',positionMenu,true)
      button.focus({preventScroll:true})
    }
  }, [menuOpen])

  return <>
    <button ref={anchor} type="button" className="clover-anchor rail-hit" aria-label="Go to New Tab"
      aria-haspopup="menu" aria-expanded={menuOpen} aria-controls={menuOpen ? menuId : undefined}
      aria-describedby={hintId} aria-keyshortcuts="Shift+F10 ArrowDown"
      onClick={onHome} onContextMenu={e=>{e.preventDefault();onMenu()}}
      onKeyDown={e=>{
        if (e.key==='ContextMenu' || (e.shiftKey && e.key==='F10') || e.key==='ArrowDown') {
          e.preventDefault();onMenu()
        }
      }}>
      <span className="clover-anchor-mark" aria-hidden="true"/>
      <span className="rail-tip" id={hintId} role="tooltip">New Tab · Right-click or press ↓ for workspaces</span>
    </button>
    {shell && createPortal(
      <div className="chrome-pop-layer" onPointerDown={e=>{if(e.target===e.currentTarget)onClose()}}>
        <div ref={menu} id={menuId} role="menu" aria-label="Switch workspace" className="tab-context clover-workspaces"
          onKeyDown={e=>{
            if(e.key==='Escape' || e.key==='Tab'){e.preventDefault();e.stopPropagation();onClose();return}
            const buttons=Array.from(e.currentTarget.querySelectorAll('button'))
            const index=buttons.indexOf(document.activeElement as HTMLButtonElement)
            const offsets: Record<string,number> = {ArrowDown:index+1,ArrowUp:index-1,Home:0,End:buttons.length-1}
            if(e.key in offsets){e.preventDefault();buttons[(offsets[e.key]+buttons.length)%buttons.length]?.focus()}
          }}>
          {workspaces.map(ws=><button key={ws} type="button" role="menuitemradio" aria-checked={ws===workspace} tabIndex={-1}
            onClick={()=>{onWorkspace(ws);onClose()}}>
            <span>{ws}</span>{ws===workspace && <Icon name="check" size={14}/>}
          </button>)}
        </div>
      </div>, shell)}
  </>
}
