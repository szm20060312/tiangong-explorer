import {Matrix4} from 'three'
import type {ModelId} from '../catalog.ts'
import {pose, type Frames} from '../layout.ts'
import {forward, planApproach, position, rollChoices} from '../construction.ts'
import {
  addPart, instance, localId, parentId, peer, portFrame, portList, resolveLayout, verified,
  type LayoutV2, type ModuleInstance,
} from '../workspace.ts'

const preferredPort: Partial<Record<ModelId, string>> = {
  Wentian: 'wentianSide', Mengtian: 'mengtianSide', Shenzhou15: 'forward',
  Shenzhou14: 'nadir', Tianzhou5: 'aft', Node: 'forward',
}

/** List actual unoccupied instance ports, including ports edited in this plan. */
export function attachmentOptions(layout: LayoutV2, model: ModelId, selected: string) {
  const part = addPart(layout, model, pose(new Matrix4())).instances.at(-1)!
  const hosts = layout.instances.flatMap(item => portList(item)
    .filter(p => !peer(layout, p.key))
    .map(p => ({
      key: p.key,
      name: item.name + ' · ' + p.name,
      rank: item.model === 'Node' && item.id === selected ? -1 :
        item.model === 'Tianhe' && localId(p.key) === preferredPort[model] && !p.change ? 0 : item.id === selected ? 1 : 2,
    })))
  hosts.sort((a, b) => a.rank - b.rank)
  return {hosts, guests: portList(part)}
}

export function preferredRoll(layout: LayoutV2, host: string, guest: string) {
  const forward = [host, guest].find(key => localId(key) === 'forward')
  if (!forward || instance(layout, parentId(forward)).model !== 'Tianhe') return 0
  const model = instance(layout, parentId(host === forward ? guest : host)).model
  return model === 'Wentian' ? -90 : model === 'Mengtian' ? 90 : 0
}

/**
 * New instances have no previous pose. Stage the incoming model on the
 * receiving port's outward axis, then use the manual docking path checks.
 * Only the aligned layout is ever eligible for a single undoable commit.
 */
export function planAttachment(layout: LayoutV2, frames: Frames, model: ModelId,
  host: string, guest: string, copy?: ModuleInstance) {
  const free = addPart(layout, model, pose(new Matrix4()), copy)
  const part = free.instances.at(-1)!
  if (!portList(part).some(p => p.key === guest)) throw Error('请重新选择新舱接口')
  if (!layout.instances.some(item => item.id === parentId(host))) throw Error('请选择已有舱船的空闲接口')
  const poses = resolveLayout(layout, frames)
  const outward = forward(poses.get(parentId(host))!.clone().multiply(portFrame(layout, host, frames)))
  const {valid, failures} = rollChoices(free, frames, host, guest, preferredRoll(free, host, guest))
  let problem: unknown = failures[0]
  for (const choice of valid) {
    const final = resolveLayout(choice.layout, frames).get(part.id)!
    for (const separation of [8, 3, 1.5]) {
      try {
        const entry = final.clone().setPosition(position(final).addScaledVector(outward, separation))
        const staged = verified({...free, roots: {...free.roots, [part.id]: pose(entry)}}, frames)
        const route = planApproach(staged, choice.layout, frames, host, guest)
        return {...choice, part, route: {host, guest, ...route}}
      } catch (error) { problem = error }
    }
  }
  throw problem ?? Error('没有可用的接合姿态，请换一个接口')
}
