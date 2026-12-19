import {Matrix4,Vector3} from 'three'
import raw from './models.json' with {type:'json'}
import {isCraft,moduleIds,type ModuleId} from './layout.ts'

export type ExtensionId=keyof typeof raw
export type ModelId=ModuleId|ExtensionId
export const extraIds=Object.keys(raw) as ExtensionId[]
export const modelIds:ModelId[]=[...moduleIds,...extraIds]
export const isExtra=(id:string):id is ExtensionId=>Object.hasOwn(raw,id)
export const hasWings=(id:ModelId)=>!isExtra(id)||raw[id].span>0
export const isVehicle=(id:ModelId)=>isExtra(id)?['optics','capsule'].includes(raw[id].shape):isCraft(id)
export const catalog=raw
export function extraFrame(model:ExtensionId,id:string){
  const p=raw[model].ports.find(p=>p.id===id)
  if(!p)throw Error('型号未提供该端口')
  const z=new Vector3().fromArray(p.axis).normalize(),y=new Vector3().fromArray(p.up)
  const x=y.clone().cross(z).normalize()
  y.crossVectors(z,x)
  return new Matrix4().makeBasis(x,y,z).setPosition(new Vector3().fromArray(p.at))
}
export function extraVolumes(model:ExtensionId){
  const {radius,length,hinge,chord,span,shape,ports}=raw[model]
  if(shape==='node'){
    // Cubic pressure vessel with six collars. Stop just short of each mating plane.
    const width=2*(radius+.06) // Raised bolts and the grapple cap extend beyond the shell.
    const hull=[0,length/2,0,width,width,width]
    return [hull,...ports.map(p=>{
      const axis=new Vector3().fromArray(p.axis), point=new Vector3().fromArray(p.at)
      const depth=point.distanceTo(new Vector3(0,length/2,0))-radius+.21
      const center=point.addScaledVector(axis,-depth/2-.02)
      return [...center.toArray(),...p.axis.map(n=>n?depth:2.32)]
    })]
  }
  const r=radius+(shape==='power' ? .29 : shape==='store' ? .36 : .11)
  const outlet=ports.some(p=>p.id==='end')
  const boxes=[[0,.6,0,2.02,1.16,2.02],[0,1.02,0,r*1.85,.46,r*1.85]]
  const depth=length-(outlet?2.32:1.16)
  boxes.push([0,1.16+depth/2,0,2*r,depth,2*r])
  if(outlet)boxes.push([0,length-.6,0,2.1,1.15,2.1])
  for(const p of ports)if(p.axis[1]===0){
    const center=new Vector3().fromArray(p.at).addScaledVector(new Vector3().fromArray(p.axis),-.47)
    boxes.push([...center.toArray(),p.axis[0] ? .89 : 1.8,1.8,p.axis[2] ? .89 : 1.8])
  }
  for(const s of [-1,1])boxes.push([s*(span+radius)/2,hinge,0,span-radius+.1,chord+.19,.29])
  return boxes
}
function proxy(rows:number[][]){
  const points:number[]=[]
  const boxes=rows.map(row=>{
    const lo=row.slice(0,3).map((n,i)=>Math.floor(1000*(n-row[i+3]/2)))
    const hi=row.slice(0,3).map((n,i)=>Math.ceil(1000*(n+row[i+3]/2)))
    for(let i=0;i<8;i++)for(let k=0;k<3;k++)points.push(i&(1<<k)?hi[k]:lo[k])
    for(let k=0;k<3;k++)for(const side of [lo,hi])points.push(...row.slice(0,3).map((n,j)=>j===k?side[k]:Math.round(1000*n)))
    return [...lo,...hi]
  })
  return {boxes,points}
}
export const extraCamera=Object.fromEntries(extraIds.map(id=>{
  const rows=extraVolumes(id)
  const n=hasWings(id)?rows.length-2:rows.length
  return [id,{arrays:'Wings',body:proxy(rows.slice(0,n)),wing:proxy(rows.slice(n))}]
}))
