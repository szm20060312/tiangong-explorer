import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { bindModuleSelection, presetConnections } from './selection'

type Pose = { visible: false } | {
  visible: true
  translation: [number, number, number]
  rotation: [number, number, number, number]
}
type Preset = { date: string; Wentian: Pose; Mengtian: Pose }

const status = document.querySelector<HTMLElement>('#status')!
const canvas = document.querySelector<HTMLCanvasElement>('#view')!
const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('footer button'))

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
  const presets: Record<string, Preset> = await response.json()
  scene.add(gltf.scene)

  function findGroup(name: string) {
    const group = gltf.scene.getObjectByName(name)
    if (!group) throw new Error('模型缺少分组 ' + name)
    return group
  }
  const groups = {
    Tianhe: findGroup('Tianhe'), Wentian: findGroup('Wentian'), Mengtian: findGroup('Mengtian'),
  }
  const updateConnections = bindModuleSelection(canvas, camera, groups)

  function show(key: keyof typeof presetConnections) {
    const preset = presets[key]
    for (const name of ['Wentian', 'Mengtian'] as const) {
      const group = groups[name]
      const pose = preset[name]
      group.visible = pose.visible
      if (pose.visible) {
        group.position.fromArray(pose.translation)
        group.quaternion.fromArray(pose.rotation)
      }
    }
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.value === key))
    }
    status.textContent = preset.date + ' · 主舱段构型'
    updateConnections(presetConnections[key])
  }

  show('tee')
  for (const button of buttons) {
    button.disabled = false
    button.addEventListener('click', () => show(button.value as keyof typeof presetConnections))
  }
  renderer.setAnimationLoop(() => {
    controls.update()
    renderer.render(scene, camera)
  })
}
start().catch(error => { status.textContent = '加载失败。' + String(error) })
