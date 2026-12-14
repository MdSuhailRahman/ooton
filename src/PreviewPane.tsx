import {useLayoutEffect, useRef} from 'react'
import './attachment-preview.css'

export default function PreviewPane({id, visible}: {id: number; visible: boolean}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = ref.current, api = window.nativeBrowser
    if (!element || !api || !visible) return

    const place = () => {
      const rect = element.getBoundingClientRect()
      const x = Math.ceil(rect.left), y = Math.ceil(rect.top)
      const width = Math.floor(rect.right) - x, height = Math.floor(rect.bottom) - y
      if (width > 0 && height > 0) api.previewControl(id, 'place', {x, y, width, height})
      else api.previewControl(id, 'hide')
    }

    const size = new ResizeObserver(place)
    size.observe(element)
    // Switching equal-width split panes can move an attachment without resizing it.
    const position = new MutationObserver(place)
    if (element.parentElement) position.observe(element.parentElement, {attributes: true, attributeFilter: ['class']})
    window.addEventListener('resize', place)
    place()
    return () => {
      size.disconnect()
      position.disconnect()
      window.removeEventListener('resize', place)
      api.previewControl(id, 'hide')
    }
  }, [id, visible])
  return <div ref={ref} className="attachment-preview" aria-label="Attachment preview"/>
}
