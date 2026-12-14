import {Canvas, useFrame, useThree} from '@react-three/fiber'
import {useLayoutEffect, useRef, useState} from 'react'
import {SRGBColorSpace, Texture, type Mesh} from 'three'
import {installStudioEnvironment} from './welcomeStudio'

const asset = './art/ooton-glass.png'

function Studio({step, image}: {step:number; image:HTMLImageElement}) {
  const {gl, scene, viewport, invalidate} = useThree()
  const surface = useRef<Mesh>(null)
  const [texture, setTexture] = useState<Texture | null>(null)
  const motion = useRef({start:0, from:0, to:0, active:false})
  useLayoutEffect(() => installStudioEnvironment(gl, scene, invalidate), [gl, scene, invalidate])
  useLayoutEffect(() => {
    const art = new Texture(image)
    art.colorSpace = SRGBColorSpace
    art.needsUpdate = true
    setTexture(art)
    return () => art.dispose()
  }, [image])
  useLayoutEffect(() => {
    if (!surface.current) return
    const to = (step - 1.5) * .045
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    motion.current = {start:performance.now(), from:surface.current.rotation.y, to, active:!reduced}
    if (reduced) surface.current.rotation.y = 0
    invalidate()
  }, [step, invalidate])
  useFrame(() => {
    const m = motion.current
    if (!surface.current || !m.active) return
    const t = Math.min(1, (performance.now() - m.start) / 200)
    surface.current.rotation.y = t === 1 ? m.to : m.from + (m.to - m.from) * (1 - (1 + 8*t) * Math.exp(-8*t))
    m.active = t < 1
    if (m.active) invalidate()
  })
  const aspect = image.naturalWidth / image.naturalHeight
  const width = Math.min(viewport.width, viewport.height * aspect) * .94
  return <mesh ref={surface} visible={!!texture}>
    <planeGeometry args={[width, width / aspect]}/>
    {texture && <meshStandardMaterial map={texture} emissiveMap={texture} emissive="#ffffff"
      emissiveIntensity={.93} envMapIntensity={.07} roughness={.34} metalness={.3}
      transparent depthWrite={false} toneMapped={false}/>}
  </mesh>
}

export default function WelcomeGlass({step}:{step:number}) {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  return <>
    <img className="setup-brand-image" src={asset} alt="" hidden={!!image}
      draggable={false} onLoad={event => setImage(event.currentTarget)}/>
    {image && <Canvas frameloop="demand" camera={{fov:30,position:[0,0,4.6]}}
      dpr={[1,1.4]} gl={{alpha:true,antialias:true,powerPreference:'low-power'}}>
      <Studio step={step} image={image}/>
    </Canvas>}
  </>
}
