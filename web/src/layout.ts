import { Matrix4, Quaternion, Vector3 } from 'three'

export const names = { Tianhe: '天和核心舱', Wentian: '问天实验舱', Mengtian: '梦天实验舱' }
export type ModuleId = keyof typeof names
export const moduleIds = Object.keys(names) as ModuleId[]
export type PresetId = 'inline' | 'elbow' | 'tee'
type Point = [number, number, number]
type Rotation = [number, number, number, number]
export type Pose = { translation: Point; rotation: Rotation }
export const portNames = {
  'Tianhe/forward': '前向端口', 'Tianhe/wentianSide': '问天侧停泊口',
  'Tianhe/mengtianSide': '梦天侧停泊口', 'Wentian/dock': '问天对接口', 'Mengtian/dock': '梦天对接口',
}
export type Port = keyof typeof portNames
export type Frames = Record<Port, Matrix4>
export type Link = { host: Port; guest: Port; twistDeg: number }
export type Layout = {
  schemaVersion: 1; presetId: PresetId | null; present: ModuleId[]
  roots: Partial<Record<ModuleId, Pose>>; links: Link[]
}
export function owner(port: Port) { return port.split('/')[0] as ModuleId }
const up = new Vector3(1, 1, 1)
const flip = new Matrix4().makeRotationY(Math.PI)
export function matrix(p: Pose) {
  return new Matrix4().compose(new Vector3(...p.translation), new Quaternion(...p.rotation), up)
}
export function pose(m: Matrix4): Pose {
  const p = new Vector3(), q = new Quaternion()
  m.decompose(p, q, new Vector3())
  return { translation: p.toArray(), rotation: q.normalize().toArray() }
}
export function preset(id: PresetId): Layout {
  const links: Link[] = [{
    host: id === 'inline' ? 'Tianhe/forward' : 'Tianhe/wentianSide',
    guest: 'Wentian/dock', twistDeg: id === 'inline' ? -90 : 0,
  }]
  if (id === 'tee') links.push({ host: 'Tianhe/mengtianSide', guest: 'Mengtian/dock', twistDeg: 0 })
  return { schemaVersion: 1, presetId: id, present: id === 'tee' ? [...moduleIds] : ['Tianhe', 'Wentian'],
    roots: { Tianhe: pose(new Matrix4()) }, links }
}
function other(link: Link, id: ModuleId) {
  if (owner(link.host) === id) return owner(link.guest)
  if (owner(link.guest) === id) return owner(link.host)
  return null
}
export function component(layout: Layout, id: ModuleId) {
  const found = new Set<ModuleId>([id])
  for (const current of found) for (const link of layout.links) {
    const next = other(link, current)
    if (next) found.add(next)
  }
  return found
}
export function solve(layout: Layout, frames: Frames) {
  const result = new Map<ModuleId, Matrix4>()
  for (const id of layout.present) {
    const root = layout.roots[id]
    if (root) result.set(id, matrix(root))
  }
  for (const [id, world] of result) for (const link of layout.links) {
    const next = other(link, id)
    if (!next || result.has(next)) continue
    const relative = frames[link.host].clone()
      .multiply(new Matrix4().makeRotationZ(link.twistDeg * Math.PI / 180))
      .multiply(flip).multiply(frames[link.guest].clone().invert())
    result.set(next, world.clone().multiply(owner(link.host) === id ? relative : relative.invert()))
  }
  if (result.size !== layout.present.length) throw new Error('舱段缺少定位根')
  return result
}
export function detach(layout: Layout, port: Port, frames: Frames): Layout {
  const edge = layout.links.find(l => l.host === port || l.guest === port)
  if (!edge) throw new Error('端口已经空闲')
  const world = solve(layout, frames)
  const next: Layout = { ...layout, presetId:null, roots:{...layout.roots}, links:layout.links.filter(l=>l!==edge) }
  for (const end of [edge.host, edge.guest]) {
    const id = owner(end)
    if (![...component(next,id)].some(n=>next.roots[n])) next.roots[id] = pose(world.get(id)!)
  }
  return next
}
export function connect(layout: Layout, host: Port, guest: Port, twistDeg: number): Layout {
  const moving = component(layout, owner(guest))
  if (![host,guest].every(p=>layout.present.includes(owner(p)))) throw new Error('请先取出舱段')
  if (moving.has(owner(host))) throw new Error('两个端口属于同一组合')
  for (const p of [host,guest]) {
    const occupied = layout.links.find(l=>l.host===p || l.guest===p)
    if (occupied) throw new Error(portNames[p]+'已由'+names[owner(occupied.host===p?occupied.guest:occupied.host)]+'占用')
  }
  if (!Number.isFinite(twistDeg)) throw new Error('旋转角度无效')
  const roots = {...layout.roots}
  const mobile = moving.has('Tianhe') ? component(layout,owner(host)) : moving
  for (const id of mobile) delete roots[id]
  return {...layout, presetId:null, roots, links:[...layout.links,{host,guest,twistDeg}]}
}
export function anchorFrames(nodes: Record<'Port_Forward'|'Port_WentianSide'|'Port_MengtianSide', Matrix4>): Frames {
  return {
    'Tianhe/forward':nodes.Port_Forward, 'Tianhe/wentianSide':nodes.Port_WentianSide,
    'Tianhe/mengtianSide':nodes.Port_MengtianSide,
    'Wentian/dock':new Matrix4().makeRotationY(Math.PI/2), 'Mengtian/dock':new Matrix4().makeRotationY(-Math.PI/2),
  }
}
