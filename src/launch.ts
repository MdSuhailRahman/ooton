export const launchBackdrops = ['Live Wallpaper Veil', 'Obsidian Studio', 'Adaptive Glass'] as const
export const launchReactions = ['Crisp', 'Dynamic', 'Minimal'] as const
export type LaunchBackdrop = typeof launchBackdrops[number]
export type LaunchReaction = typeof launchReactions[number]

export function shouldReveal(profile?: Pick<OotonProfile, 'hasCompletedOnboarding' | 'guest'>) {
  return profile?.hasCompletedOnboarding === true && !profile.guest
}

export function revealDuration(reaction: LaunchReaction, reducedMotion: boolean) {
  if (reducedMotion || reaction === 'Minimal') return 0
  return reaction === 'Dynamic' ? 440 : 360
}

// The shell paints before Electron shows the window. Start on a visible frame
// after the native show event and the three local logo layers have decoded.
export function prepareReveal(stage: HTMLElement, start: () => void, dismiss: () => void) {
  let cancelled = false
  let frame = 0
  function queuePaint() {
    if (document.hidden || frame) return
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        frame = 0
        if (document.hidden) return
        document.removeEventListener('visibilitychange', queuePaint)
        start()
      })
    })
  }
  const windowShown = window.nativeBrowser?.whenWindowShown?.() ?? Promise.resolve(true)
  const images = Array.from(stage.querySelectorAll('img'), image => image.decode())
  Promise.all([windowShown, ...images]).then(([shown]) => {
    if (cancelled) return
    if (!shown) { dismiss(); return }
    document.addEventListener('visibilitychange', queuePaint)
    queuePaint()
  }, () => { if (!cancelled) dismiss() })
  return () => {
    cancelled = true
    cancelAnimationFrame(frame)
    document.removeEventListener('visibilitychange', queuePaint)
  }
}
