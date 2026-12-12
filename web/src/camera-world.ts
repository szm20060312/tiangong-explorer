import { Box3, Matrix4, Mesh, Object3D, Quaternion, Vector3, type PerspectiveCamera } from 'three'
import data from './camera-proxies.json' with {type:'json'}
import { type ModuleId } from './layout.ts'
import {extraCamera,isExtra} from './catalog.ts'
import { foldDelta } from './mechanism.ts'

export type View = {eye:Vector3; aim:Vector3}
export type Subject = readonly string[]|null
const axes=['x','y','z'] as const
const unit=()=>new Vector3(1,1,1)
const up=new Vector3(0,1,0)
export const eyeRadius=(c:PerspectiveCamera)=>{
  const h=c.near*Math.tan(c.getEffectiveFOV()*Math.PI/360)
  return Math.hypot(c.near,h,h*c.aspect)+.045
}
const vector=(v:number[],i=0)=>new Vector3().fromArray(v,i).multiplyScalar(.001)
type Proxy={boxes:number[][];points:number[]}

// Local boxes stay aligned to their actual part, even when the wing tilts or
// a disconnected assembly is rolled. No high-poly raycasts in the render loop.
class Part {
  node:Object3D
  id:string|null
  wing:boolean
  bounds=new Box3()
  matrix=new Matrix4()
  inverse=new Matrix4()
  oldInverse=new Matrix4()
  scale=unit()
  boxes:Box3[]
  old:Box3[]
  raw:Box3[]
  marks:Vector3[]=[]
  points:Vector3[]
  radius=0
  fold=0
  changed=false
  constructor(node:Object3D,id:string|null,wing:boolean,proxy?:Proxy){
    this.node=node;this.id=id;this.wing=wing
    if(proxy){
      this.raw=proxy.boxes.map(r=>new Box3(vector(r),vector(r,3)))
      for(let i=0;i<proxy.points.length;i+=3)this.marks.push(vector(proxy.points,i))
    }else{
      const g=(node as Mesh).geometry
      if(!g.boundingBox)g.computeBoundingBox()
      this.raw=[g.boundingBox!.clone()]
    }
    this.boxes=this.raw.map(b=>b.clone())
    this.old=this.raw.map(b=>b.clone())
    this.points=this.marks.map(v=>v.clone())
  }
  update(radius:number,continuous:boolean){
    this.node.updateWorldMatrix(true,false)
    const m=this.node.matrixWorld
    const fold=this.node.userData.fold??0
    this.changed=false
    if(this.radius===radius && this.matrix.equals(m) && this.fold===fold)return
    this.changed=continuous&&!!this.radius
    this.oldInverse.copy(this.inverse)
    this.matrix.copy(m)
    this.inverse.copy(m).invert()
    this.scale.setFromMatrixScale(m)
    const pad=unit().multiplyScalar(radius).divide(this.scale)
    const shape=(p:Vector3)=>{if(fold)p.y+=fold*foldDelta(p.y);return p}
    this.bounds.makeEmpty()
    const tmp=new Box3()
    this.boxes.forEach((b,i)=>{
      this.old[i].copy(b)
      b.copy(this.raw[i])
      shape(b.min);shape(b.max)
      this.bounds.union(tmp.copy(b).applyMatrix4(m))
      b.expandByVector(pad)
    })
    this.points.forEach((p,i)=>shape(p.copy(this.marks[i])).applyMatrix4(m))
    this.fold=fold;this.radius=radius
  }
}

// First entry through any of six faces, including a face advancing into a
// stationary eye. Distances to each plane are linear in local segment time.
function hit(a:Vector3,b:Vector3,old:Box3,box:Box3,normal:Vector3) {
  let lo=0,hi=1
  for(const k of axes)for(const sign of [-1,1]){
    const face=sign<0?'min':'max'
    const x=sign*(a[k]-old[face][k]),y=sign*(b[k]-box[face][k])
    if(x>=0 && y>=0)return Infinity
    if(x>=0 && y<x && x/(x-y)>=lo){
      lo=x/(x-y)
      normal.set(0,0,0)[k]=sign
    }else if(y>=0 && y>x)hi=Math.min(hi,x/(x-y))
    if(lo>hi)return Infinity
  }
  return lo
}

export class CameraWorld {
  private cache=new WeakMap<Object3D,Part>()
  private parts:Part[]=[]
  private hardware?:Object3D
  private wings=new WeakMap<Object3D,Object3D>()
  private socketMeshes=new WeakMap<Object3D,Mesh[]>()
  update(groups:Record<string,Object3D>,station:Object3D,radius:number,continuous=true){
    const previous=this.parts
    this.parts=[]
    const add=(node:Object3D,id:string|null,wing=false,proxy?:Proxy)=>{
      if(!this.cache.has(node))this.cache.set(node,new Part(node,id,wing,proxy))
      const part=this.cache.get(node)!
      part.update(radius,continuous&&previous.includes(part))
      this.parts.push(part)
    }
    for(const [id,node] of Object.entries(groups)){
      if(!node.visible)continue
      const key=node.userData.model??id
      const template=isExtra(key)?extraCamera[key]:data[key as ModuleId]
      add(node,id,false,template.body)
      const wing=this.wings.get(node)??node.getObjectByName(template.arrays)
      if(wing){this.wings.set(node,wing);add(wing,id,true,template.wing)}
      let collars=this.socketMeshes.get(node)
      if(!collars){
        collars=[]
        node.traverse(m=>{if(m instanceof Mesh && (m.name==='CaptureFace'||m.name==='SocketBase'))collars!.push(m)})
        this.socketMeshes.set(node,collars)
      }
      for(const m of collars)add(m,id)
    }
    this.hardware??=station.children.find(n=>n.name==='TransferHardware')
    this.hardware?.traverseVisible(mesh=>{if(mesh instanceof Mesh)add(mesh,null)})
  }
  bounds(subject:Subject,hull=false){
    const b=new Box3()
    for(const p of this.parts)if(p.id&&(!subject||subject.includes(p.id))&&(!hull||!p.wing))b.union(p.bounds)
    return b
  }
  clearance(eye:Vector3){
    let best=Infinity
    const p=new Vector3(),v=new Vector3()
    for(const part of this.parts){
      p.copy(eye).applyMatrix4(part.inverse)
      for(const box of part.boxes){
        const d=box.clampPoint(p,v).sub(p).multiply(part.scale).lengthSq()
        best=Math.min(best,d)
      }
    }
    return Math.sqrt(best)
  }
  // Exit the union, not just one slab. Try every local face normal of
  // overlapping parts and choose the shortest unobstructed correction.
  recover(eye:Vector3){
    const choices:Vector3[]=[]
    const local=new Vector3()
    for(const p of this.parts){
      local.copy(eye).applyMatrix4(p.inverse)
      if(!p.boxes.some(b=>b.containsPoint(local)))continue
      for(let i=0;i<3;i++){
        const axis=new Vector3().setFromMatrixColumn(p.matrix,i).normalize()
        choices.push(axis,axis.clone().negate())
      }
    }
    let best=Infinity,result=eye
    for(const dir of choices){
      const next=eye.clone(),v=new Vector3()
      let distance=0
      while(distance<best){
        let exit=0
        for(const p of this.parts){
          local.copy(next).applyMatrix4(p.inverse)
          v.copy(next).add(dir).applyMatrix4(p.inverse).sub(local)
          for(const b of p.boxes){
            if(!b.containsPoint(local))continue
            let first=Infinity
            for(const k of axes)if(Math.abs(v[k])>1e-10)
              first=Math.min(first,((v[k]>0?b.max:b.min)[k]-local[k])/v[k])
            exit=Math.max(exit,first+.002)
          }
        }
        if(!exit){best=distance;result=next;break}
        distance+=exit
        next.addScaledVector(dir,exit)
      }
    }
    return result
  }
  sweep(from:Vector3,to:Vector3,moving=false){
    const a=new Vector3(),b=new Vector3(),n=new Vector3()
    let time=1
    const normal=new Vector3(),eye=to.clone()
    for(const p of this.parts){
      if(moving&&!p.changed)continue
      a.copy(from).applyMatrix4(moving?p.oldInverse:p.inverse)
      b.copy(to).applyMatrix4(p.inverse)
      for(let i=0;i<p.boxes.length;i++){
        const box=p.boxes[i],old=moving?p.old[i]:box
        n.set(0,0,0)
        const u=hit(a,b,old,box,n)
        if(u>=time || !n.lengthSq())continue
        time=u
        normal.copy(n).transformDirection(p.matrix)
        eye.copy(a).lerp(b,u)
        // Carry the hit to the current surface even if a thin panel
        // moved entirely past the old eye between two frames.
        for(const k of axes)if(n[k])eye[k]=(n[k]>0?box.max:box.min)[k]
        eye.applyMatrix4(p.matrix).addScaledVector(normal,.001)
      }
    }
    return {time,eye,normal}
  }
  // When following a single module, an in-frame point behind another hull
  // doesn't count. Check world bounds first; only nearby occluders need
  // the more expensive module-local test.
  unobscured(eye:Vector3,point:Vector3,id:string){
    const n=new Vector3()
    for(const p of this.parts){
      if(p.id===id||hit(eye,point,p.bounds,p.bounds,n)===Infinity)continue
      const a=eye.clone().applyMatrix4(p.inverse),b=point.clone().applyMatrix4(p.inverse)
      if(p.boxes.some(box=>hit(a,b,box,box,n)<1))return false
    }
    return true
  }
  visible(view:View,camera:PerspectiveCamera,subject:Subject){
    const f=view.aim.clone().sub(view.eye).normalize()
    const right=f.clone().cross(up).normalize()
    const vertical=right.clone().cross(f)
    const tan=.9*Math.tan(camera.getEffectiveFOV()*Math.PI/360)
    const v=new Vector3()
    for(const p of this.parts){
      if(!p.id || subject&&!subject.includes(p.id))continue
      for(const mark of p.points){
        v.subVectors(mark,view.eye)
        const z=v.dot(f)
        if(z>camera.near && z<camera.far && Math.abs(v.dot(right))<=z*tan*camera.aspect &&
          Math.abs(v.dot(vertical))<=z*tan &&
          (subject?.length!==1 || this.unobscured(view.eye,mark,p.id)))return true
      }
    }
    return false
  }
  nearestMark(view:View,subject:Subject){
    const forward=view.aim.clone().sub(view.eye).normalize(),v=new Vector3()
    let best=-Infinity,aim=view.aim
    for(const p of this.parts){
      if(!p.id || subject&&!subject.includes(p.id))continue
      for(const mark of p.points){
        const score=v.subVectors(mark,view.eye).normalize().dot(forward)
        if(score>best && (subject?.length!==1 || this.unobscured(view.eye,mark,p.id))){
          best=score;aim=mark
        }
      }
    }
    return aim.clone()
  }
}

export function distanceLimit(box:Box3,camera:PerspectiveCamera){
  const radius=box.getSize(new Vector3()).length()/2
  const tan=Math.tan(camera.getEffectiveFOV()*Math.PI/360)*Math.min(1,camera.aspect)
  return Math.min(Math.max(12,2.2*radius/tan),camera.far*.8)
}

const mix=(a:View,b:View,t:number):View=>({
  eye:a.eye.clone().lerp(b.eye,t),aim:a.aim.clone().lerp(b.aim,t),
})
export function shift(view:View,offset:Vector3):View{
  return {eye:view.eye.clone().add(offset),aim:view.aim.clone().add(offset)}
}

// Keep the intended viewing direction while sliding sideways. For pure
// dolly, keep the orbit pivot fixed and stop at the first surface.
export function constrain(world:CameraWorld,camera:PerspectiveCamera,subject:Subject,from:View,to:View){
  const bounds=world.bounds(subject),center=bounds.getCenter(new Vector3())
  const limit=distanceLimit(bounds,camera)
  function valid(v:View){
    return v.eye.distanceTo(v.aim)>=.075 && v.eye.distanceTo(center)<=limit &&
      world.visible(v,camera,subject)
  }
  function segment(a:View,b:View):View {
    const h=world.sweep(a.eye,b.eye)
    if(h.time<1){
      const u=Math.max(0,h.time-.001/Math.max(.001,a.eye.distanceTo(b.eye)))
      b=mix(a,b,u)
    }
    if(valid(b))return b
    let lo=0,hi=1
    for(let i=0;i<14;i++){
      const mid=(lo+hi)/2
      if(valid(mix(a,b,mid)))lo=mid
      else hi=mid
    }
    return mix(a,b,lo)
  }
  const start=from.eye.clone().sub(from.aim),end=to.eye.clone().sub(to.aim)
  const angle=start.angleTo(end)
  if(angle>.035){
    // Sweep short orbit chords instead of taking a shortcut across the hub.
    const count=Math.ceil(angle/.035),r=start.length(),d=end.length()
    const rot=new Quaternion().setFromUnitVectors(start.normalize(),end.normalize())
    let v=from
    for(let i=1;i<=count;i++){
      const t=i/count,aim=from.aim.clone().lerp(to.aim,t)
      const eye=start.clone().applyQuaternion(new Quaternion().slerp(rot,t)).multiplyScalar(r+(d-r)*t).add(aim)
      const next=segment(v,{eye,aim})
      if(next.eye.distanceToSquared(eye)>1e-8)return next
      v=next
    }
    return to
  }
  let result=segment(from,to)
  if(result===to || from.aim.distanceToSquared(to.aim)<1e-12)return result
  const collision=world.sweep(result.eye,to.eye)
  const remaining=to.eye.clone().sub(result.eye)
  if(collision.time<1){
    remaining.projectOnPlane(collision.normal)
    return segment(result,shift(result,remaining))
  }
  // At the view boundary keep the unblocked screen-space component.
  const f=from.aim.clone().sub(from.eye).normalize(),x=f.clone().cross(up).normalize()
  for(const axis of [x,x.clone().cross(f),f]){
    const d=axis.dot(remaining)
    if(Math.abs(d)<1e-7)continue
    result=segment(result,shift(result,axis.clone().multiplyScalar(d)))
  }
  return result
}
