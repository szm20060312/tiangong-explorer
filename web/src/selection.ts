import * as THREE from 'three'

import { names as moduleNames, owner, portNames, type ModuleId, type Link } from './layout'

function accent(material: THREE.Material) {
  if (!(material instanceof THREE.MeshStandardMaterial)) return material
  const marked = material.clone()
  marked.color.multiply(new THREE.Color(0x68cfff))
  marked.emissive.set(0x19699c)
  return marked
}

export function bindModuleSelection(
  canvas: HTMLCanvasElement, camera: THREE.Camera, groups: Record<ModuleId, THREE.Object3D>,
  onSelect: (id: ModuleId | null) => void,
  pickingEnabled: () => boolean,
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
  }
  function register(id:ModuleId) {
    groups[id].traverse(object => {
      if (!(object instanceof THREE.Mesh) || parts.has(object)) return
      const normal = object.material
      const marked = Array.isArray(normal) ? normal.map(accent) : accent(normal)
      parts.set(object, { owner: id, mesh: object, normal, marked })
    })
  }
  ids.forEach(register)
  let selected: ModuleId | null = null
  let connections: Link[] = []
  function select(id: ModuleId | null) {
    selected = id && groups[id].visible ? id : null
    menu.value = selected ?? ''
    for (const part of parts.values()) {
      part.mesh.material = part.owner === selected ? part.marked : part.normal
    }
    if (!selected) {
      info.value = '点选舱体或太阳翼'
    } else {
      const ends = connections.flatMap(link => {
        if (owner(link.host) === selected) return [portNames[link.host] + '连接' + moduleNames[owner(link.guest)]]
        if (owner(link.guest) === selected) return ['连接' + moduleNames[owner(link.host)] + '的' + portNames[link.host]]
        return []
      })
      info.value = moduleNames[selected] + ' · ' + (ends.join('，') || '尚未连接')
    }
    onSelect(selected)
  }
  menu.addEventListener('change', () => select(ids.find(id => id === menu.value) ?? null))

  const ray = new THREE.Raycaster()
  let press: { id: number; x: number; y: number } | null = null
  const moved = (event: PointerEvent) => press !== null &&
    Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6
  canvas.addEventListener('pointerdown', event => {
    press = pickingEnabled() && event.isPrimary && event.button === 0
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
    let picked: THREE.Object3D | null = hit?.object ?? null
    while (picked && !ids.some(id=>groups[id]===picked)) picked=picked.parent
    select(ids.find(id=>groups[id]===picked) ?? null)
  })

  function updateConnections(next: Link[]) {
    connections = next
    for(const id of ['Shenzhou14','Shenzhou15','Tianzhou5'] as const) if(groups[id].visible) register(id)
    menu.disabled = false
    for (const option of menu.options) {
      if (option.value) option.disabled = !groups[option.value as ModuleId].visible
    }
    select(selected)
  }
  return {select,updateConnections}
}
