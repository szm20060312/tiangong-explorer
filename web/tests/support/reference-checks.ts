import {Euler,Matrix3,Quaternion,Vector3} from 'three'
import {sgp4} from 'satellite.js'
import reference from './vallado.json' with {type:'json'}
import nasa from './nesc08b.json' with {type:'json'}
import {mu,period,earthFrame} from '../../src/orbit/earth.ts'
import {vector,fromGP,readGP,kepler,integrate,parseElements} from '../../src/physics/trajectory.ts'
import {angularVelocity,bodyOf,rotateBody} from '../../src/physics/attitude.ts'
import {orientation} from '../../src/physics/mechanics.ts'

export const pointMass={j2:false,drag:false,radiation:false,thirdBody:false}
export const sphere={mass:400000,area:2,pressureArea:2,cd:2}
export function vallado(){
  return reference.map(({tle,reference})=>{
    const gp=readGP(tle.join('\n'))
    let positionM=0,velocityMS=0,roundtripM=0,roundtripMS=0
    for(const [minutes,...values] of reference){
      const state=sgp4(gp.sat,minutes)
      if(!state)throw Error('未返回状态')
      const p=vector(values).multiplyScalar(1000),v=vector(values.slice(3)).multiplyScalar(1000)
      positionM=Math.max(positionM,p.distanceTo(new Vector3().copy(state.position).multiplyScalar(1000)))
      velocityMS=Math.max(velocityMS,v.distanceTo(new Vector3().copy(state.velocity).multiplyScalar(1000)))
      const utc=gp.utc+minutes*60
      const sample=fromGP(gp,utc),inverse=earthFrame(utc).temeToGcrf.transpose()
      const drift=p.clone().applyMatrix4(earthFrame(utc+1).temeToGcrf).sub(p.clone().applyMatrix4(earthFrame(utc-1).temeToGcrf)).multiplyScalar(.5)
      roundtripM=Math.max(roundtripM,p.distanceTo(vector(sample.position).applyMatrix4(inverse)))
      roundtripMS=Math.max(roundtripMS,v.distanceTo(vector(sample.velocity).sub(drift).applyMatrix4(inverse)))
    }
    return {id:gp.catalog,samples:reference.length,positionM,velocityMS,roundtripM,roundtripMS}
  })
}
export function twoBody(){
  const state=parseElements([7045000,.067,43.2,17.5,60,32],1700000000)
  const p=vector(state.position),v=vector(state.velocity),T=period(p,v),E=v.lengthSq()/2-mu/p.length()
  const final=integrate(state,T,sphere,pointMass)
  const energy=vector(final.velocity).lengthSq()/2-mu/vector(final.position).length()
  const part=integrate(state,T*.451,sphere,pointMass),exact=kepler(state,T*.451)
  return {periodS:T,energyDrift:Math.abs((energy-E)/E),closureM:vector(final.position).distanceTo(p),
    closureMS:vector(final.velocity).distanceTo(v),analyticM:vector(part.position).distanceTo(vector(exact.position)),
    analyticMS:vector(part.velocity).distanceTo(vector(exact.velocity))}
}
export function nesc(){
  const tensor=new Matrix3().set(102,-6.96,-5.48,-6.96,91,.59,-5.48,.59,164).multiplyScalar(1e6)
  const q=(r:number[])=>new Quaternion().setFromEuler(new Euler(r[1],r[2],r[3],'ZYX'))
  const state=bodyOf('NESC',{utc:0,position:[-4292653.41,955168.47,5139356.57],velocity:[109.649663,-7527.72649,1484.521489]},
    {mass:400000,inertia:tensor,center:new Vector3(-3,-1.5,4)},q(nasa[0]),vector(nasa[0].slice(4)),'free')
  const kinetic=(w:Vector3)=>.5*w.dot(w.clone().applyMatrix3(tensor))
  const H=vector(state.momentum),E=kinetic(angularVelocity(state))
  let time=0,angleRad=0,rateRadS=0,quaternionError=0,angularMomentumDrift=0,energyDrift=0
  for(const row of nasa){
    if(row[0]>time)rotateBody(state,row[0]-time,new Vector3(),false)
    const spin=angularVelocity(state),attitude=orientation(state)
    const reconstructed=spin.clone().applyMatrix3(tensor).applyQuaternion(attitude)
    const error=q(row).invert().multiply(attitude)
    angleRad=Math.max(angleRad,2*Math.atan2(Math.hypot(error.x,error.y,error.z),Math.abs(error.w)))
    rateRadS=Math.max(rateRadS,spin.distanceTo(vector(row.slice(4))))
    quaternionError=Math.max(quaternionError,Math.abs(attitude.length()-1))
    angularMomentumDrift=Math.max(angularMomentumDrift,H.distanceTo(reconstructed)/H.length())
    energyDrift=Math.max(energyDrift,Math.abs(kinetic(spin)/E-1))
    time=row[0]
  }
  return {id:'NESC 2015 08B simulation B',samples:nasa.length,time,angleRad,rateRadS,quaternionError,angularMomentumDrift,energyDrift}
}
