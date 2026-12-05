import { BufferGeometry, Group, Mesh, Vector3, type Matrix4, type Object3D } from 'three'
import { owner, type Layout, type ModuleId, type Port } from './layout.ts'
import { ease, type Step } from './transition.ts'

// Azimuth of one original guide tip, measured in each port's own XY plane.
// The other two tips repeat at 120 degrees. The core rings stay fixed.
const tip:Record<Port,number>={
  'Tianhe/forward':90,'Tianhe/wentianSide':90,'Tianhe/mengtianSide':90,'Tianhe/nadir':90,'Tianhe/aft':-90,
  'Wentian/dock':0,'Mengtian/dock':60,'Shenzhou14/dock':90,'Shenzhou15/dock':90,'Tianzhou5/dock':-90,
}
const guideMaterial={
  Wentian:'metal_silver.002',Mengtian:'metal_silver.001',Shenzhou14:'metal_silver.003',
  Shenzhou15:'metal_silver.003',Tianzhou5:'Material.003',
}
const rotorName='DockGuideRotor'

// The original GLBs batch the insert and unrelated hull fittings by material.
// Split the actual connected insert (including its roots), preserving every
// triangle, normal and material. Weld coincident seam vertices for the search only.
function splitInsert(mesh:Mesh,toPort:Matrix4){
  const geo=mesh.geometry,position=geo.getAttribute('position'),index=geo.index
  if(!index)return
  const p=new Vector3(),seeds:number[]=[],parent=Int32Array.from({length:position.count},(_,i)=>i)
  function root(i:number){
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
    return i
  }
  const seam=new Map<string,number>()
  for(let i=0;i<position.count;i++){
    p.fromBufferAttribute(position,i).applyMatrix4(toPort)
    const r=Math.hypot(p.x,p.y)
    if(p.z<-.4 || p.z>.32 || r>.72)continue
    if(p.z>.04 && r<.50)seeds.push(i)
    const key=[p.x,p.y,p.z].map(v=>Math.round(v*1e5)).join(',')
    const j=seam.get(key)
    if(j===undefined)seam.set(key,i)
    else parent[root(i)]=root(j)
  }
  if(!seeds.length)return
  const indices=index.array
  for(let i=0;i<indices.length;i+=3){
    const a=root(indices[i])
    parent[root(indices[i+1])]=a
    parent[root(indices[i+2])]=a
  }
  const islands=new Set(seeds.map(root)),hull:number[]=[],insert:number[]=[]
  for(let i=0;i<indices.length;i+=3){
    const output=islands.has(root(indices[i]))?insert:hull
    output.push(indices[i],indices[i+1],indices[i+2])
  }
  const moving=new BufferGeometry()
  for(const [name,attr] of Object.entries(geo.attributes))moving.setAttribute(name,attr)
  moving.setIndex(insert)
  geo.setIndex(hull)
  const part=new Mesh(moving,mesh.material)
  part.matrixAutoUpdate=false
  part.matrix.copy(toPort)
  return part
}

export function installDockGuides(module:Object3D,id:Exclude<ModuleId,'Tianhe'>,port:Matrix4){
  const mount=new Group(),rotor=new Group()
  port.decompose(mount.position,mount.quaternion,mount.scale)
  mount.add(rotor)
  rotor.name=rotorName
  module.updateWorldMatrix(true,true)
  const local=port.clone().invert().multiply(module.matrixWorld.clone().invert())
  module.traverse(mesh=>{
    if(!(mesh instanceof Mesh) || mesh.material.name!==guideMaterial[id])return
    const part=splitInsert(mesh,local.clone().multiply(mesh.matrixWorld))
    if(part)rotor.add(part)
  })
  if(!rotor.children.length)throw new Error('模型缺少对接导向瓣 '+id)
  module.add(mount)
}

type Fit={roll:number;inset:number}
export function currentGuideFit(module:Object3D):Fit|undefined{
  const rotor=module.getObjectByName(rotorName)
  return rotor?{roll:rotor.rotation.z,inset:-rotor.position.z}:undefined
}
export function guideFit(layout:Layout,id:ModuleId):Fit|undefined {
  const edge=layout.links.find(l=>owner(l.host)===id || owner(l.guest)===id)
  if(!edge || id==='Tianhe')return
  const fixed=owner(edge.guest)==='Tianhe'?edge.guest:edge.host
  const moving=fixed===edge.host?edge.guest:edge.host
  if(owner(moving)!==id)return {roll:0,inset:0}
  // Facing ports mirror azimuth: a moving tip at a maps to twist + 180 - a.
  // Seat it at the midpoint between two fixed tips.
  const degrees=edge.twistDeg+180-tip[moving]-tip[fixed]-60
  // The GLBs were scaled separately. The aft socket has a shallower pocket;
  // seat the insert farther back inside its sleeve so its tips clear that floor.
  const lab=id==='Wentian'||id==='Mengtian'
  // At the nadir port, the laboratory petal flanks meet the sloped pocket
  // wall before their tips reach its floor. Include clearance for the flanks.
  const inset=fixed==='Tianhe/aft' ? (lab ? .22 : .085) : fixed==='Tianhe/nadir' && lab ? .050 : 0
  return {roll:((degrees%120+120)%120)*Math.PI/180,inset}
}

export function setGuideFit(module:Object3D,fit:Fit|undefined){
  if(!fit)return // a manually detached insert retains its last orientation
  const rotor=module.getObjectByName(rotorName)
  if(rotor){rotor.rotation.z=fit.roll;rotor.position.z=-fit.inset}
}

export function flightGuideFit(step:Step,t:number){
  const from=guideFit(step.before,step.id),to=guideFit(step.after,step.id)
  if(step.kind==='transfer' && from && to){
    const w=ease(t,.44,.48) // both ends clear during the middle of the swing
    return {roll:from.roll+(to.roll-from.roll)*w,inset:from.inset+(to.inset-from.inset)*w}
  }
  return to??from
}
