import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { bindModuleSelection } from './selection'
import { assemblyEditor } from './assembly'
import { setupBenchmark } from './benchmark'
import { installHatches } from './hatches'
import { interiorViewer } from './interior'
import { anchorFrames, craftFiles, isCraft, moduleIds, names, preset, snapshots, solve, type CraftId, type HistoryId, type Layout, type PresetId } from './layout'

const status = document.querySelector<HTMLElement>('#status')!
const canvas = document.querySelector<HTMLCanvasElement>('#view')!
const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-preset]'))
const historyMenu = document.querySelector<HTMLSelectElement>('#history-layout')!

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
  const basePresets:Partial<Record<HistoryId,{date:string}>>=await response.json()
  scene.add(gltf.scene)

  function findGroup(name: string) {
    const group = gltf.scene.getObjectByName(name)
    if (!group) throw new Error('模型缺少分组 ' + name)
    return group
  }
  const groups = {
    Tianhe: findGroup('Tianhe'), Wentian: findGroup('Wentian'), Mengtian: findGroup('Mengtian'),
    Shenzhou14:new THREE.Group(),Shenzhou15:new THREE.Group(),Tianzhou5:new THREE.Group(),
  }
  const loads=new Map<CraftId,Promise<void>>()
  function loadCraft(id:CraftId) {
    if(!loads.has(id)) {
      const task=new GLTFLoader().loadAsync(assets+'visitors/'+craftFiles[id])
        .then(file=>{groups[id].add(file.scene)})
        .catch(error=>{loads.delete(id);throw error})
      loads.set(id,task)
    }
    return loads.get(id)!
  }
  for(const id of Object.keys(craftFiles) as CraftId[])findGroup('Station').add(groups[id])
  const localFrame=(name:string)=>{
    const node=findGroup(name)
    node.updateMatrix()
    return node.matrix.clone()
  }
  const frames=anchorFrames({Port_Forward:localFrame('Port_Forward'),
    Port_WentianSide:localFrame('Port_WentianSide'),Port_MengtianSide:localFrame('Port_MengtianSide')})
  let revision=0
  let displayedPreset:PresetId|null=null
  function syncHistoryMenu() {
    historyMenu.value=displayedPreset==='beforeArrival' || displayedPreset==='afterArrival' ? displayedPreset : ''
  }
  function renderLayout(layout:Layout) {
    revision++
    const transforms=solve(layout,frames)
    for (const name of moduleIds) {
      const group = groups[name]
      const transform=transforms.get(name)
      group.visible=Boolean(transform)
      transform?.decompose(group.position,group.quaternion,group.scale)
    }
    displayedPreset=layout.presetId
    syncHistoryMenu()
    for(const button of buttons) button.setAttribute('aria-pressed',String(button.dataset.preset===displayedPreset))
    if (!displayedPreset) status.textContent='自由拼装'
    else if (isCraft(displayedPreset)) status.textContent=names[displayedPreset]+' · 单船展示'
    else {
      const snapshot=snapshots[displayedPreset]
      status.textContent=(basePresets[displayedPreset]?.date ?? snapshot.date)+' · '+snapshot.title
    }
    interior.layout(layout)
    selection.updateConnections(layout.links)
  }
  const editor=assemblyEditor(findGroup('Station'),groups,frames,controls,canvas,renderLayout)
  const interior=interiorViewer(canvas,assets,frames,(inside,resetView)=>{
    controls.enabled=!inside
    editor.inside(inside)
    const tools=document.querySelector<HTMLButtonElement>('#tools')!
    if(inside && tools.getAttribute('aria-expanded')==='true')tools.click()
    if(resetView){
      document.querySelector<HTMLButtonElement>('#overview')!.hidden=true
      editor.inspect(false)
      controls.target.set(0,14,0)
      camera.position.copy(controls.target).addScaledVector(
        new THREE.Vector3(.38,.35,-1).normalize(),90/Math.min(1,camera.aspect))
      controls.update()
    }
  })
  document.querySelector<HTMLButtonElement>('#enter')!.disabled=false
  const selection=bindModuleSelection(canvas,camera,groups,editor.select,()=>!interior.active() && editor.pickingEnabled())
  const updateHatches=installHatches(groups,frames,controls,renderer,assets,editor.inspect)
  editor.show('tee')
  async function showPreset(id:PresetId) {
    const epoch=++revision
    const ships=preset(id).present.filter(isCraft)
    if(ships.length)status.textContent='正在载入来访飞船…'
    try {
      await Promise.all(ships.map(loadCraft))
      if(epoch!==revision) return
      if(ships.length) interior.returnOutside()
      editor.show(id)
      if(isCraft(id)) selection.select(id)
    } catch {if(epoch===revision)status.textContent='飞船加载失败，请重新选择重试'}
  }
  for (const button of buttons) {
    button.disabled=false
    button.onclick=()=>void showPreset(button.dataset.preset as PresetId)
  }
  historyMenu.disabled=false
  historyMenu.onchange=()=>{
    const id=historyMenu.value as HistoryId
    syncHistoryMenu()
    void showPreset(id)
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
