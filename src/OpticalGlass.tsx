import {useEffect, useLayoutEffect, useRef} from 'react'

// The red and green channels encode the outward normal. Neutral gray in the
// optical core leaves the original samples in place; only the rim bends light.
const rimMap = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128">
  <defs>
    <linearGradient id="x"><stop stop-color="#000000"/><stop offset=".5" stop-color="#800000"/><stop offset="1" stop-color="#ff0000"/></linearGradient>
    <linearGradient id="y" x2="0" y2="1"><stop stop-color="#000000"/><stop offset=".5" stop-color="#008000"/><stop offset="1" stop-color="#00ff00"/></linearGradient>
    <radialGradient id="core"><stop offset=".78" stop-color="#808000"/><stop offset="1" stop-color="#808000" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="128" height="128" fill="url(#x)"/><rect width="128" height="128" fill="url(#y)" style="mix-blend-mode:screen"/>
  <rect width="128" height="128" fill="url(#core)"/>
</svg>`)

const surfaces = '.chrome-island,.start-search,.start-tile,.forecast-pill,.favorite-control,.news-toggle,.chrome-pop,.work-dialog,.shortcut-popover,.inline-logins,.login-offer,.suggestion-list,.forecast-panel,.discover-slot,.tab-context,.weather-pop,.saved-favorites,.story-menu,.browser-panel,.ghost-panel,.omnibox-inline,.np-peek'
const lightingProperties = ['--glass-x', '--glass-y', '--glass-dx']

function pointerLighting(shell: HTMLElement) {
  const allowed = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (forced-colors: none)')
  let surface: HTMLElement | null = null, next: HTMLElement | null = null
  let x = 0, y = 0, frame = 0
  function clear() {
    if (surface) {
      delete surface.dataset.glassLit
      for (const key of lightingProperties) surface.style.removeProperty(key)
    }
    surface = null
  }
  function paint() {
    frame = 0
    if (next !== surface) clear()
    if (!next?.isConnected) return
    const bounds = next.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    const fraction = (value: number) => Math.max(0, Math.min(1, value))
    const horizontal = fraction((x - bounds.left) / bounds.width)
    surface = next
    surface.dataset.glassLit = ''
    surface.style.setProperty('--glass-x', (100 * horizontal).toFixed(1) + '%')
    surface.style.setProperty('--glass-y', (100 * fraction((y - bounds.top) / bounds.height)).toFixed(1) + '%')
    surface.style.setProperty('--glass-dx', ((horizontal - .5) * 4).toFixed(2) + 'px')
  }
  function move(event: PointerEvent) {
    if (event.pointerType !== 'mouse' || !(event.target instanceof Element)) return
    const hit = event.target.closest<HTMLElement>(surfaces)
    next = hit?.matches('.start-tile') ? hit.querySelector('.start-icon-pill') : hit
    if (!next && !surface && !frame) return
    x = event.clientX
    y = event.clientY
    if (!frame) frame = requestAnimationFrame(paint)
  }
  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
    next = null
    clear()
  }
  function configure() {
    stop()
    shell.removeEventListener('pointermove', move)
    if (allowed.matches) shell.addEventListener('pointermove', move, {passive:true})
  }
  configure()
  allowed.addEventListener('change', configure)
  shell.addEventListener('pointerleave', stop)
  window.addEventListener('blur', stop)
  return () => {
    stop()
    shell.removeEventListener('pointermove', move)
    shell.removeEventListener('pointerleave', stop)
    window.removeEventListener('blur', stop)
    allowed.removeEventListener('change', configure)
  }
}

// The guest sends its existing canvas / computed-style tint as #rrggbb or rgb().
export function pageGlassTone(color?: string) {
  const hex = color?.match(/^#([0-9a-f]{6})$/i)?.[1]
  const rgb = hex ? [0,2,4].map(i=>parseInt(hex.slice(i,i+2),16))
    : color?.match(/^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/i)?.slice(1,4).map(Number)
  if (!rgb) return undefined
  return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2] > 157 ? 'bright' : 'dark'
}

export default function OpticalGlass({pageTint}: {pageTint?: string}) {
  const definitions = useRef<SVGSVGElement>(null)
  useLayoutEffect(()=>{
    const shell = definitions.current!.parentElement!
    // The inline declaration resolves the fragment against the document even
    // when its stylesheet and the file:// application have different paths.
    shell.style.setProperty('--glass-rim-map','url("#ooton-optical-perimeter")')
    return ()=>{shell.style.removeProperty('--glass-rim-map')}
  },[])
  useEffect(()=>pointerLighting(definitions.current!.parentElement!),[])
  return <svg ref={definitions} className="glass-optics" data-page-tone={pageGlassTone(pageTint)}
    width="0" height="0" aria-hidden="true" focusable="false" style={{position:'absolute',pointerEvents:'none'}}>
    <defs><filter id="ooton-optical-perimeter" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
      <feImage href={rimMap} x="0%" y="0%" width="100%" height="100%" preserveAspectRatio="none" result="perimeter"/>
      <feDisplacementMap in="SourceGraphic" in2="perimeter" scale="9" xChannelSelector="R" yChannelSelector="G"/>
    </filter></defs>
  </svg>
}
