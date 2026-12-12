import {Matrix3,Matrix4,Quaternion,Vector3} from 'three'
import {matingTransform,matrix,pose,type Frames} from '../layout.ts'
import {members,parentId,portFrame,instance,resolveLayout,join,split,type LayoutV2} from '../workspace.ts'
import {localAxes,DEG} from '../orbit/earth.ts'
import {combineMass,lumped} from './properties.ts'
import {vector,xyz,elements,type OrbitState,type Vector} from './trajectory.ts'
import {angularVelocity,bodyOf,mergeMomentum,quat,setMass,type Body} from './attitude.ts'
import {totalMass} from './resources.ts'
import type {SimulationState,BurnForecast,Guidance} from './contracts.ts'
import {mark} from './tasks.ts'
import {normal as wingNormal} from './wings.ts'

export const orientation=(b:Body)=>new Quaternion().fromArray(b.q)
const origin=(m:Matrix4)=>new Vector3().setFromMatrixPosition(m)
const rotation=(m:Matrix4)=>new Quaternion().setFromRotationMatrix(m).normalize()
const omega=(b:Body)=>angularVelocity(b).applyQuaternion(orientation(b))
export const basis=(s:OrbitState)=>localAxes(vector(s.position),vector(s.velocity))
export const coasting=(s:OrbitState)=>vector(s.position).cross(vector(s.velocity)).divideScalar(vector(s.position).lengthSq())
export function rootOf(layout:LayoutV2,id:string){
  const group=members(layout,id)
  const root=Object.keys(layout.roots).find(k=>group.has(k))
  if(!root)throw Error('找不到对应的组合体')
  return root
}
export function structure(layout:LayoutV2,frames:Frames){
  // Solve directly in each tree's root frame. Inverting a changing world
  // pose on restore needlessly perturbs the off-diagonal inertia entries.
  const roots=Object.fromEntries(Object.keys(layout.roots).map(k=>[k,pose(new Matrix4())]))
  const poses=resolveLayout({...layout,roots},frames)
  return Object.fromEntries(Object.keys(layout.roots).map(root=>{
    return [root,[...members(layout,root)].map(id=>({id,local:poses.get(id)!}))]
  }))
}
export type Structure=ReturnType<typeof structure>
export function massFor(s:SimulationState,parts:Structure[string]){
  return combineMass(parts.map(({id,local})=>lumped(s.params[id],local,totalMass(s.stores[id],s.params[id]))))
}
export function updateMass(s:SimulationState,groups:Structure){
  for(const b of Object.values(s.bodies)){
    setMass(b,massFor(s,groups[b.id]));b.angularVelocity=xyz(angularVelocity(b))
  }
}
export function initializeGroup(s:SimulationState,groups:Structure,orbit:OrbitState,id:string){
  const props=massFor(s,groups[id]),relative=matrix(s.layout.roots[id])
  const axes=basis(orbit),q=axes.clone().multiply(rotation(relative))
  const drift=coasting(orbit)
  const center=props.center.clone().applyMatrix4(relative)
  const ref=s.bodies[s.reference]
  const refCenter=ref?vector(ref.center).applyMatrix4(matrix(s.layout.roots[ref.id])):center.clone()
  const offset=center.sub(refCenter).applyQuaternion(axes)
  const initial={utc:orbit.utc,position:xyz(vector(orbit.position).add(offset)),
    velocity:xyz(vector(orbit.velocity).add(drift.clone().cross(offset)))}
  s.bodies[id]=bodyOf(id,initial,props,q,drift.applyQuaternion(q.clone().invert()),'nadir')
}
export function renderPoses(s:SimulationState){
  const ref=s.bodies[s.reference]
  if(!ref)return
  const axes=basis(ref).invert()
  const p=vector(ref.position).sub(vector(ref.center).applyQuaternion(orientation(ref)))
  for(const b of Object.values(s.bodies)){
    const q=orientation(b),r=vector(b.position).sub(p).sub(vector(b.center).applyQuaternion(q))
    s.layout.roots[b.id]={translation:xyz(r.applyQuaternion(axes)),rotation:quat(axes.clone().multiply(q).normalize())}
  }
}
export function projected(s:SimulationState,b:Body,parts:Structure[string],sun:Vector3){
  const direction=vector(b.velocity).normalize(),light=sun.clone().sub(vector(b.position)).normalize()
  let area=0,pressureArea=0,weighted=0
  for(const {id,local} of parts){
    const p=s.params[id],r=s.stores[id]
    const pose=rotation(local).premultiply(orientation(b))
    const axis=vector(p.axis).applyQuaternion(pose)
    const wing=instance(s.layout,id)
    const normal=wingNormal(wing,r.tracking).applyQuaternion(pose)
    function projection(n:Vector3){
      const cos=Math.min(1,Math.abs(axis.dot(n)))
      return Math.PI*p.radius**2*cos+2*p.radius*p.length*Math.sqrt(1-cos*cos)
        +p.solarArea*(wing.deployed===false ? .21:1)*Math.abs(n.dot(normal))
    }
    const drag=projection(direction)
    area+=drag;weighted+=drag*p.cd;pressureArea+=projection(light)
  }
  return {cd:weighted/area,area,pressureArea,mass:b.mass}
}
export function propulsion(s:SimulationState,b:Body){
  const ids=[...members(s.layout,b.id)].filter(i=>s.params[i].isp>0&&s.stores[i].propellant>0)
  const fuel=ids.reduce((m,i)=>m+s.stores[i].propellant,0)
  const exhaust=fuel?9.80665*ids.reduce((m,i)=>m+s.params[i].isp*s.stores[i].propellant,0)/fuel:0
  function consume(kg:number){
    if(!Number.isFinite(kg)||kg>fuel+1e-9||!exhaust&&kg>0)throw Error('推进剂不足，无法完成操作')
    for(const id of ids){
      const r=s.stores[id],part=kg*r.propellant/fuel
      r.propellant=Math.max(0,r.propellant-part);r.fuelSpent+=part
    }
  }
  function cost(dv:number){return -b.mass*Math.expm1(-dv/(exhaust||1))}
  return {cost,consume,exhaust,fuel}
}
function unpack(orbit:OrbitState){
  const t=elements(vector(orbit.position),vector(orbit.velocity))
  return [t.a,t.perigee,t.apogee,t.i,t.e,t.node,t.peri,t.anomaly]
}
export function planBurn(s:SimulationState,id:string,dv:Vector){
  const b=s.bodies[id]
  if(!b||dv.length!==3||!dv.every(Number.isFinite)||Math.hypot(...dv)>500)throw Error('请选择组合体并输入有效速度增量，限 500 m/s')
  const impulse=vector(dv).applyQuaternion(basis(b))
  const velocity=xyz(vector(b.velocity).add(impulse)),cost=propulsion(s,b).cost(impulse.length())
  const forecast:BurnForecast={id,dv,cost,before:unpack(b),after:unpack({...b,velocity})}
  return {velocity,forecast}
}
export function transition(s:SimulationState){
  if(s.propagator!=='sgp4')return
  s.propagator='numerical'
  s.log.push({time:s.elapsed,level:'info',message:'当前 GCRF 状态已转入数值积分，停止 SGP4 外推。'})
}
export const readyToLock=(d:NonNullable<SimulationState['approach']>)=>
  d.distance<=.05&&d.angle<=1&&d.speed<=.05&&d.spin<=.5

export function relative(s:SimulationState,g:Guidance,groups:Structure,frames:Frames){
  const a=s.bodies[rootOf(s.layout,parentId(g.host))],b=s.bodies[rootOf(s.layout,parentId(g.guest))]
  if(a===b)throw Error('选择两个独立组合体的可用接口')
  function anchor(body:Body,key:string){
    const local=groups[body.id].find(p=>p.id===parentId(key))!.local
    return local.clone().multiply(portFrame(s.layout,key,frames)).premultiply(new Matrix4().makeTranslation(...xyz(vector(body.center).negate())))
  }
  const host=anchor(a,g.host),guest=anchor(b,g.guest)
  const target=orientation(a).multiply(rotation(matingTransform(host,guest,g.twist)))
  const armA=origin(host).applyQuaternion(orientation(a)),armB=origin(guest).applyQuaternion(orientation(b))
  const error=vector(b.position).sub(vector(a.position)).add(armB).sub(armA)
  const velocity=vector(b.velocity).sub(vector(a.velocity)).add(omega(b).cross(armB)).sub(omega(a).cross(armA))
  const axes=basis(a).invert()
  s.approach={distance:error.length(),angle:orientation(b).angleTo(target)/DEG,
    speed:velocity.length(),spin:omega(a).sub(omega(b)).length()/DEG,
    relative:xyz(error.clone().applyQuaternion(axes)),velocity:xyz(velocity.clone().applyQuaternion(axes))}
  return {target,a,b,error,velocity}
}
export function guide(s:SimulationState,groups:Structure,frames:Frames,dt:number){
  const g=s.guidance!
  const {target,b,error,velocity}=relative(s,g,groups,frames)
  const d=s.approach!
  // Brake to the velocity of the mating point, with a speed cap and an attitude hold.
  const hold=d.angle>4||d.spin>1
  const speed=hold?0:Math.min(.46,.19*d.distance,Math.sqrt(.036*d.distance))
  const dv=error.clone().setLength(-speed).sub(velocity).multiplyScalar(1-Math.exp(-dt*.95)).clampLength(0,.038*dt)
  g.phase=hold?'调整姿态':d.distance>3?'接近':d.distance>.4?'减速':'捕获'
  const engine=propulsion(s,b)
  engine.consume(engine.cost(dv.length()))
  b.velocity=xyz(vector(b.velocity).add(dv));b.deltaV+=dv.length()
  return {target,id:b.id}
}
export function capture(s:SimulationState,groups:Structure,frames:Frames){
  const g=s.guidance!
  const {a,b}=relative(s,g,groups,frames)
  if(!readyToLock(s.approach!))throw Error('未满足捕获条件，检查距离、速度、姿态及相对角速度')
  const next=join(s.layout,g.host,g.guest,g.twist,frames)
  const {p,v,h}=mergeMomentum(a,b)
  const gyro=vector(b.gyro).applyQuaternion(orientation(b)).applyQuaternion(orientation(a).invert()).add(vector(a.gyro))
  s.layout=next
  a.position=xyz(p);a.velocity=xyz(v);a.momentum=xyz(h);a.gyro=xyz(gyro)
  if(s.reference===b.id)s.reference=a.id
  delete s.bodies[b.id]
  const updated=structure(next,frames)
  setMass(a,massFor(s,updated[a.id]));a.angularVelocity=xyz(angularVelocity(a))
  s.buses[g.host]={power:true,materials:true}
  const visitor=instance(s.layout,parentId(g.guest))
  for(const {id} of groups[b.id])s.stores[id].fuelRate=0
  if(visitor.model==='Xuntian'&&g.host==='Tianhe/forward')mark(s,'巡天接合')
  if(visitor.model==='Shenzhou15'&&g.host==='Tianhe/forward')mark(s,'载人船接合')
  s.guidance=undefined;s.approach=undefined;s.rate=1
  transition(s);renderPoses(s)
  return updated
}
export function depart(s:SimulationState,port:string,frames:Frames){
  const link=s.layout.links.find(l=>l.host===port||l.guest===port)
  if(!link)throw Error('此接口没有连接')
  const host=parentId(link.host),guest=parentId(link.guest)
  const old=s.bodies[rootOf(s.layout,host)],axes=basis(s.bodies[s.reference])
  const oldFrame=matrix(s.layout.roots[old.id]).invert(),q=orientation(old),w=omega(old)
  const poses=resolveLayout(s.layout,frames)
  const coupling=poses.get(host)!.clone().multiply(portFrame(s.layout,link.host,frames))
  const forceAxis=new Vector3(0,0,1).transformDirection(coupling).applyQuaternion(axes)
  const attachment=origin(coupling).applyMatrix4(oldFrame).sub(vector(old.center)).applyQuaternion(q)
  const next=split(s.layout,port,frames),updated=structure(next,frames)
  s.layout=next
  s.doors=s.doors.filter(k=>k!==link.host&&k!==link.guest)
  delete s.buses[link.host]
  const ids=[rootOf(next,host),rootOf(next,guest)]
  const partMass=ids.map(id=>massFor(s,updated[id]))
  const impulse=.12*partMass[0].mass*partMass[1].mass/old.mass
  ids.forEach((id,index)=>{
    const local=oldFrame.clone().multiply(poses.get(id)!)
    const spin=q.clone().multiply(rotation(local))
    const props=partMass[index]
    const offset=props.center.clone().applyMatrix4(local).sub(vector(old.center)).applyQuaternion(q)
    const applied=forceAxis.clone().multiplyScalar(index?impulse:-impulse)
    const velocity=vector(old.velocity).add(w.clone().cross(offset)).addScaledVector(applied,1/props.mass)
    const orbit={utc:s.utc,position:xyz(vector(old.position).add(offset)),velocity:xyz(velocity)}
    const body=bodyOf(id,orbit,props,spin,w.clone().applyQuaternion(spin.clone().invert()),old.mode)
    if(id===old.id){body.gyro=old.gyro;body.deltaV=old.deltaV}
    body.momentum=xyz(vector(body.momentum).add(vector(body.gyro).applyQuaternion(spin)).add(attachment.clone().sub(offset).cross(applied)))
    body.angularVelocity=xyz(angularVelocity(body))
    s.bodies[id]=body
  })
  const visitor=instance(next,guest)
  if(visitor.model==='Shenzhou14')mark(s,'原船撤离')
  if(visitor.model==='Xuntian')mark(s,'巡天离站')
  s.guidance=undefined;s.approach=undefined;s.rate=1
  transition(s);renderPoses(s)
  return updated
}
export function slew(b:Body,rate:Vector,s:SimulationState){
  if(rate.length!==3||!rate.every(Number.isFinite)||Math.hypot(...rate)>3)throw Error('目标角速度最大 3°/s')
  const w=vector(rate).multiplyScalar(DEG)
  const dh=w.clone().sub(angularVelocity(b)).applyMatrix3(new Matrix3().fromArray(b.inertia))
  const engine=propulsion(s,b)
  engine.consume(dh.length()/(engine.exhaust*2))
  b.momentum=xyz(vector(b.momentum).add(dh.applyQuaternion(orientation(b))))
  b.angularVelocity=xyz(w);b.mode='free'
}
