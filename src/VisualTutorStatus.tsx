import { useEffect, useState } from 'react';

export function asksForDrawing(text: string) {
  return /\b(visually\s+(explain|show|walk|teach)|visual\s+(explain|explanation|walkthrough|guide)|(?:explain|show|teach)\b.{0,55}\bvisually|(?:draw|annotate|circle|underline|highlight)\b.{0,80}\b(?:page|screen|diagram|formula|code|this)|draw\s+(?:it|this|on|me)|walk me through\b.{0,55}\b(?:page|diagram|visually))\b/i.test(text);
}

export function VisualTutorStatus({onExplain}: {onExplain?:()=>void}) {
  const api=window.nativeBrowser?.screenQwen;
  const [label,setLabel]=useState('Checking local model…');
  useEffect(()=>{
    if (!api?.visualStatus) return;
    let active=true, checking=false;
    async function refresh() {
      if (!active || checking) return;
      checking=true;
      try { const status=await api!.visualStatus(); if(active) setLabel(status.label || 'Model status unavailable'); }
      catch {if (active) setLabel('Model status unavailable');}
      finally {checking=false;}
    }
    void refresh();
    const timer=window.setInterval(refresh,4000);
    window.addEventListener('focus',refresh);
    window.addEventListener('deepsearch-visual-status',refresh);
    return ()=>{active=false;clearInterval(timer);window.removeEventListener('focus',refresh);window.removeEventListener('deepsearch-visual-status',refresh);};
  },[api]);
  if (!api?.visualStatus) return null;
  return <div className="visual-model-row">
    <div><strong>Visual tutor</strong><small role="status">{label}</small></div>
    {onExplain && <button type="button" onClick={onExplain} title="Visual Explain (⌘ ⇧ E)">Visual Explain <kbd>⇧⌘E</kbd></button>}
  </div>;
}
