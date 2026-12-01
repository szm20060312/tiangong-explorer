import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { bindModuleSelection } from './selection'
import { assemblyEditor } from './assembly'
import { setupBenchmark } from './benchmark'
import { installHatches } from './hatches'
import { interiorViewer } from './interior'
import { anchorFrames, moduleIds, solve, type Layout, type PresetId } from './layout'

const status = document.querySelector<HTMLElement>('#status')!
const canvas = document.querySelector<HTMLCanvasElement>('#view')!
const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-preset]'))

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x101721)
  scene.add(new THREE.HemisphereLight(0xe6f1ff, 0x666870, 1.7))
  const sun = new THREE.DirectionalLight(0xfff4dc, 2.2)
  sun.position.set(-12, 18, 22)
  scene.add(sun)

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 500)
  const controls = new OrbitControls(camera, canvas)
  controls.target.set(0, 14, 0)
  controls.enableDamping = true
  function resize() {
    const width = Math.max(canvas.clientWidth, 1)
    const height = Math.max(canvas.clientHeight, 1)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }
  resize()
  new ResizeObserver(resize).observe(canvas)
  const distance = 90 / Math.min(camera.aspect, 1)
  camera.position.copy(controls.target).addScaledVector(
    new THREE.Vector3(0.38, 0.35, -1).normalize(), distance
  )
  controls.update()

  const assets = import.meta.env.BASE_URL + 'tiangong/'
  const [gltf, response] = await Promise.all([
    new GLTFLoader().loadAsync(assets + 'tiangong-t.glb'),
    fetch(assets + 'presets.json')
  ])
  if (!response.ok) throw new Error('presets.json 加载失败')
  const presets: Record<PresetId, {date:string}> = await response.json()
  scene.add(gltf.scene)

  function findGroup(name: string) {
    const group = gltf.scene.getObjectByName(name)
    if (!group) throw new Error('模型缺少分组 ' + name)
    return group
  }
  const groups = {
    Tianhe: findGroup('Tianhe'), Wentian: findGroup('Wentian'), Mengtian: findGroup('Mengtian'),
  }
  const localFrame=(name:string)=>{
    const node=findGroup(name)
    node.updateMatrix()
    return node.matrix.clone()
  }
  const frames=anchorFrames({Port_Forward:localFrame('Port_Forward'),
    Port_WentianSide:localFrame('Port_WentianSide'),Port_MengtianSide:localFrame('Port_MengtianSide')})
  function renderLayout(layout:Layout) {
    const transforms=solve(layout,frames)
    for (const name of moduleIds) {
      const group = groups[name]
      const transform=transforms.get(name)
      group.visible=Boolean(transform)
      transform?.decompose(group.position,group.quaternion,group.scale)
    }
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.value === layout.presetId))
    }
    status.textContent = layout.presetId ? presets[layout.presetId].date + ' · 主舱段构型' : '自由拼装'
    interior.layout(layout)
    updateConnections(layout.links)
  }
  const editor=assemblyEditor(findGroup('Station'),groups,frames,controls,canvas,renderLayout)
  const interior=interiorViewer(canvas,assets,frames,inside=>{
    controls.enabled=!inside
    editor.inside(inside)
    const tools=document.querySelector<HTMLButtonElement>('#tools')!
    if(inside && tools.getAttribute('aria-expanded')==='true')tools.click()
  })
  document.querySelector<HTMLButtonElement>('#enter')!.disabled=false
  const updateConnections=bindModuleSelection(canvas,camera,groups,editor.select,()=>!interior.active() && editor.pickingEnabled())
  const updateHatches=installHatches(groups,frames,controls,renderer,assets,editor.inspect)
  editor.show('tee')
  for (const button of buttons) {
    button.disabled = false
    button.addEventListener('click', () => editor.show(button.value as PresetId))
  }
  let previous=performance.now()
  renderer.setAnimationLoop((now) => {
    const dt=(now-previous)/1000
    previous=now
    if (interior.active()) {interior.render(renderer,dt);return}
    controls.update()
    updateHatches()
    renderer.render(scene, camera)
  })
  renderer.render(scene,camera)
  performance.mark('station-first-frame')
  setupBenchmark(renderer,controls)
}
start().catch(error => {
  status.textContent = '加载失败。' + String(error)
  const retry=document.createElement('button')
  retry.textContent='重新加载'
  retry.onclick=()=>location.reload()
  status.after(retry)
})
