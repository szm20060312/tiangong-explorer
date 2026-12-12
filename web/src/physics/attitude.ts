import {Matrix3,Matrix4,Quaternion,Vector3} from 'three'
import {mu,localAxes} from '../orbit/earth.ts'
import {vector,xyz,type OrbitState,type Vector} from './trajectory.ts'
import type {MassState} from './properties.ts'
import type {Pose} from '../layout.ts'

export const modes={nadir:'对地定向',inertial:'惯性定向',solar:'对日定向',free:'自由漂移'}
export type AttitudeMode=keyof typeof modes
export type AttitudeState={
  q:Pose['rotation'];angularVelocity:Vector;momentum:Vector;gyro:Vector;target:Pose['rotation'];mode:AttitudeMode
}
export type Body=OrbitState&AttitudeState&{id:string;mass:number;inertia:number[];center:Vector;deltaV:number;torque:Vector}
export const quat=(q:Quaternion)=>q.toArray() as Pose['rotation']
export function reference(mode:AttitudeMode,r:Vector3,v:Vector3,sun:Vector3,held:Quaternion){
  if(mode==='nadir')return localAxes(r,v).multiply(held)
  if(mode==='solar'){
    const z=r.clone().sub(sun).normalize(),x=v.clone().cross(z)
    if(x.lengthSq()<1e-16)return held
    x.normalize()
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,z.clone().cross(x),z))
  }
  return held.clone()
}
export function rotationVector(goal:Quaternion,current:Quaternion){
  const q=current.clone().invert().multiply(goal).normalize()
  const w=q.w<0?-1:1
  const s=new Vector3(q.x*w,q.y*w,q.z*w)
  return s.lengthSq()<1e-22?s:s.setLength(2*Math.atan2(s.length(),Math.abs(q.w)))
}
export function bodyOf(id:string,orbit:OrbitState,properties:MassState,q:Quaternion,w:Vector3,mode:AttitudeMode):Body{
  const h=w.clone().applyMatrix3(properties.inertia).applyQuaternion(q)
  const target=mode==='nadir'?localAxes(vector(orbit.position),vector(orbit.velocity)).invert().multiply(q):q
  return {...orbit,id,mode,mass:properties.mass,inertia:properties.inertia.toArray(),center:xyz(properties.center),
    q:quat(q),momentum:xyz(h),gyro:[0,0,0],angularVelocity:xyz(w),target:quat(target),deltaV:0,torque:[0,0,0]}
}
export function setMass(body:Body,value:MassState){
  body.mass=value.mass;body.inertia=value.inertia.toArray();body.center=xyz(value.center)
}
export function angularVelocity(body:Body){
  const q=new Quaternion().fromArray(body.q)
  return vector(body.momentum).applyQuaternion(q.invert()).sub(vector(body.gyro)).applyMatrix3(new Matrix3().fromArray(body.inertia).invert())
}
function rate(q:Quaternion,h:Vector3,wheel:Vector3,inverse:Matrix3){
  const w=h.clone().applyQuaternion(q.clone().invert()).sub(wheel).applyMatrix3(inverse)
  const k=q.clone().multiply(new Quaternion(w.x,w.y,w.z,0))
  return [k.x*.5,k.y*.5,k.z*.5,k.w*.5]
}
function add(q:Quaternion,k:number[],s:number){
  return new Quaternion(q.x+k[0]*s,q.y+k[1]*s,q.z+k[2]*s,q.w+k[3]*s).normalize()
}
// Integrate total angular momentum in inertial axes. Internal wheel torque
// transfers momentum between rotor and structure but cannot change their sum.
export function rotateBody(body:Body,interval:number,sun:Vector3,environment=true,
  targetOverride?:Quaternion,actuator=true,settings={cmgLimit:5400,cmgTorque:160}){
  const inertia=new Matrix3().fromArray(body.inertia),inv=inertia.clone().invert()
  const h=vector(body.momentum),wheel=vector(body.gyro),r=vector(body.position),v=vector(body.velocity)
  let q=new Quaternion().fromArray(body.q),used=0
  const controlled=!!targetOverride||body.mode!=='free'
  const aim=targetOverride??reference(body.mode,r,v,sun,new Quaternion().fromArray(body.target))
  const track=body.mode==='nadir'||targetOverride?r.clone().cross(v).divideScalar(r.lengthSq()):new Vector3()
  const torque=new Vector3(),axis=track.clone().normalize()
  const orbital=r.clone().cross(v).divideScalar(r.lengthSq())
  const orbitalAxis=orbital.clone().normalize()
  for(let left=interval;left>1e-10;){
    const invQ=q.clone().invert()
    // Advance the reference during long engine slices. Holding the initial
    // target while commanding the orbital rate would create artificial jitter.
    const elapsed=interval-left
    const currentAim=track.lengthSq()?new Quaternion().setFromAxisAngle(axis,elapsed*track.length()).multiply(aim):aim
    const n=r.clone().normalize().applyAxisAngle(orbitalAxis,elapsed*orbital.length()).applyQuaternion(invQ)
    const w=h.clone().applyQuaternion(invQ).sub(wheel).applyMatrix3(inv)
    const dt=Math.min(left,.04/Math.max(.001,w.length()),controlled?2:4)
    left-=dt
    const disturbance=new Vector3()
    if(environment){
      const grad=n.clone().cross(n.clone().applyMatrix3(inertia)).multiplyScalar(3*mu/r.length()**3)
      const pressure=sun.clone().sub(r).normalize().applyQuaternion(invQ).multiplyScalar(-.00036)
      disturbance.copy(grad).add(new Vector3(.18,.03,.09).cross(pressure))
    }
    torque.set(0,0,0)
    if(controlled&&actuator){
      const wanted=rotationVector(currentAim,q).multiplyScalar(.022)
        .addScaledVector(track.clone().applyQuaternion(invQ).sub(w),.28)
      torque.copy(wanted.applyMatrix3(inertia)).sub(disturbance).clampLength(0,settings.cmgTorque)
    }
    const nextWheel=wheel.clone().addScaledVector(torque,-dt).clampLength(0,settings.cmgLimit)
    const missing=torque.clone().addScaledVector(nextWheel.clone().sub(wheel),1/dt)
    // Momentum unloading by an external actuator above the soft limit.
    if(controlled&&actuator&&nextWheel.length()>.8*settings.cmgLimit){
      const desat=nextWheel.clone().normalize().multiplyScalar(-Math.min(12,nextWheel.length()/dt))
      nextWheel.addScaledVector(desat,dt)
      missing.add(desat)
    }
    used+=missing.length()*dt
    const dh=disturbance.add(missing).applyQuaternion(q).multiplyScalar(dt)
    const midH=h.clone().addScaledVector(dh,.5),midW=wheel.clone().lerp(nextWheel,.5)
    const a=rate(q,h,wheel,inv)
    const b=rate(add(q,a,dt/2),midH,midW,inv)
    const c=rate(add(q,b,dt/2),midH,midW,inv)
    h.add(dh);wheel.copy(nextWheel)
    const d=rate(add(q,c,dt),h,wheel,inv)
    q=add(q,a.map((x,i)=>(x+2*b[i]+2*c[i]+d[i])/6),dt)
  }
  body.momentum=xyz(h);body.gyro=xyz(wheel);body.q=quat(q)
  body.angularVelocity=xyz(angularVelocity(body));body.torque=xyz(torque)
  return used
}
export function mergeMomentum(a:Body,b:Body){
  const combined=a.mass+b.mass
  const p=vector(a.position).lerp(vector(b.position),b.mass/combined)
  const v=vector(a.velocity).lerp(vector(b.velocity),b.mass/combined)
  const h=vector(a.momentum).add(vector(b.momentum))
  for(const part of [a,b]){
    const offset=vector(part.position).sub(p)
    h.addScaledVector(offset.cross(vector(part.velocity).sub(v)),part.mass)
  }
  return {p,v,h}
}
