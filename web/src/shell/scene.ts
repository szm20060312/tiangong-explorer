import * as THREE from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'

/** One renderer, one resize observer and one invalidation flag across all modes. */
export function createScene(canvas:HTMLCanvasElement) {
  let pixelRatio: (width:number,height:number)=>number = () => 1
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha:true, reversedDepthBuffer: true })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.78
  const scene = new THREE.Scene()
  scene.background = null
  const ambient=new THREE.HemisphereLight(0xe6f1ff, 0x666870, 1.1)
  scene.add(ambient)
  const sun = new THREE.DirectionalLight(0xfff4dc, 1.6)
  sun.position.set(-12, 18, 22)
  scene.add(sun)

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 500)
  const controls = new OrbitControls(camera, canvas)
  let exteriorDirty = true
  function invalidateExterior() { exteriorDirty = true }
  controls.addEventListener('change', invalidateExterior)
  controls.target.set(0, 14, 0)
  controls.enableDamping = true
  function resize() {
    const width = Math.max(canvas.clientWidth, 1)
    const height = Math.max(canvas.clientHeight, 1)
    renderer.setDrawingBufferSize(width,height,pixelRatio(width,height))
    const previousAspect=camera.aspect
    camera.aspect = width / height
    if(camera.position.distanceTo(controls.target)>45&&!document.querySelector('main')!.classList.contains('playing')){
      const scale=Math.min(1,previousAspect)/Math.min(1,camera.aspect)
      camera.position.sub(controls.target).multiplyScalar(scale).add(controls.target)
    }
    canvas.parentElement!.style.setProperty('--viewer-right',Math.max(0,canvas.parentElement!.clientWidth-canvas.offsetLeft-width)+'px')
    canvas.parentElement!.style.setProperty('--viewer-bottom',Math.max(0,canvas.parentElement!.clientHeight-canvas.offsetTop-height)+'px')
    camera.updateProjectionMatrix()
    invalidateExterior()
  }
  resize()
  const observer=new ResizeObserver(resize)
  observer.observe(canvas);observer.observe(canvas.parentElement!)
  function resetExteriorView() {
    controls.target.set(0, 14, 0)
    camera.position.copy(controls.target).addScaledVector(
      new THREE.Vector3(0.38, 0.35, -1).normalize(), 90 / Math.min(camera.aspect, 1)
    )
    controls.update()
  }
  resetExteriorView()

  let environment: THREE.WebGLRenderTarget | undefined
  function rebuildEnvironment() {
    const room = new RoomEnvironment()
    const reflections = new THREE.PMREMGenerator(renderer)
    const previous = environment
    environment = reflections.fromScene(room)
    scene.environment = environment.texture
    previous?.dispose()
    reflections.dispose()
    room.dispose()
    invalidateExterior()
  }
  scene.environmentIntensity = 0.8
  rebuildEnvironment()
  canvas.addEventListener('webglcontextrestored', rebuildEnvironment)

  return {
    scene, camera, controls, renderer, ambient, sun, invalidateExterior, resetExteriorView, resize,
    resolution(policy: typeof pixelRatio) { pixelRatio=policy; resize() },
    dirty:()=>exteriorDirty,
    beginDraw(){
      if(!exteriorDirty)return false
      exteriorDirty=false
      return true
    },
  }
}
