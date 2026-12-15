import {useEffect,useState} from 'react'
export type Layout='horizontal'|'vertical'
export function useTabLayout(profile='Default',guest=false){
  const key='ooton.tabLayout.'+profile
  function read():Layout{
    try{if(!guest && localStorage.getItem(key)==='vertical')return 'vertical'}catch{}
    return 'horizontal'
  }
  const [layout,set]=useState<Layout>(read)
  useEffect(()=>{
    const sync=(e:StorageEvent)=>{if(e.key===key||!e.key)set(read())}
    set(read())
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[key,guest])
  function choose(next:Layout){
    set(next)
    if(!guest)try{localStorage.setItem(key,next)}catch{}
  }
  return {layout,choose,toggle:()=>choose(layout==='horizontal'?'vertical':'horizontal')}
}
export function LayoutControl({layout,choose}:ReturnType<typeof useTabLayout>){
  return <div className="tab-layout" role="group" aria-label="Tabs">
    <span>Tabs <kbd>{/Mac/i.test(navigator.platform)?'⌥ T':'Alt T'}</kbd></span>
    <div>{(['horizontal','vertical'] as const).map(dir=>
      <button type="button" aria-keyshortcuts="Alt+T" aria-pressed={layout===dir} key={dir}
        onClick={()=>choose(dir)}>{dir==='horizontal'?'Horizontal':'Vertical'}</button>)}</div>
  </div>
}
