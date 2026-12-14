import {useId, type CSSProperties} from 'react'
import './clover.css'
import './start-optics.css'

// Red and green encode the horizontal and vertical surface normals of a convex lens.
// At the centre both channels are neutral, so the underlying image stays aligned.
const normals = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128">' +
  '<defs><linearGradient id="x"><stop stop-color="#000000"/><stop offset="1" stop-color="#ff0000"/></linearGradient>' +
  '<linearGradient id="y" x2="0" y2="1"><stop stop-color="#000000"/><stop offset="1" stop-color="#00ff00"/></linearGradient></defs>' +
  '<rect width="128" height="128" fill="url(#x)"/><rect width="128" height="128" fill="url(#y)" style="mix-blend-mode:screen"/></svg>'
)

export function GlassBevel({id}: {id:string}) {
  return <filter id={id} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feImage href={normals} x="0%" y="0%" width="100%" height="100%" preserveAspectRatio="none" result="normals"/>
          <feDisplacementMap in="SourceGraphic" in2="normals" scale="9" xChannelSelector="R" yChannelSelector="G"/>
        </filter>
}

export function useOpticalGlass() {
  const filterId = 'deepsearch-glass-' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
  return {filterId, style:{'--optical-edge':`url("#${filterId}")`} as CSSProperties}
}

type Props = {
  filterId: string
  onSearch(): void
  onDiscover(): void
  onTutor(): void
  onWorkspaces(): void
  drawerId: string
  discoverVisible: boolean
  typing: boolean
  busy: boolean
}

export function CloverLens({filterId,onSearch,onDiscover,onTutor,onWorkspaces,drawerId,discoverVisible,typing,busy}: Props) {
  return <div className="clover-lens lens-mark" role="group" aria-label="OOton ring shortcuts" data-typing={typing} data-busy={busy}>
    <div className="brand-loops">
      <button type="button" className="clover-zone brand-left" aria-label="Focus search" onClick={onSearch}>
        <img className="brand-glass" src="./art/ooton-ring-left.png" alt="" draggable={false}/>
        <span className="clover-hint" aria-hidden="true">Search</span>
      </button>
      <button type="button" className="clover-zone brand-right" aria-label="Launch Qwen Visual Tutor" onClick={onTutor}>
        <img className="brand-glass" src="./art/ooton-ring-right.png" alt="" draggable={false}/>
        <span className="clover-hint" aria-hidden="true">Qwen Tutor</span>
      </button>
      <span className="clover-pulse" aria-hidden="true"/>
    </div>
    <h1 className="brand-caption" aria-label="OOton">
      <button type="button" className="clover-zone brand-ton" aria-label="Toggle Discover news"
        aria-pressed={discoverVisible} aria-controls={drawerId} aria-keyshortcuts="Shift+F10"
        aria-description="Right-click or press Shift+F10 to switch workspace."
        onClick={onDiscover} onContextMenu={event=>{event.preventDefault();onWorkspaces()}}
        onKeyDown={event=>{
          if (event.key==='ContextMenu' || (event.key==='F10' && event.shiftKey)) {
            event.preventDefault()
            onWorkspaces()
          }
        }}>
        <img className="brand-glass" src="./art/ooton-ton.png" alt="" draggable={false}/>
        <span className="clover-hint" aria-hidden="true">{discoverVisible?'Hide Discover':'Show Discover'}</span>
      </button>
    </h1>
    <svg width="0" height="0" style={{position:'absolute'}} aria-hidden="true" focusable="false">
      <defs><GlassBevel id={filterId}/></defs>
    </svg>
  </div>
}
