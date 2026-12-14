import {PMREMGenerator,type WebGLRenderer,type Scene} from 'three'
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js'

// The reflection texture belongs to this canvas. The bake inputs can be released immediately.
export function installStudioEnvironment(gl:WebGLRenderer,scene:Scene,invalidate:()=>void){
  const room=new RoomEnvironment()
  try {
    const generator=new PMREMGenerator(gl)
    try {
      const target=generator.fromScene(room,.03)
      scene.environment=target.texture
      invalidate()
      return ()=>{scene.environment=null;target.dispose()}
    }finally{generator.dispose()}
  }finally{room.dispose()}
}
