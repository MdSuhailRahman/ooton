export default function PinChrome({pinned,toggle}:{pinned:boolean;toggle():void}){
  return <button type="button" className="pin-chrome" aria-pressed={pinned} onClick={toggle}
    aria-keyshortcuts="Alt+Backslash" title="Pin / Auto-hide Chrome">
    <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true" fill={pinned?'currentColor':'none'} stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
      <path d="M6 3h8l-1 2v4l2.5 3H4.5L7 9V5Z M10 12v5"/>
    </svg>
    <span>{pinned?'Auto-hide Chrome':'Pin Chrome'}</span><kbd>⌥ {'\\'}</kbd>
  </button>
}
