window.createOpeningPreview = function (stage, caption) {
  const overlay = stage.querySelector('.launch-reveal')
  const layers = [...overlay.querySelectorAll('img')]
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let run = 0

  function stop() {
    run++
    overlay.hidden = true
  }
  function showStill() {
    stop()
    caption.textContent = 'Reduce Motion is on. Showing the still OOton logo.'
  }
  reduceMotion.addEventListener('change', event => {
    if (event.matches && !overlay.hidden) showStill()
  })

  async function play(rate = 1) {
    stop()
    if (reduceMotion.matches) return showStill()
    const current = run
    try {
      await Promise.all(layers.map(image => image.decode()))
      if (run !== current) return
      if (reduceMotion.matches) return showStill()
      // Flush the hidden frame so immediate repeated clicks restart the keyframes.
      overlay.getBoundingClientRect()
      overlay.hidden = false
      const animations = overlay.getAnimations({subtree: true})
      for (const animation of animations) animation.playbackRate = rate
      caption.textContent = rate === 1 ? 'Playing the 360 ms opening.' : 'Playing at quarter speed.'
      await Promise.all(animations.map(animation => animation.finished))
      if (run !== current) return
      overlay.hidden = true
      caption.textContent = 'Opening complete. Replay it anytime.'
    } catch {
      if (run !== current) return
      stop()
      caption.textContent = 'The opening preview could not load. Try Replay again.'
    }
  }
  return {play, stop}
}
