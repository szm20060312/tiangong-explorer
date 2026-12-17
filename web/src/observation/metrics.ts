import type {Frames, Layout, ModuleId} from '../layout.ts'
import {assemblyStats, parameter, properties} from '../physics/properties.ts'
import {fromV1, instance, parentId, peer, portList, resolveLayout} from '../workspace.ts'

/** The ruler is a projection at the orbit pivot, not a distance between meshes. */
export function targetScale(depth: number, verticalFov: number, height: number, width = 106) {
  if (![depth, verticalFov, height, width].every(v => Number.isFinite(v) && v > 0) || verticalFov >= 180) return
  const metresPerPixel = 2 * depth * Math.tan(verticalFov * Math.PI / 360) / height
  const max = metresPerPixel * width
  const order = 10 ** Math.floor(Math.log10(max))
  const metres = order * (max >= 5 * order ? 5 : max >= 2 * order ? 2 : 1)
  return {metres, pixels: metres / metresPerPixel}
}

export function modelProfile(layout: Layout, frames: Frames, selected: ModuleId | null) {
  const scene = fromV1(layout)
  const stats = assemblyStats(scene, resolveLayout(scene, frames))
  const modules = scene.instances.filter(p => !selected || p.id === selected)
  const ports = modules.flatMap(part => portList(part).map(port => {
    const other = peer(scene, port.key)
    return {
      label: (selected ? '' : part.name + ' · ') + port.name,
      connected: other ? instance(scene, parentId(other)).name : '',
      owner: part.id,
    }
  }))
  let kg = 0, area = 0
  for (const part of modules) {
    const config = properties(part.model)
    kg += config.dryMass + config.propellant
    area += config.solarArea
  }
  return {
    kg, area, ports,
    dimensions: stats.dimensions.toArray(),
    length: selected ? parameter(selected, 'length') : undefined,
    free: ports.filter(p => !p.connected).length,
    groups: Object.keys(scene.roots).length,
    links: scene.links.length,
  }
}
