import * as i18n from './i18n/ui.ts'
import * as THREE from 'three'

import { names as moduleNames, owner, portNames, type ModuleId, type Link } from './layout'

export function bindModuleSelection(
  canvas: HTMLCanvasElement, camera: THREE.Camera, groups: Record<ModuleId, THREE.Object3D>,
  onSelect: (id: ModuleId | null) => void,
  pickingEnabled: () => boolean,
  onUserSelection: () => void,
) {
  const menu = document.querySelector<HTMLSelectElement>('#module-select')!
  const info = document.querySelector<HTMLOutputElement>('#selection-status')!
  const selectedEntrance=document.querySelector<HTMLButtonElement>('#enter-selected')!
  const source=document.querySelector<HTMLSelectElement>('#assembly-item')!
  source.onchange=()=>userSelect(ids.find(id=>id===source.value)??null)
  const ids = Object.keys(moduleNames) as ModuleId[]
  const originals = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>()
  const accents = new WeakMap<THREE.Material, THREE.Material>()
  const tint = new THREE.Color(0x68cfff)
  function accent(material: THREE.Material) {
    if (!(material instanceof THREE.MeshStandardMaterial)) return material
    const cached = accents.get(material)
    if (cached) return cached
    const marked = material.clone()
    marked.color.multiply(tint)
    marked.emissive.set(0x19699c)
    accents.set(material, marked)
    return marked
  }
  for (const id of ids) {
    menu.add(i18n.option(moduleNames[id], id))
  }
  function highlight(id: ModuleId, enabled: boolean) {
    groups[id].traverse(object => {
      if (!(object instanceof THREE.Mesh)) return
      if (enabled) {
        const normal = object.material
        originals.set(object, normal)
        object.material = Array.isArray(normal) ? normal.map(accent) : accent(normal)
      } else {
        const normal = originals.get(object)
        if (normal) object.material = normal
        originals.delete(object)
      }
    })
  }
  let selected: ModuleId | null = null
  let connections: Link[] = []
  function select(id: ModuleId | null) {
    const next = id && groups[id].visible ? id : null
    if (next !== selected) {
      if (selected) highlight(selected, false)
      if (next) highlight(next, true)
      selected = next
    }
    menu.value = selected ?? ''
    const current=[...menu.options].map(o=>[o.value,i18n.source(o),o.disabled])
    if(source.dataset.list!==JSON.stringify(current)){
      source.replaceChildren(...[...menu.options].filter(o=>!o.disabled).map(o=>i18n.option(i18n.source(o), o.value)))
      source.dataset.list=JSON.stringify(current)
    }
    source.value=menu.value
    selectedEntrance.hidden=selected!=='Wentian'&&selected!=='Mengtian'
    if(!selectedEntrance.hidden)i18n.text(selectedEntrance, selected==='Wentian'?'进入问天':'进入梦天')
    if (!selected) {
      i18n.text(info, '点选舱体或太阳翼')
    } else {
      const ends = connections.flatMap(link => {
        if (owner(link.host) === selected) return [portNames[link.host] + '连接' + moduleNames[owner(link.guest)]]
        if (owner(link.guest) === selected) return ['连接' + moduleNames[owner(link.host)] + '的' + portNames[link.host]]
        return []
      })
      i18n.text(info, moduleNames[selected] + ' · ' + (ends.join('，') || '尚未连接'))
    }
    onSelect(selected)
  }
  function userSelect(id: ModuleId | null) {
    onUserSelection()
    select(id)
  }
  menu.addEventListener('change', () => userSelect(ids.find(id => id === menu.value) ?? null))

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
    const pickable: THREE.Mesh[] = []
    const owners = new Map<THREE.Object3D, ModuleId>()
    for (const id of ids) {
      const group = groups[id]
      if (!group.visible) continue
      group.updateWorldMatrix(true, true)
      group.traverseVisible(object => {
        if (object instanceof THREE.Mesh) {
          pickable.push(object)
          owners.set(object, id)
        }
      })
    }
    ray.setFromCamera(ndc, camera)
    const hit = ray.intersectObjects(pickable, false)[0]
    userSelect(hit ? owners.get(hit.object)! : null)
  })

  function updateConnections(next: Link[]) {
    connections = next
    menu.disabled = false
    for (const option of menu.options) {
      if (option.value) option.disabled = !groups[option.value as ModuleId].visible
    }
    select(selected)
  }
  return {select,updateConnections}
}
