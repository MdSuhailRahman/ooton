import {useLayoutEffect,useRef,type ReactNode} from 'react'

export default function ToolDialog({label,kind,close,children,modal=true}:{label:string;kind:string;close():void;children:ReactNode;modal?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const dialog=ref.current!
    if(modal)dialog.showModal()
    else dialog.show()
    return ()=>dialog.close()
  },[modal])
  return <dialog ref={ref} className={'work-dialog product-sheet '+kind} aria-label={label} onCancel={e=>{e.preventDefault();close()}}
    onClick={e=>{if(e.target!==e.currentTarget)return;const b=e.currentTarget.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close()}}>{children}</dialog>
}
