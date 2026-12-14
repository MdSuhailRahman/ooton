import {newTab,type Session,type Workspace} from './session'
import type {Site} from './startSites'

export const focusPresets = {
  'Study & ICT': [
    {title:'Khan Academy',url:'https://www.khanacademy.org/'},
    {title:'Scratch',url:'https://scratch.mit.edu/'},
    {title:'Wikipedia',url:'https://www.wikipedia.org/'}
  ],
  'Coding & 3D': [
    {title:'GitHub',url:'https://github.com/'},
    {title:'Blender',url:'https://www.blender.org/'},
    {title:'Three.js',url:'https://threejs.org/'}
  ],
  'Everyday Web': [
    {title:'Google',url:'https://www.google.com/'},
    {title:'YouTube',url:'https://www.youtube.com/'},
    {title:'Maps',url:'https://maps.google.com/'}
  ]
} satisfies Record<string,Site[]>
export type FocusPreset=keyof typeof focusPresets

export function seedWorkspaceTabs(session:Session,workspace:Workspace,preset:FocusPreset):Session {
  const open=new Set(session.tabs.filter(t=>t.workspace===workspace).map(t=>t.url))
  const additions=focusPresets[preset].filter(site=>!open.has(site.url)).map(site=>({...newTab(workspace,site.url),title:site.title}))
  return additions.length?{...session,tabs:[...session.tabs,...additions]}:session
}
