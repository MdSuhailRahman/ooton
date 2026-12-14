import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  BufferGeometry, Float32BufferAttribute, NoToneMapping, ShaderMaterial,
  SRGBColorSpace, TextureLoader,
} from 'three'

const radians = Math.PI / 180
const diameter = 4.88
const lensAsset = './art/optical-crown.webp'

// One continuous revolution of the polished bore, fluted faces and rounded rim.
// The path-traced studio pass uses this same cross-section and camera projection.
function opticalCrown() {
  const profile: [number, number][] = []
  const inner = .64, outer = 2.16, edge = .155
  for (let i = 0; i <= 128; i++) {
    const t = i / 128
    const flute = (.5 + .5 * Math.cos(18 * Math.PI * t)) ** .75
    profile.push([inner + (outer-inner)*t, edge + Math.sin(Math.PI*t)**.57*(.13+.095*flute)])
  }
  for (let i=1; i<=8; i++) {
    const angle = Math.PI/2 - Math.PI*i/8
    profile.push([outer + edge*Math.cos(angle), edge*Math.sin(angle)])
  }
  for (let i=1; i<=80; i++) {
    const t = 1-i/80
    const flute = (.5 + .5*Math.cos(18*Math.PI*t))**.85
    profile.push([inner+(outer-inner)*t, -edge-Math.sin(Math.PI*t)**.58*(.11+.058*flute)])
  }
  for (let i=1; i<=8; i++) {
    const angle = -Math.PI/2-Math.PI*i/8
    profile.push([inner+edge*Math.cos(angle), edge*Math.sin(angle)])
  }
  const positions: number[] = [], indices: number[] = []
  const sectors = 96
  for (const [radius, z] of profile) {
    for(let i=0; i<sectors; i++) {
      const angle = 2*Math.PI*i/sectors
      positions.push(radius*Math.cos(angle),radius*Math.sin(angle),z)
    }
  }
  for(let row=0; row<profile.length-1; row++) {
    for(let i=0; i<sectors; i++) {
      const a = row*sectors+i, b = row*sectors+(i+1)%sectors
      indices.push(a, a+sectors, b+sectors, a, b+sectors, b)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

const vertex = `
varying vec3 faceNormal;
varying vec2 studioUV;
void main(){
  vec4 clip=projectionMatrix*modelViewMatrix*vec4(position,1.);
  studioUV=clip.xy/clip.w*.5+.5;
  faceNormal=normalize(normalMatrix*normal);
  gl_Position=clip;
}`

const fragment = `
uniform sampler2D studioPass;
uniform float seconds;
uniform float night;
varying vec2 studioUV;
varying vec3 faceNormal;

void main(){
  vec3 n=normalize(faceNormal);
  vec3 incoming=vec3(0.,0.,-1.);
  float drift=sin(seconds*.16)*.035;
  vec3 refracted=refract(incoming,n,1./1.51);
  vec2 offset=refracted.xy*(.0035+.0018*sin(seconds*.19+studioUV.y*2.));
  vec4 baked=texture2D(studioPass,studioUV);
  // Crown-glass dispersion with Beer-Lambert attenuation through the rim.
  vec3 transmitted=vec3(
    texture2D(studioPass,studioUV+offset*1.024).r,
    texture2D(studioPass,studioUV+offset).g,
    texture2D(studioPass,studioUV+offset*.979).b);
  float incidence=clamp(n.z,0.,1.);
  transmitted*=exp(-vec3(.16,.045,.063)*(.5-.35*incidence));
  vec3 reflected=reflect(incoming,n);
  float strip=pow(max(0.,dot(reflected,normalize(vec3(-.60+drift,.52,.52)))),18.);
  float fresnel=.041+.959*pow(1.-incidence,5.);
  vec3 color=mix(transmitted,baked.rgb,.5)+vec3(.95,.91,.76)*strip*(.08+.3*fresnel);
  gl_FragColor=vec4(color, .54*baked.a*(1.-night*.06));
  #include <colorspace_fragment>
}`

const causticFragment = `
uniform float seconds;
varying vec2 surfaceUV;
void main(){
  vec2 p=surfaceUV-.5;
  p.y+=p.x*.09;
  float radii=length(p*vec2(2.,5.5));
  float radial=exp(-pow((radii-.36-sin(seconds*.16)*.013)*9.,2.))
              +.65*exp(-pow((radii-.53)*11.,2.));
  float fade=exp(-dot(p*vec2(3.,8.),p*vec2(3.,8.)));
  gl_FragColor=vec4(.91,.98,.70,radial*fade*.15);
  #include <colorspace_fragment>
}`

type OpticsProps = { theme: 'daylight' | 'obsidian'; active: boolean }

function Lens({ theme, active }: OpticsProps) {
  const geometry = useMemo(opticalCrown, [])
  const texture = useLoader(TextureLoader,lensAsset)
  texture.colorSpace = SRGBColorSpace
  const lensUniforms = useMemo(()=>({studioPass:{value:texture},seconds:{value:0},night:{value:0}}),[texture])
  const floorUniforms = useMemo(()=>({seconds:{value:0}}),[])
  const mat = useRef<ShaderMaterial>(null)
  const floor = useRef<ShaderMaterial>(null)
  const { viewport, invalidate } = useThree()
  const scale = Math.min(viewport.width, viewport.height)/diameter

  useEffect(() => {
    lensUniforms.night.value = Number(theme==='obsidian')
    invalidate()
  }, [theme,lensUniforms,invalidate])

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let timer: number | undefined
    const schedule = () => {
      window.clearInterval(timer)
      invalidate()
      if (active && !motion.matches && !document.hidden) timer = window.setInterval(invalidate, 240)
    }
    schedule()
    motion.addEventListener('change', schedule)
    document.addEventListener('visibilitychange', schedule)
    return () => {
      window.clearInterval(timer)
      motion.removeEventListener('change',schedule)
      document.removeEventListener('visibilitychange',schedule)
    }
  }, [active,invalidate])

  useFrame(() => {
    const time = performance.now() / 1000
    if(mat.current) mat.current.uniforms.seconds.value=time
    if(floor.current) floor.current.uniforms.seconds.value=time
  })
  useEffect(()=>()=>geometry.dispose(),[geometry])

  return <group scale={scale}>
    <mesh position={[-.15,-2.15,-1]}>
      <planeGeometry args={[3.9,.72]}/>
      <shaderMaterial ref={floor} uniforms={floorUniforms} transparent depthWrite={false}
        vertexShader={`varying vec2 surfaceUV;void main(){surfaceUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`}
        fragmentShader={causticFragment}/>
    </mesh>
    <mesh geometry={geometry} rotation={[6*radians,47*radians,-22*radians,'ZYX']}>
      <shaderMaterial ref={mat} uniforms={lensUniforms} vertexShader={vertex} fragmentShader={fragment} transparent />
    </mesh>
  </group>
}

export default function OpticalSurface({theme,active}:OpticsProps) {
  return <Canvas className="optical-live" orthographic camera={{position:[0,0,20],near:.1,far:100,zoom:100}}
    dpr={[1,1.25]} frameloop="demand" fallback={null}
    gl={{alpha:true,antialias:true,powerPreference:'low-power',toneMapping:NoToneMapping}}>
    <Lens theme={theme} active={active}/>
  </Canvas>
}
