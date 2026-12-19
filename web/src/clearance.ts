import {Matrix3,Matrix4,Quaternion,Vector3} from 'three'
import {OBB} from 'three/addons/math/OBB.js'
import {placedBoxes} from './collision.ts'
import type {ModuleInstance,LayoutV2} from './workspace.ts'
import {matrix} from './layout.ts'
import {hasWings,isExtra} from './catalog.ts'

export type Obstacle={id:string;name:string;part:string;box:OBB;port?:string}
export class Interference extends Error{
  regions:Obstacle[]
  fraction?:number
  constructor(a:Obstacle,b:Obstacle,fraction?:number){
    const place=(x:Obstacle)=>x.name+'的'+x.part
    super((fraction===undefined?'目标位置':'移动路径 '+Math.round(fraction*100)+'%')+
      ' · '+place(a)+' 与 '+place(b)+'相交')
    this.regions=[a,b]
    this.fraction=fraction
  }
}
export function obstacles(item:ModuleInstance,world:Matrix4){
  const boxes=placedBoxes(item.model,world,item.wingTilt?new Matrix4().makeRotationX(item.wingTilt*Math.PI/180):undefined)
  const firstWing=!hasWings(item.model)?boxes.length:item.model==='Tianhe'?12:boxes.length-2
  if(isExtra(item.model)&&item.deployed===false){
    const local=world.clone().invert()
    for(const wing of boxes.slice(firstWing)){
      wing.center.applyMatrix4(local)
      wing.center.x*=.21
      wing.center.applyMatrix4(world)
      wing.halfSize.x*=.21
    }
  }
  function region(box:OBB,part:string,port?:string):Obstacle{return {box,part,id:item.id,name:item.name,port}}
  const hull=boxes.map((b,i)=>region(b,i===firstWing?'太阳翼 A':i===firstWing+1?'太阳翼 B':'舱体第 '+(i+1)+' 段'))
  const ports=item.ports.map(p=>{
    const transform=world.clone().multiply(matrix(p.local))
    const box=new OBB(new Vector3(),new Vector3(.87,.87,.33),new Matrix3()).applyMatrix4(transform)
    box.center.set(0,0,-.335).applyMatrix4(transform)
    const part=region(box,p.name,item.id+'/'+p.id)
    for(let i=firstWing;i<Math.min(firstWing+2,boxes.length);i++){
      if(box.intersectsOBB(boxes[i],1e-9))throw new Interference(part,hull[i])
    }
    const seat=new Vector3(0,0,-.54).applyMatrix4(transform)
    const closest=new Vector3()
    if(!boxes.some((volume,i)=>i!==firstWing&&i!==firstWing+1&&volume.clampPoint(seat,closest).distanceTo(seat)<.42))
      throw Error(item.name+'的接口未贴合舱体，请在舱壁重新选点')
    return part
  })
  for(let i=0;i<ports.length;i++)for(let j=0;j<i;j++)
    if(ports[i].box.intersectsOBB(ports[j].box,1e-9))throw new Interference(ports[i],ports[j])
  return [...hull,...ports]
}

export function checkClearance(state:LayoutV2,poses:Map<string,Matrix4>){
  const bodies=state.instances.map(item=>obstacles(item,poses.get(item.id)!))
  for(let i=0;i<bodies.length;i++)for(let j=0;j<i;j++){
    for(const a of bodies[i])for(const b of bodies[j])
      if(a.box.intersectsOBB(b.box,1e-9))throw new Interference(a,b)
  }
}

function axes(b:OBB){
  const vectors=[new Vector3(),new Vector3(),new Vector3()]
  b.rotation.extractBasis(vectors[0],vectors[1],vectors[2])
  return vectors
}
function radius(box:OBB,basis:Vector3[],axis:Vector3){
  return basis.reduce((sum,v,i)=>sum+Math.abs(v.dot(axis))*box.halfSize.getComponent(i),0)
}
// Continuous separating-axis intervals. Translation cannot tunnel through
// a solar blanket even when the pointer jumps across the entire station.
function sweep(a:OBB,b:OBB,delta:Vector3,pad:number){
  const left=axes(a),right=axes(b),gap=b.center.clone().sub(a.center)
  let lo=0,hi=1
  for(const n of [...left,...right,...left.flatMap(u=>right.map(v=>new Vector3().crossVectors(u,v)))]){
    if(n.lengthSq()<1e-18)continue
    n.normalize()
    const r=radius(a,left,n)+radius(b,right,n)+pad
    const d=gap.dot(n),v=delta.dot(n)
    if(Math.abs(v)<1e-12){
      if(Math.abs(d)>r)return
      continue
    }
    const x=(d-r)/v,y=(d+r)/v
    lo=Math.max(lo,Math.min(x,y));hi=Math.min(hi,Math.max(x,y))
    if(hi<lo)return
  }
  return lo
}
function turned(b:OBB,pivot:Vector3,q:Quaternion,offset:Vector3){
  const next=b.clone()
  next.center.sub(pivot).applyQuaternion(q).add(pivot).add(offset)
  next.rotation.premultiply(new Matrix3().setFromMatrix4(new Matrix4().makeRotationFromQuaternion(q)))
  return next
}
// All moving roots undergo one rigid displacement about the active handle.
// Bound curved paths by enclosing each rotation interval in a swept box.
// Subdivide potential contacts until the conservative envelope is < 0.1 mm.
export function checkPath(state:LayoutV2,poses:Map<string,Matrix4>,ids:Set<string>,
  pivot:Vector3,shift:Vector3,rotation:Quaternion){
  const moving:Obstacle[]=[],fixed:Obstacle[]=[]
  for(const item of state.instances)(ids.has(item.id)?moving:fixed).push(...obstacles(item,poses.get(item.id)!))
  if(!fixed.length)return
  const identity=new Quaternion(),angle=identity.angleTo(rotation)
  if(angle<1e-12&&shift.lengthSq()<1e-18)return
  let earliest=Infinity,hit:Interference|undefined
  for(const item of moving){
    const reach=item.box.center.distanceTo(pivot)+item.box.halfSize.length()
    const fullMotion=2*reach*Math.sin(angle/2)+shift.length()
    for(const block of fixed){
      if(item.box.center.distanceTo(block.box.center)>item.box.halfSize.length()+block.box.halfSize.length()+fullMotion)continue
      function visit(t0:number,t1:number,depth:number):boolean{
        if(t0>=earliest)return false
        const tm=(t0+t1)/2
        const spin=identity.clone().slerp(rotation,tm)
        const boundary=turned(item.box,pivot,spin,shift.clone().multiplyScalar(t0))
        const pad=2*reach*Math.sin(angle*(t1-t0)/4)
        const fraction=sweep(boundary,block.box,shift.clone().multiplyScalar(t1-t0),pad)
        if(fraction===undefined)return false
        if(pad>.0001&&depth<22)return visit(t0,tm,depth+1)||visit(tm,t1,depth+1)
        const t=t0+fraction*(t1-t0)
        if(t<earliest){
          earliest=t
          const box=turned(item.box,pivot,identity.clone().slerp(rotation,t),shift.clone().multiplyScalar(t))
          hit=new Interference({...item,box},block,t)
        }
        return true
      }
      visit(0,1,0)
    }
  }
  if(hit)throw hit
}
