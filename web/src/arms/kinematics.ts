import {Matrix4,Quaternion,Vector3} from 'three'
import type {Pose} from '../layout.ts'
import {position} from '../construction.ts'
import {type Obstacle} from '../clearance.ts'
import {angleLimits} from './limits.ts'
export type ArmKind='large'|'small'|'pair'
export type ArmState={kind:ArmKind;base:string;reverse:boolean;angles:number[];saved?:number[];
  loads:Record<string,Pose>;stations:Record<string,string>;grip?:{id:string;offset:Pose};fault?:number}
export type ArmFrame={tip:Matrix4;axes:Vector3[];starts:Vector3[];ends:Vector3[];links:Matrix4[]}
const V=(x:number,y:number,z:number)=>new Vector3(x,y,z)
const X=V(1,0,0),Y=V(0,1,0),Z=V(0,0,1)
export const rad=Math.PI/180
const flip=new Matrix4().makeRotationX(Math.PI)
function section(small:boolean){
  const lengths=small?[.15,.18,1.96,1.96,.25,.25,.25]:[.29,.36,4.05,4.05,.51,.47,.47]
  // The third and fourth rotary axes precede the two long links.
  return [Z,X,Y,Y,Y,X,Z].map((axis,i)=>({
    axis,length:lengths[i],limit:angleLimits[i],
    speed:(small?12:8)*rad,radius:small ? .084 : .133,small
  }))
}
export function chain(kind:ArmKind){
  return kind==='pair'?[...section(false),...section(true)]:section(kind==='small')
}
export function homeAngles(kind:ArmKind){
  const one=[0,0,70,-140,70,0,0].map(v=>v*rad)
  return kind==='pair'?[...one,...one]:one
}
export function forwardArm(kind:ArmKind,base:Matrix4,q:number[],reverse=false):ArmFrame{
  const parts=chain(kind),n=parts.length
  const axes:Vector3[]=[],links:Matrix4[]=[],starts:Vector3[]=[],ends:Vector3[]=[]
  const cursor=base.clone()
  if(reverse)cursor.multiply(flip)
  for(let k=0;k<n;k++){
    const i=reverse?n-1-k:k,joint=parts[i]
    if(reverse){
      ends[i]=position(cursor)
      cursor.multiply(new Matrix4().makeTranslation(0,0,-joint.length))
      links[i]=cursor.clone()
      starts[i]=position(cursor)
      axes[i]=joint.axis.clone().transformDirection(cursor).negate()
      cursor.multiply(new Matrix4().makeRotationAxis(joint.axis,-q[i]))
    }else{
      axes[i]=joint.axis.clone().transformDirection(cursor)
      starts[i]=position(cursor)
      cursor.multiply(new Matrix4().makeRotationAxis(joint.axis,q[i]))
      links[i]=cursor.clone()
      cursor.multiply(new Matrix4().makeTranslation(0,0,joint.length))
      ends[i]=position(cursor)
    }
  }
  if(reverse)cursor.multiply(flip)
  return {tip:cursor,axes,starts,ends,links}
}
const orientation=(m:Matrix4)=>new Quaternion().setFromRotationMatrix(m)
function rotError(goal:Matrix4,actual:Matrix4){
  const q=orientation(goal).multiply(orientation(actual).invert()).normalize()
  if(q.w<0)q.set(-q.x,-q.y,-q.z,-q.w)
  const v=V(q.x,q.y,q.z)
  return v.lengthSq()<1e-20?v:v.setLength(2*Math.atan2(v.length(),q.w))
}
// Pivoted elimination of a 6x6 damped normal matrix.
function solve6(m:number[][],rhs:number[]){
  const a=m.map((row,i)=>[...row,rhs[i]])
  for(let k=0;k<6;k++){
    let pivot=k
    for(let j=k+1;j<6;j++)if(Math.abs(a[j][k])>Math.abs(a[pivot][k]))pivot=j
    ;[a[k],a[pivot]]=[a[pivot],a[k]]
    const scale=a[k][k]
    for(let i=k;i<7;i++)a[k][i]/=scale
    for(let j=0;j<6;j++)if(j!==k){
      const c=a[j][k]
      for(let i=k;i<7;i++)a[j][i]-=c*a[k][i]
    }
  }
  return a.map(r=>r[6])
}
export function inverseArm(state:ArmState,base:Matrix4,goal:Matrix4,seed=state.angles){
  const q=seed.slice(),parts=chain(state.kind)
  if(position(base).distanceTo(position(goal))>parts.reduce((sum,j)=>sum+j.length,0)+.001)return
  let previous=Infinity,stuck=0
  for(let i=0;i<180;i++){
    const {tip,axes,starts}=forwardArm(state.kind,base,q,state.reverse)
    const p=position(tip),delta=position(goal).sub(p),turn=rotError(goal,tip)
    if(delta.length()<.001&&turn.length()<.001)return q
    const norm=delta.lengthSq()+turn.lengthSq()
    stuck=Math.abs(previous-norm)<1e-10?stuck+1:0
    if(stuck>7)return
    previous=norm
    const cols=axes.map((a,k)=>k===state.fault?[0,0,0,0,0,0]:
      [...a.clone().cross(p.clone().sub(starts[k])).toArray(),...a.toArray()])
    const damping=Math.min(.16,.014+.025*Math.sqrt(norm))
    const normal=Array.from({length:6},(_,r)=>Array.from({length:6},(_,c)=>
      cols.reduce((sum,col)=>sum+col[r]*col[c],r===c?damping*damping:0)))
    const y=solve6(normal,[...delta.toArray(),...turn.toArray()])
    const dq=cols.map(col=>col.reduce((sum,v,j)=>sum+v*y[j],0))
    const gain=Math.min(.92,.25/Math.max(1e-10,...dq.map(Math.abs)))
    q.forEach((v,j)=>{q[j]=Math.min(parts[j].limit,Math.max(-parts[j].limit,v+gain*dq[j]))})
  }
}
function segmentDistance(a:Vector3,b:Vector3,c:Vector3,d:Vector3){
  const u=b.clone().sub(a),v=d.clone().sub(c),w=a.clone().sub(c)
  const aa=u.dot(u),bb=u.dot(v),cc=v.dot(v),dd=u.dot(w),ee=v.dot(w),det=aa*cc-bb*bb
  const clamp=(x:number)=>Math.max(0,Math.min(1,x))
  let s=det<1e-13?0:clamp((bb*ee-cc*dd)/det)
  const t=clamp((s*bb+ee)/cc)
  s=clamp((t*bb-dd)/aa)
  return w.addScaledVector(u,s).addScaledVector(v,-t).length()
}
function intersects(a:Vector3,b:Vector3,r:number,obstacle:Obstacle){
  const box=obstacle.box,inv=box.rotation.clone().transpose()
  const start=a.clone().sub(box.center).applyMatrix3(inv),delta=b.clone().sub(a).applyMatrix3(inv)
  let lo=0,hi=1
  for(const k of ['x','y','z'] as const){
    const h=box.halfSize[k]+r
    if(Math.abs(delta[k])<1e-9){if(Math.abs(start[k])>h)return false;continue}
    const x=(-h-start[k])/delta[k],y=(h-start[k])/delta[k]
    lo=Math.max(lo,Math.min(x,y));hi=Math.min(hi,Math.max(x,y))
    if(lo>hi)return false
  }
  return true
}
export function armCollision(kind:ArmKind,frame:ArmFrame,obstacles:Obstacle[]){
  const parts=chain(kind),{starts:a,ends:b}=frame
  for(let i=0;i<parts.length;i++){
    const r=parts[i].radius
    for(let j=0;j<i-2;j++)if(segmentDistance(a[i],b[i],a[j],b[j])<r+parts[j].radius)
      return '关节 '+(j+1)+' 与 '+(i+1)+' 附近发生自碰撞'
    for(const obj of obstacles)if(intersects(a[i],b[i],r,obj))
      return '连杆 '+(i+1)+' 与 '+obj.name+'的'+obj.part+'相交'
  }
}
export function interpolated(a:number[],b:number[],t:number){
  return a.map((x,i)=>x+(b[i]-x)*t)
}
export function pathProblem(a:number[],b:number[],inspect:(q:number[])=>string|undefined){
  const count=Math.max(1,Math.ceil(Math.max(...a.map((v,i)=>Math.abs(v-b[i])))/(.35*rad)))
  for(let i=1;i<=count;i++){
    const issue=inspect(interpolated(a,b,i/count))
    if(issue)return issue
  }
}
export function planArm(state:ArmState,base:Matrix4,goal:Matrix4,inspect:(q:number[])=>string|undefined){
  let reason='末端姿态不可达，请调整方向或切换基座'
  const seeds=[state.angles,homeAngles(state.kind)]
  for(const az of [0,90,-90,170,-170])for(const bend of [1,-1]){
    const q=homeAngles(state.kind)
    q[0]=az*rad;q[2]=bend*54*rad;q[3]=-bend*110*rad;q[4]=bend*54*rad;q[1]=bend*12*rad
    if(state.fault!==undefined)q[state.fault]=state.angles[state.fault]
    seeds.push(q)
  }
  const reachable=new Map<number[],boolean>()
  const entry=(via:number[])=>{
    if(!reachable.has(via))reachable.set(via,!inspect(via)&&!pathProblem(state.angles,via,inspect))
    return reachable.get(via)
  }
  for(const seed of seeds){
    if(state.fault!==undefined)seed[state.fault]=state.angles[state.fault]
    const q=inverseArm(state,base,goal,seed)
    if(!q)continue
    const end=inspect(q)
    if(end){reason=end;continue}
    const issue=pathProblem(state.angles,q,inspect)
    if(!issue)return [q]
    reason=issue
    for(const via of seeds.slice(1)){
      if(entry(via)&&!pathProblem(via,q,inspect))return [via,q]
    }
  }
  throw Error(reason)
}
export function faceFixture(anchor:Matrix4,distance=0){
  return anchor.clone().multiply(new Matrix4().makeTranslation(0,0,distance)).multiply(flip)
}
