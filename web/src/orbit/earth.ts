import {TSOFA as sofa} from '@tsastro/tsofa'
import {Matrix4,Quaternion,Vector3} from 'three'
import table from './iers.json' with {type:'json'}

export const TAU=2*Math.PI, DEG=Math.PI/180
export const mu=3.986004418e14,earthRadius=6378137,polarRadius=earthRadius*(1-1/298.257223563)
export const au=149597870700,day=86400
const base=2400000.5,asec=DEG/3600
const rot=(r:number[][])=>new Matrix4().set(
  r[0][0],r[0][1],r[0][2],0,r[1][0],r[1][1],r[1][2],0,r[2][0],r[2][1],r[2][2],0,0,0,0,1)
const mjd=(utc:number)=>40587+utc/day
export function eop(utc:number){
  const d=mjd(utc),rows=table.rows
  const i=Math.floor(d)-rows[0][0],a=rows[i],b=rows[i+1]
  if(!a||!b||a[0]!==Math.floor(d)||b[0]!==a[0]+1)return {xp:0,yp:0,dut:0,quality:'缺少地球定向数据，采用近似自转'}
  const f=d-a[0],mix=(k:number)=>a[k]+f*(b[k]-a[k])
  return {xp:mix(1)*asec,yp:mix(2)*asec,dut:mix(3)-f*Math.round(b[3]-a[3]),
    quality:a[4]||b[4]?'IERS 预报值':'IERS 公报 A'}
}
function times(utc:number){
  const date=new Date(utc*1000)
  const delta=sofa.jauDat(date.getUTCFullYear(),date.getUTCMonth()+1,date.getUTCDate(),0)
  const d=mjd(utc),orientation=eop(utc)
  return {...orientation,tt:d+(delta+32.184)/day,ut1:d+orientation.dut/day}
}
const slow=new Map<number,Matrix4>()
function celestial(hour:number){
  if(!slow.has(hour)){
    const t=times(hour*3600)
    if(slow.size>96)slow.delete(slow.keys().next().value!)
    slow.set(hour,rot(sofa.jauC2i06a(base,t.tt)))
  }
  return slow.get(hour)!
}
export function earthFrame(utc:number){
  const {tt,ut1,xp,yp,quality}=times(utc)
  const polar=rot(sofa.jauPom00(xp,yp,sofa.jauSp00(base,tt)))
  const era=sofa.jauEra00(base,ut1)
  const h=utc/3600,h0=Math.floor(h)
  const q=new Quaternion().setFromRotationMatrix(celestial(h0))
    .slerp(new Quaternion().setFromRotationMatrix(celestial(h0+1)),h-h0)
  const gcrfToItrf=polar.clone().multiply(new Matrix4().makeRotationZ(-era)).multiply(new Matrix4().makeRotationFromQuaternion(q))
  const temeToItrf=polar.multiply(new Matrix4().makeRotationZ(-sofa.jauGmst82(base,ut1)))
  const itrfToGcrf=gcrfToItrf.clone().transpose()
  return {gcrfToItrf,itrfToGcrf,temeToGcrf:itrfToGcrf.clone().multiply(temeToItrf),quality}
}
export function geodetic(position:Vector3,utc:number){
  const ecef=position.clone().applyMatrix4(earthFrame(utc).gcrfToItrf)
  const {elong,phi,height}=sofa.jauGc2gd(1,ecef.toArray())
  return {lon:elong/DEG,lat:phi/DEG,height}
}
const bodies=new Map<number,{sun:Vector3;moon:Vector3}>()
function atMinute(n:number){
  if(!bodies.has(n)){
    const {tt}=times(n*60),pv=[[0,0,0],[0,0,0]]
    sofa.jauEpv00(base,tt,pv,[[0,0,0],[0,0,0]])
    const moon=sofa.jauMoon98(base,tt)
    if(bodies.size>400)bodies.delete(bodies.keys().next().value!)
    bodies.set(n,{sun:new Vector3().fromArray(pv[0]).multiplyScalar(-au),
      moon:new Vector3().fromArray(moon[0]).multiplyScalar(au)})
  }
  return bodies.get(n)!
}
export function ephemeris(utc:number){
  const n=Math.floor(utc/60),f=utc/60-n
  const a=atMinute(n),b=atMinute(n+1)
  return {sun:a.sun.clone().lerp(b.sun,f),moon:a.moon.clone().lerp(b.moon,f)}
}
// Angular disc overlap gives a continuous illumination fraction in penumbra.
export function sunlight(r:Vector3,sun:Vector3){
  const v=sun.clone().sub(r),d=v.angleTo(r.clone().negate())
  const a=Math.asin(Math.min(1,earthRadius/r.length())),b=Math.asin(695700000/v.length())
  if(d>=a+b)return 1
  if(d<=Math.abs(a-b))return a>=b?0:1-a*a/(b*b)
  const p=(d*d+b*b-a*a)/(2*d*b),q=(d*d+a*a-b*b)/(2*d*a)
  const overlap=b*b*Math.acos(Math.max(-1,Math.min(1,p)))+a*a*Math.acos(Math.max(-1,Math.min(1,q)))
    -.5*Math.sqrt(Math.max(0,(-d+a+b)*(d+a-b)*(d-a+b)*(d+a+b)))
  return Math.max(0,Math.min(1,1-overlap/(Math.PI*b*b)))
}

export type OrbitSample={utc:number;r:Vector3;v:Vector3;orientation:Quaternion}
export function localAxes(r:Vector3,v:Vector3){
  // +Z nadir, +Y along track, +X cross track: right handed in station coordinates.
  const z=r.clone().normalize().negate(),x=v.clone().cross(z).normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,z.clone().cross(x),z))
}
export function period(r:Vector3,v:Vector3){
  const inverse=2/r.length()-v.lengthSq()/mu
  return inverse>0?TAU/Math.sqrt(mu*inverse**3):Infinity
}
export function referenceOrbit(utc:number):OrbitSample{
  const radius=earthRadius+390000,n=Math.sqrt(mu/radius**3)
  const u=n*(utc-Date.UTC(2026,10,25,3,56)/1000)
  const plane=new Matrix4().makeRotationZ(37*DEG).multiply(new Matrix4().makeRotationX(41.5*DEG))
  const r=new Vector3(Math.cos(u),Math.sin(u),0).multiplyScalar(radius).applyMatrix4(plane)
  const v=new Vector3(-Math.sin(u),Math.cos(u),0).multiplyScalar(n*radius).applyMatrix4(plane)
  return {utc,r,v,orientation:localAxes(r,v)}
}
