import * as THREE from 'three'

const moduleNames = {
  Tianhe: '天和核心舱',
  Wentian: '问天实验舱',
  Mengtian: '梦天实验舱',
} as const
type ModuleId = keyof typeof moduleNames
type LabId = Exclude<ModuleId, 'Tianhe'>
type Connections = Partial<Record<LabId, string>>

// 素材包中的三个历史快照。手动装拆阶段可从当前连接关系生成同样的端口信息。
export const presetConnections = {
  inline: { Wentian: '前向端口' },
  elbow: { Wentian: '问天侧停泊口' },
  tee: { Wentian: '问天侧停泊口', Mengtian: '梦天侧停泊口' },
} satisfies Record<string, Connections>

function accent(material: THREE.Material) {
  if (!(material instanceof THREE.MeshStandardMaterial)) return material
  const marked = material.clone()
  marked.color.multiply(new THREE.Color(0x68cfff))
  marked.emissive.set(0x19699c)
  return marked
}

export function bindModuleSelection(
  canvas: HTMLCanvasElement, camera: THREE.Camera, groups: Record<ModuleId, THREE.Object3D>
) {
  const menu = document.querySelector<HTMLSelectElement>('#module-select')!
  const info = document.querySelector<HTMLOutputElement>('#selection-status')!
  const ids = Object.keys(moduleNames) as ModuleId[]
  const parts = new Map<THREE.Object3D, {
    owner: ModuleId
    mesh: THREE.Mesh
    normal: THREE.Material | THREE.Material[]
    marked: THREE.Material | THREE.Material[]
  }>()
  for (const id of ids) {
    menu.add(new Option(moduleNames[id], id))
    groups[id].traverse(object => {
      if (!(object instanceof THREE.Mesh)) return
      const normal = object.material
      const marked = Array.isArray(normal) ? normal.map(accent) : accent(normal)
      parts.set(object, { owner: id, mesh: object, normal, marked })
    })
  }
  let selected: ModuleId | null = null
  let connections: Connections = {}
  function select(id: ModuleId | null) {
    selected = id && groups[id].visible ? id : null
    menu.value = selected ?? ''
    for (const part of parts.values()) {
      part.mesh.material = part.owner === selected ? part.marked : part.normal
    }
    if (!selected) {
      info.value = '点选舱体或太阳翼'
    } else if (selected === 'Tianhe') {
      const attached = (['Wentian', 'Mengtian'] as const)
        .filter(lab => connections[lab])
        .map(lab => moduleNames[lab].slice(0, 2) + '连接' + connections[lab])
      info.value = '天和核心舱 · ' + (attached.join('，') || '端口空闲')
    } else {
      const port = connections[selected]
      info.value = moduleNames[selected] + (port ? ' · 连接天和的' + port : ' · 已分离')
    }
  }
  menu.addEventListener('change', () => select(ids.find(id => id === menu.value) ?? null))

  const ray = new THREE.Raycaster()
  let press: { id: number; x: number; y: number } | null = null
  const moved = (event: PointerEvent) => press !== null &&
    Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6
  canvas.addEventListener('pointerdown', event => {
    press = event.isPrimary && event.button === 0
      ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null
  })
  canvas.addEventListener('pointermove', event => {
    if (press?.id === event.pointerId && moved(event)) press = null
  })
  canvas.addEventListener('pointercancel', () => { press = null })
  canvas.addEventListener('lostpointercapture', () => { press = null })
  canvas.addEventListener('pointerup', event => {
    const tap = press?.id === event.pointerId && !moved(event)
    press = null
    if (!tap) return
    const rect = canvas.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      2 * (event.clientX - rect.left) / rect.width - 1,
      1 - 2 * (event.clientY - rect.top) / rect.height,
    )
    camera.updateWorldMatrix(true, false)
    const visibleGroups = ids.filter(id => groups[id].visible).map(id => groups[id])
    for (const group of visibleGroups) group.updateWorldMatrix(true, true)
    ray.setFromCamera(ndc, camera)
    const hit = ray.intersectObjects(visibleGroups, true)[0]
    select(hit ? parts.get(hit.object)?.owner ?? null : null)
  })

  return function updateConnections(next: Connections) {
    connections = next
    menu.disabled = false
    for (const option of menu.options) {
      if (option.value) option.disabled = !groups[option.value as ModuleId].visible
    }
    select(selected)
  }
}
