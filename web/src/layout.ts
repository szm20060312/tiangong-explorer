import { Matrix4, Quaternion, Vector3 } from 'three'

export const cabinIds = ['Tianhe','Wentian','Mengtian'] as const
export type CabinId = typeof cabinIds[number]
export const craftFiles = {
  Shenzhou14:'tiangong-shenzhou-nadir.glb', Shenzhou15:'tiangong-shenzhou-forward.glb', Tianzhou5:'tiangong-tianzhou.glb',
}
export type CraftId = keyof typeof craftFiles
export const names = { Tianhe: '天和核心舱', Wentian: '问天实验舱', Mengtian: '梦天实验舱',
  Shenzhou14:'神舟十四号', Shenzhou15:'神舟十五号', Tianzhou5:'天舟五号' }
export type ModuleId = keyof typeof names
export const moduleIds = Object.keys(names) as ModuleId[]
export type PresetId = 'inline' | 'elbow' | 'tee' | 'beforeArrival' | 'afterArrival'
export function isCraft(id:ModuleId):id is CraftId { return Object.hasOwn(craftFiles,id) }
export const snapshots:Record<PresetId,{date:string;title:string}>={
  inline:{date:'2022-07-25',title:'一字 · 主舱段'},elbow:{date:'2022-09-30',title:'L 字 · 主舱段'},
  tee:{date:'2022-11-03',title:'T 字 · 主舱段'},
  beforeArrival:{date:'2022-11-29',title:'神舟十五号对接前 · 三舱两船'},
  afterArrival:{date:'2022-11-30',title:'神舟十五号对接后 · 三舱三船'},
}
type Point = [number, number, number]
type Rotation = [number, number, number, number]
export type Pose = { translation: Point; rotation: Rotation }
export const portNames = {
  'Tianhe/forward': '前向端口', 'Tianhe/wentianSide': '问天侧停泊口',
  'Tianhe/mengtianSide': '梦天侧停泊口', 'Wentian/dock': '问天对接口', 'Mengtian/dock': '梦天对接口',
  'Tianhe/aft':'后向端口','Tianhe/nadir':'径向端口','Shenzhou14/dock':'载人船对接口',
  'Shenzhou15/dock':'载人船对接口','Tianzhou5/dock':'货运船对接口',
}
export type Port = keyof typeof portNames
const homePorts:Record<CraftId,Port>={
  Shenzhou14:'Tianhe/nadir', Tianzhou5:'Tianhe/aft', Shenzhou15:'Tianhe/forward',
}
export type CabinPort = 'Tianhe/forward'|'Tianhe/wentianSide'|'Tianhe/mengtianSide'|'Wentian/dock'|'Mengtian/dock'
export const cabinPorts:CabinPort[]=['Tianhe/forward','Tianhe/wentianSide','Tianhe/mengtianSide','Wentian/dock','Mengtian/dock']
export type Frames = Record<Port, Matrix4>
export type Link = { host: Port; guest: Port; twistDeg: number }
export type Layout = {
  schemaVersion: 1; presetId: PresetId | null; present: ModuleId[]
  roots: Partial<Record<ModuleId, Pose>>; links: Link[]
}
export function owner(port: CabinPort):CabinId
export function owner(port: Port):ModuleId
export function owner(port: Port) { return port.split('/')[0] as ModuleId }
const up = new Vector3(1, 1, 1)
const flip = new Matrix4().makeRotationY(Math.PI)
export function matrix(p: Pose) {
  return new Matrix4().compose(new Vector3(...p.translation), new Quaternion(...p.rotation).normalize(), up)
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
  const present:ModuleId[]=['Tianhe','Wentian']
  if (id !== 'inline' && id !== 'elbow') {
    present.push('Mengtian')
    links.push({ host: 'Tianhe/mengtianSide', guest: 'Mengtian/dock', twistDeg: 0 })
  }
  const visitors:CraftId[]=[]
  if (id==='beforeArrival'||id==='afterArrival') visitors.push('Shenzhou14','Tianzhou5')
  if (id==='afterArrival') visitors.push('Shenzhou15')
  for (const craft of visitors) {
    present.push(craft)
    links.push({host:homePorts[craft],guest:`${craft}/dock`,twistDeg:0})
  }
  return { schemaVersion: 1, presetId: id, present,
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
export function validateLayout(layout:Layout) {
  const active=new Set(layout.present)
  if(layout.schemaVersion!==1 || active.size!==layout.present.length || !active.has('Tianhe') ||
    layout.present.some(id=>!moduleIds.includes(id))) throw new Error('无效的出场舱段')
  const occupied=new Set<Port>()
  for(const [key,p] of Object.entries(layout.roots)) {
    if(!active.has(key as ModuleId) || !p || p.translation.length!==3 || p.rotation.length!==4 ||
      ![...p.translation,...p.rotation].every(Number.isFinite) || Math.hypot(...p.rotation)<1e-8)
      throw new Error('无效的根姿态')
  }
  for(const edge of layout.links) {
    if(!Number.isFinite(edge.twistDeg) || owner(edge.host)===owner(edge.guest)) throw new Error('无效连接')
    for(const p of [edge.host,edge.guest]) {
      if(!Object.hasOwn(portNames,p) || !active.has(owner(p)) || occupied.has(p)) throw new Error('接口缺失或重复占用')
      occupied.add(p)
    }
  }
  const seen=new Set<ModuleId>()
  for(const id of layout.present) {
    if(seen.has(id))continue
    const members=component(layout,id)
    if([...members].filter(m=>layout.roots[m]).length!==1 ||
      layout.links.filter(edge=>members.has(owner(edge.host))).length!==members.size-1) throw new Error('组合需要一个根且不能闭环')
    members.forEach(m=>seen.add(m))
  }
}
export function solve(layout: Layout, frames: Frames) {
  validateLayout(layout)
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
export function setCraftVisible(layout:Layout, craft:CraftId, visible:boolean, frames:Frames):Layout {
  if(layout.present.includes(craft)===visible) return layout
  const dock:Port=`${craft}/dock`
  if(visible) {
    const withCraft={...layout,present:[...layout.present,craft],
      roots:{...layout.roots,[craft]:pose(new Matrix4())}}
    return connect(withCraft,homePorts[craft],dock,0)
  }
  const attached=layout.links.some(edge=>edge.host===dock || edge.guest===dock)
  const free=attached ? detach(layout,dock,frames) : layout
  const roots={...free.roots}
  delete roots[craft]
  return {...free,presetId:null,present:free.present.filter(id=>id!==craft),roots}
}
export function anchorFrames(nodes: Record<'Port_Forward'|'Port_WentianSide'|'Port_MengtianSide', Matrix4>): Frames {
  const aft=new Matrix4().makeRotationX(Math.PI/2)
  return {
    'Tianhe/forward':nodes.Port_Forward, 'Tianhe/wentianSide':nodes.Port_WentianSide,
    'Tianhe/mengtianSide':nodes.Port_MengtianSide,
    'Wentian/dock':new Matrix4().makeRotationY(Math.PI/2), 'Mengtian/dock':new Matrix4().makeRotationY(-Math.PI/2),
    // Centres of the open rim loops in Part_hub and shenzhou-nadir, in their
    // respective module coordinates after the glTF node transforms (metres).
    'Tianhe/aft':aft,'Tianhe/nadir':new Matrix4().makeTranslation(.022,14.450,3.5121),
    'Shenzhou14/dock':flip.clone().setPosition(.019,.0345,-.1635),
    'Shenzhou15/dock':nodes.Port_Forward.clone().setPosition(0,0,0).multiply(flip),
    'Tianzhou5/dock':aft.clone().multiply(flip).setPosition(0,10.6,0),
  }
}
