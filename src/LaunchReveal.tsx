import {useEffect, useRef, useState, useSyncExternalStore, type CSSProperties} from 'react'
import {prepareReveal, revealDuration, type LaunchBackdrop, type LaunchReaction} from './launch'
import './launch.css'

const motionQuery = '(prefers-reduced-motion: reduce)'
function subscribeMotion(notify: () => void) {
  const media = window.matchMedia(motionQuery)
  media.addEventListener('change', notify)
  return () => media.removeEventListener('change', notify)
}
export function useReducedMotion() {
  return useSyncExternalStore(subscribeMotion, () => window.matchMedia(motionQuery).matches, () => false)
}

export default function LaunchReveal({backdrop, reaction, wallpaper, finish, preview = false}: {
  finish(): void
  backdrop: LaunchBackdrop
  reaction: LaunchReaction
  wallpaper?: string
  preview?: boolean
}) {
  const duration = revealDuration(reaction, useReducedMotion())
  const still = preview && duration === 0
  const enabled = duration > 0 || still
  const stage = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!enabled || !stage.current) { finish(); return }
    return prepareReveal(stage.current, () => setReady(true), finish)
  }, [enabled, finish])
  useEffect(() => {
    if (!ready || !still) return
    const timer = window.setTimeout(finish, 1000)
    return () => window.clearTimeout(timer)
  }, [ready, still, finish])
  if (!enabled) return null
  const style = {
    '--launch-duration': duration + 'ms',
    backgroundImage: backdrop === 'Live Wallpaper Veil' && wallpaper ? 'url(' + wallpaper + ')' : undefined,
  } as CSSProperties
  return <div ref={stage} className="launch-reveal" data-backdrop={backdrop} data-ready={ready || undefined}
    data-still={still || undefined} style={style} aria-hidden="true" onAnimationEnd={event => {
      if (event.target === event.currentTarget && event.animationName === 'launch-dismiss') finish()
    }}>
    <div className="launch-veil"/>
    <div className="launch-signature">
      <div className="launch-rings">
        <img className="launch-ring-left" src="./art/ooton-ring-left.png" width="949" height="533" alt="" draggable={false}/>
        <img className="launch-ring-right" src="./art/ooton-ring-right.png" width="949" height="533" alt="" draggable={false}/>
      </div>
      <div className="launch-impact"><img src="./art/ooton-ton.png" width="484" height="204" alt="" draggable={false}/></div>
    </div>
  </div>
}
