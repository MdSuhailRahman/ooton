import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'
import { internalRoute } from './internalRoutes'
import './dock.css'

export interface GhostTab {
  id: string
  title?: string
  url: string
  favicon?: string
  thumbnail?: string
}

export interface GhostDockProps {
  open: boolean
  mode: 'edge' | 'fan' | 'keyboard'
  velocity: number
  depth: number
  tabs: GhostTab[]
  activeId: string
  onSelect: (id: string) => void
  onCloseTab: (id: string) => void
  onNew: () => void
  onDismiss: () => void
}

type Pile = { key: string; tabs: GhostTab[]; front: GhostTab }
type Drag = { id: string; pointer: number; x: number; y: number; moved: boolean }
type Drop = { target?: string; detach?: boolean }

function Mark({ name }: { name: 'plus' | 'close' | 'layers' | 'detach' | 'compass' }) {
  const paths = {
    plus: 'M8 3.5v9M3.5 8h9',
    close: 'm4.2 4.2 7.6 7.6m0-7.6-7.6 7.6',
    layers: 'm2 6 6-3 6 3-6 3-6-3Zm0 3 6 3 6-3',
    detach: 'M6 6H3v7h7v-3M8 3h5v5m0-5L7 9',
    compass: 'M13.7 8a5.7 5.7 0 1 1-11.4 0 5.7 5.7 0 0 1 11.4 0Zm-3.6-2.1-1.2 3-3 1.2 1.2-3 3-1.2Z',
  }
  return <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true"><path d={paths[name]} stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" /></svg>
}

function tabName(tab: GhostTab) {
  if (tab.title?.trim()) return tab.title
  try { return new URL(tab.url).hostname || 'New Tab' } catch { return 'New Tab' }
}

function Favicon({ tab }: { tab: GhostTab }) {
  const [broken, setBroken] = useState('')
  if (!tab.url || tab.url === 'about:blank' || internalRoute(tab.url)) {
    return <span className="ghost-default-favicon lens-mark" aria-hidden="true" />
  }
  return tab.favicon && broken !== tab.favicon
    ? <img className="ghost-favicon" src={tab.favicon} alt="" referrerPolicy="no-referrer" onError={() => setBroken(tab.favicon!)} />
    : <span className="ghost-default-favicon"><Mark name="compass" /></span>
}

// The analytic critically damped solution settles at the same rate on 60 Hz and 120 Hz displays.
function useDockMotion(open: boolean, velocity: number) {
  const frame = useRef<HTMLDivElement>(null)
  const motion = useRef({ position: 0, speed: 0 })
  const initialVelocity = useRef(velocity)
  initialVelocity.current = velocity
  const [visible, setVisible] = useState(open)
  useLayoutEffect(() => {
    const el = frame.current
    if (!el || (!open && motion.current.position === 0)) {
      if (!open) setVisible(false)
      return
    }
    if (open) setVisible(true)
    const goal = open ? 1 : 0
    const speedInput = Math.abs(initialVelocity.current)
    const impulse = Math.min(3.2, speedInput > 20 ? speedInput / 1000 : speedInput)
    const frequency = open ? 15 + impulse * 2.2 : 21
    const start = motion.current.position - goal
    const direction = Math.sign(-start)
    const startSpeed = direction * Math.min(
      frequency * Math.abs(start),
      Math.max(0, direction * motion.current.speed, open ? impulse * 1.6 : 0),
    )
    let request = 0
    const paint = (value: number, speed: number) => {
      motion.current = { position: value, speed }
      el.style.setProperty('--ghost-progress', String(value))
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const t0 = performance.now()
    const step = (time: number) => {
      const t = (time - t0) / 1000
      const decay = Math.exp(-frequency * t)
      const offset = (start + (startSpeed + frequency * start) * t) * decay
      if (reduced || Math.abs(offset) < 0.001) {
        paint(goal, 0)
        if (!open) setVisible(false)
        return
      }
      paint(goal + offset, (startSpeed - frequency * (startSpeed + frequency * start) * t) * decay)
      request = requestAnimationFrame(step)
    }
    step(t0)
    return () => cancelAnimationFrame(request)
  }, [open])
  return { frame, visible }
}

export default function GhostDock({ open, mode, velocity, depth, tabs, activeId, onSelect, onCloseTab, onNew, onDismiss }: GhostDockProps) {
  const { frame, visible } = useDockMotion(open, velocity)
  const [memberships, setMemberships] = useState<Record<string, string>>({})
  const [expanded, setExpanded] = useState<string | null>(null)
  const [moving, setMoving] = useState<string | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)
  const [dragged, setDragged] = useState<string | null>(null)
  const drag = useRef<Drag | null>(null)
  const dropRef = useRef<Drop | null>(null)
  const ignoreClick = useRef(false)
  const oldFocus = useRef<HTMLElement | null>(null)
  const piles = useMemo(() => {
    if (!open && !visible) return []
    const grouped = new Map<string, Pile>()
    for (const tab of tabs) {
      const key = memberships[tab.id] || tab.id
      const pile = grouped.get(key) || { key, tabs: [], front: tab }
      pile.tabs.push(tab)
      if (tab.id === activeId) pile.front = tab
      grouped.set(key, pile)
    }
    return Array.from(grouped.values())
  }, [open, visible, tabs, activeId, memberships])
  const expandedPile = piles.find(p => p.key === expanded)
  const movingTab = moving && tabs.find(t => t.id === moving)

  useEffect(() => {
    if (open) {
      oldFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const current = frame.current?.querySelector<HTMLButtonElement>('[data-current] .ghost-select')
      const initial = current || frame.current?.querySelector<HTMLButtonElement>('.ghost-select')
      initial?.focus({ preventScroll: true })
      return
    }
    if (frame.current?.contains(document.activeElement) && oldFocus.current?.isConnected) oldFocus.current.focus({ preventScroll: true })
    setExpanded(null)
    setMoving(null)
    setDragged(null)
    setDrop(null)
    drag.current = null
    dropRef.current = null
  }, [open, frame])

  useEffect(() => {
    if (!open) return
    const outside = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && !frame.current?.contains(event.target)) onDismiss()
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [open, onDismiss, frame])

  function transfer(id: string, target: Pile) {
    if (target.tabs.some(t => t.id === id)) return
    setMemberships(prev => {
      const next = { ...prev }
      const key = prev[target.front.id] || 'pile-' + crypto.randomUUID()
      for (const t of target.tabs) next[t.id] = key
      next[id] = key
      return next
    })
    setMoving(null)
    setExpanded(null)
  }

  function detach(id: string) {
    setMemberships(prev => {
      const next = { ...prev }
      delete next[id]
      return next
    })
    setExpanded(null)
  }

  function remove(id: string) {
    detach(id)
    onCloseTab(id)
  }

  function select(tab: GhostTab) {
    onSelect(tab.id)
    onDismiss()
  }

  function markDrop(next: Drop | null) {
    dropRef.current = next
    setDrop(next)
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>, tab: GhostTab) {
    ignoreClick.current = false
    if (event.button !== 0 || moving || !event.isPrimary) return
    drag.current = { id: tab.id, pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>, pile: Pile) {
    const start = drag.current
    if (!start || event.pointerId !== start.pointer) return
    const dy = event.clientY - start.y
    if (!start.moved && Math.abs(dy) < 12) return
    start.moved = true
    setDragged(start.id)
    const under = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-ghost-key]')?.dataset.ghostKey
    let target = piles.find(p => p.key === under && p.key !== pile.key)
    const outward = dy * (mode === 'fan' ? 1 : -1)
    const detachTop = outward < -28 && pile.tabs.length > 1 && !target
    if (!target && outward > 34 && piles.length > 1) {
      const index = piles.findIndex(p => p.key === pile.key)
      target = piles[index + 1] || piles[index - 1]
    }
    markDrop(detachTop ? { detach: true } : target ? { target: target.key } : null)
  }

  function endDrag(cancel = false) {
    const start = drag.current
    if (!start) return
    if (start.moved) {
      ignoreClick.current = true
      if (!cancel) {
        const target = piles.find(p => p.key === dropRef.current?.target)
        if (target) transfer(start.id, target)
        else if (dropRef.current?.detach) detach(start.id)
      }
    }
    drag.current = null
    markDrop(null)
    setDragged(null)
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (moving || expanded) { setMoving(null); setExpanded(null) } else onDismiss()
      return
    }
    const card = (event.target as HTMLElement).closest<HTMLElement>('[data-ghost-key]')
    const index = piles.findIndex(p => p.key === card?.dataset.ghostKey)
    if (index < 0 || event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key.toLowerCase() === 's' && piles.length > 1) {
      event.preventDefault()
      setMoving(piles[index].front.id)
      setExpanded(null)
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      remove(piles[index].front.id)
      return
    }
    const directions: Record<string, number> = { ArrowRight: (index + 1) % piles.length, ArrowLeft: (index + piles.length - 1) % piles.length, Home: 0, End: piles.length - 1 }
    const position = directions[event.key]
    if (position === undefined) return
    event.preventDefault()
    const button = frame.current?.querySelectorAll<HTMLButtonElement>('.ghost-select')[position]
    button?.focus({ preventScroll: true })
    button?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  if (!open && !visible) return null
  const stackedWith = piles.find(p => p.key === drop?.target)
  const status = dragged
    ? (drop?.detach ? 'Release to unstack tab' : stackedWith ? 'Stack with ' + tabName(stackedWith.front) : 'Drag over another tab to stack')
    : movingTab ? 'Choose a tab to stack with' : 'Open tabs'

  return <div
    ref={frame}
    className={'ghost-stage' + (mode === 'fan' ? ' ghost-fan' : '')}
    style={{ '--ghost-depth': Math.max(0, Math.min(1, depth)) } as CSSProperties}
    role="region"
    aria-label="Open tabs"
    aria-hidden={!open}
    inert={!open}
    onKeyDown={navigate}
    onPointerLeave={event => { if (open && event.pointerType !== 'touch' && !drag.current) onDismiss() }}
  >
    <section className="ghost-panel">
      <header className="ghost-heading">
        <span aria-live="polite">{status}</span>
        {moving ? <button type="button" className="ghost-header-action" onClick={() => setMoving(null)}>Cancel</button>
          : <button type="button" className="ghost-header-action" title="New tab (⌘T)" onClick={() => { onNew(); onDismiss() }}><Mark name="plus" /> New tab</button>}
      </header>
      {expandedPile && <div className="ghost-pile-list" aria-label="Tab pile">
        {expandedPile.tabs.map(tab => <div key={tab.id} className="ghost-pile-member">
          <button onClick={() => select(tab)} aria-current={tab.id === activeId ? 'page' : undefined}><Favicon tab={tab} /><span>{tabName(tab)}</span></button>
          <button className="ghost-mini-action" title={'Unstack ' + tabName(tab)} aria-label={'Unstack ' + tabName(tab)} onClick={() => detach(tab.id)}><Mark name="detach" /></button>
          <button className="ghost-mini-action" title={'Close ' + tabName(tab)} aria-label={'Close ' + tabName(tab)} onClick={() => remove(tab.id)}><Mark name="close" /></button>
        </div>)}
      </div>}
      <div className="ghost-cards">
        {piles.map((pile, index) => {
          const tab = pile.front
          const name = tabName(tab)
          const count = pile.tabs.length
          const angled = Math.max(-2, Math.min(2, index - (piles.length - 1) / 2))
          const home = !tab.url || tab.url === 'about:blank'
          return <div className="ghost-card" key={pile.key} data-ghost-key={pile.key}
            data-current={pile.tabs.some(t => t.id === activeId) ? '' : undefined}
            data-pile={count > 1 ? '' : undefined}
            data-target={drop?.target === pile.key ? '' : undefined}
            data-dragged={dragged === tab.id ? '' : undefined}
            style={{ '--ghost-angle': angled + 'deg' } as CSSProperties}>
            <button type="button" className="ghost-select" aria-current={tab.id === activeId ? 'page' : undefined}
              aria-label={movingTab ? 'Stack with ' + name : name}
              title={name + (piles.length > 1 ? ' · Drag vertically or press S to stack' : '')}
              onContextMenu={event => {
                event.preventDefault()
                if (count > 1) setExpanded(pile.key)
                else if (piles.length > 1) setMoving(tab.id)
              }}
              onPointerDown={event => startDrag(event, tab)}
              onPointerMove={event => moveDrag(event, pile)}
              onPointerUp={() => endDrag()}
              onPointerCancel={() => endDrag(true)}
              onLostPointerCapture={() => endDrag(true)}
              onClick={() => {
                if (ignoreClick.current) { ignoreClick.current = false; return }
                if (movingTab) { transfer(movingTab.id, pile); return }
                select(tab)
              }}>
              <span className={'ghost-preview' + (home ? ' ghost-home-preview' : '')}>
                {tab.thumbnail ? <img className="ghost-snapshot" src={tab.thumbnail} alt="" draggable={false} /> : home
                  ? <span className="lens-mark" aria-hidden="true" /> : <span className="ghost-site-mark"><Favicon tab={tab} /></span>}
              </span>
              <span className="ghost-caption"><Favicon tab={tab} /><span>{name}</span></span>
            </button>
            <button type="button" className="ghost-close" aria-label={'Close ' + name} title={'Close ' + name} onClick={() => remove(tab.id)}><Mark name="close" /></button>
            {count > 1 && <button type="button" className="ghost-pile-count" aria-expanded={expanded === pile.key}
              aria-label={'Show ' + count + ' tabs in pile'} onClick={() => { setExpanded(expanded === pile.key ? null : pile.key); setMoving(null) }}>
              <Mark name="layers" />{count}
            </button>}
          </div>
        })}
      </div>
    </section>
  </div>
}
