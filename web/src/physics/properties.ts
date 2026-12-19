import {Box3,Matrix3,Matrix4,Vector3} from 'three'
import {catalog,isExtra,type ModelId} from '../catalog.ts'
import {obstacles} from '../clearance.ts'
import {portList,type LayoutV2} from '../workspace.ts'

export type ParameterSource={grade:'A'|'B'|'C'|'D';value:number;unit:string;source:string;date:string;appliesTo:string;uncertainty:string}
export type PhysicalProperties={dryMass:number;propellant:number;volume:number;solarArea:number;
  baseLoad:number;capacityKWh:number;radius:number;length:number;axis:number[];efficiency:number;cd:number;isp:number;
  activeFraction:number;chargeEfficiency:number;dischargeEfficiency:number;recovery:number;thermalCapacity:number;
  oxygenPerDay:number;carbonPerDay:number;waterPerDay:number;foodPerDay:number;vaporPerDay:number;crewHeat:number;
  oxygenProduction:number;carbonRemoval:number;condensation:number;panelFlux:number;cmgLimit:number;cmgTorque:number}
export type MassState={mass:number;center:Vector3;inertia:Matrix3}
const coreProfiles={
  Tianhe:[20500,1250,98,134,6350,102,2.1,16.6,0,1,0],
  Wentian:[22000,280,85,276,5800,125,2.1,17.9,-1,0,0],
  Mengtian:[22100,260,78,276,6100,125,2.1,17.88,1,0,0],
  Shenzhou14:[6880,860,12,24,1030,9,1.4,9,0,0,1],
  Shenzhou15:[6880,860,12,24,1030,9,1.4,9,0,1,0],
  Tianzhou5:[6550,1500,21,44,1480,22,1.67,10,0,-1,0]
}
export function properties(id:ModelId):PhysicalProperties{
  const shared={cd:2.2,efficiency:.27,isp:295,activeFraction:['Wentian','Mengtian'].includes(id)?110/138:.8,
    chargeEfficiency:.92,dischargeEfficiency:.94,recovery:.87,thermalCapacity:620,
    oxygenPerDay:.84,carbonPerDay:1,waterPerDay:3.5,foodPerDay:.78,vaporPerDay:2.28,crewHeat:136.7,
    oxygenProduction:4,carbonRemoval:5,condensation:13,panelFlux:1361,cmgLimit:5400,cmgTorque:160}
  if(isExtra(id)){
    const {radius,length,parameters}=catalog[id]
    return {...parameters,radius,length,axis:[0,1,0],...shared}
  }
  const [dryMass,propellant,volume,solarArea,baseLoad,capacityKWh,radius,length,...axis]=coreProfiles[id]
  return {dryMass,propellant,volume,solarArea,baseLoad,capacityKWh,radius,length,axis,...shared}
}
export const units={dryMass:'kg',propellant:'kg',volume:'m³',solarArea:'m²',baseLoad:'W',capacityKWh:'kWh',radius:'m',length:'m',efficiency:'1',cd:'1',isp:'s',
  activeFraction:'1',chargeEfficiency:'1',dischargeEfficiency:'1',recovery:'1',thermalCapacity:'J/(kg·K)',
  oxygenPerDay:'kg/人/天',carbonPerDay:'kg/人/天',waterPerDay:'kg/人/天',foodPerDay:'kg/人/天',vaporPerDay:'kg/人/天',crewHeat:'W/人',
  oxygenProduction:'kg/天',carbonRemoval:'kg/天',condensation:'kg/天',panelFlux:'W/m²',cmgLimit:'N·m·s',cmgTorque:'N·m'}
export type ParameterKey=keyof typeof units
const documented:Partial<Record<ModelId,string>>={
  Tianhe:'https://www.cmse.gov.cn/xwzx/zhxw/202105/t20210507_47814.html',
  Wentian:'https://www.cmse.gov.cn/xwzx/202207/t20220729_50472.html',
  Mengtian:'https://www.cmse.gov.cn/fxrw/mengtian/mtjj/202211/t20221106_51275.html'
}
export function parameter(id:ModelId,key:ParameterKey,override?:number):ParameterSource{
  const p=properties(id)
  const base={value:override??p[key],unit:units[key],appliesTo:id,date:id==='Node'?'2026-12-19':'2026-12-13'}
  if(override!==undefined)return {...base,grade:'D',source:'用户输入',uncertainty:'由方案作者指定'}
  const url=documented[id]
  if(url&&key==='length')return {...base,grade:'A',source:url,uncertainty:'按公开尺寸，未提供公差'}
  if(url&&key==='radius')return {...base,grade:'B',source:url+' · 最大直径 / 2',uncertainty:'等效圆柱半径'}
  if(url&&key==='solarArea')return {...base,grade:'B',
    source:'https://www.cmse.gov.cn/xwzx/202211/t20221107_51357.html · 2 × '+(id==='Tianhe'?67:138),uncertainty:'展开面积，近似值'}
  if(key==='activeFraction'&&(id==='Wentian'||id==='Mengtian'))return {...base,grade:'B',
    source:documented.Wentian+' · 单翼有效发电面积约 110 m² / 展开面积 138 m²',
    uncertainty:'梦天采用同尺寸问天的面积比例'}
  if(['oxygenPerDay','carbonPerDay','vaporPerDay','crewHeat'].includes(key))return {...base,grade:'A',
    source:'https://ntrs.nasa.gov/api/citations/20040142383/downloads/20040142383.pdf?attachment=true#page=8',
    uncertainty:'NASA 平均代谢示例，活动强度和个体差异影响实际值'}
  if(['chargeEfficiency','dischargeEfficiency','recovery','thermalCapacity','oxygenProduction','carbonRemoval',
    'foodPerDay','waterPerDay','condensation','cmgLimit','cmgTorque','panelFlux'].includes(key))return {...base,grade:'C',
    source:'科普场景基准假设，按工程量级给定',uncertainty:'默认敏感性扫描 ±20%，无统计置信区间'}
  return {...base,grade:'C',source:isExtra(id)?'项目概念模型配置':'按公开总量与舱体尺度估计',
    uncertainty:'默认敏感性扫描 ±20%，无统计置信区间'}
}
export const zeroTensor=()=>new Matrix3().set(0,0,0,0,0,0,0,0,0)
export function addTensor(a:Matrix3,b:Matrix3){
  a.elements.forEach((_,i)=>a.elements[i]+=b.elements[i])
  return a
}
export function parallelAxis(mass:number,r:Vector3){
  const {x,y,z}=r
  return new Matrix3().set(y*y+z*z,-x*y,-x*z,-x*y,x*x+z*z,-y*z,-x*z,-y*z,x*x+y*y).multiplyScalar(mass)
}
export function lumped(properties:PhysicalProperties,transform:Matrix4,total:number):MassState{
  const p=properties,axis=new Vector3().fromArray(p.axis).transformDirection(transform)
  const center=new Vector3().setFromMatrixPosition(transform).addScaledVector(axis,p.length/2)
  const axial=total*p.radius**2/2,normal=total*(3*p.radius**2+p.length**2)/12
  // A uniform equivalent cylinder has I = I_parallel 1 + (I_transverse-I_parallel)(1-aa^T).
  const inertia=addTensor(new Matrix3().identity().multiplyScalar(axial),parallelAxis(normal-axial,axis))
  return {mass:total,center,inertia}
}
export function combineMass(parts:MassState[]):MassState{
  const mass=parts.reduce((s,p)=>s+p.mass,0)
  const center=new Vector3()
  if(!mass)return {mass,center,inertia:zeroTensor()}
  for(const p of parts)center.addScaledVector(p.center,p.mass/mass)
  const inertia=zeroTensor()
  for(const p of parts){
    addTensor(inertia,p.inertia)
    addTensor(inertia,parallelAxis(p.mass,p.center.clone().sub(center)))
  }
  return {mass,center,inertia}
}
export function assemblyStats(layout:LayoutV2,transforms:Map<string,Matrix4>){
  const bounds=new Box3()
  let ports=0
  const parts=layout.instances.map(item=>{
    const world=transforms.get(item.id)!
    ports+=portList(item).length
    for(const {box} of obstacles(item,world)){
      for(let n=0;n<8;n++){
        const p=box.halfSize.clone().multiply(new Vector3(n&1?1:-1,n&2?1:-1,n&4?1:-1))
        bounds.expandByPoint(p.applyMatrix3(box.rotation).add(box.center))
      }
    }
    const p=properties(item.model)
    return lumped(p,world,p.dryMass+p.propellant)
  })
  return {...combineMass(parts),parts,dimensions:bounds.getSize(new Vector3()),ports,free:ports-layout.links.length*2}
}
