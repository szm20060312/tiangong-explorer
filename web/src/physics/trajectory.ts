import {Vector3,Matrix4} from 'three'
import {twoline2satrec,json2satrec,sgp4,type OMMJsonObject,type SatRec} from 'satellite.js'
import {earthFrame,mu,earthRadius,DEG,au,ephemeris,sunlight,day,period,localAxes} from '../orbit/earth.ts'

export const sampleOrbit={
  name:'天和 · NORAD 48274',retrieved:'2026-12-13',source:'https://celestrak.org/NORAD/elements/gp.php?CATNR=48274&FORMAT=json',
  omm:{"OBJECT_NAME":"CSS (TIANHE)","OBJECT_ID":"2021-035A","EPOCH":"2026-12-12T09:50:17.673792","MEAN_MOTION":15.60318721,
    "ECCENTRICITY":0.0006819,"INCLINATION":41.4712,"RA_OF_ASC_NODE":318.856,"ARG_OF_PERICENTER":57.4782,
    "MEAN_ANOMALY":302.6715,"EPHEMERIS_TYPE":0,"CLASSIFICATION_TYPE":"U","NORAD_CAT_ID":48274,
    "ELEMENT_SET_NO":999,"REV_AT_EPOCH":32100,"BSTAR":0.00022207,"MEAN_MOTION_DOT":0.00018419,"MEAN_MOTION_DDOT":0}
}
export type Vector= [number,number,number]
export type OrbitState={utc:number;position:Vector;velocity:Vector}
export type InitialOrbit={kind:'gp';data:string}|{kind:'elements';values:number[]}|{kind:'state';position:Vector;velocity:Vector}
export type ForceModel={j2:boolean;drag:boolean;thirdBody:boolean;radiation:boolean}
export const defaultForces:ForceModel={j2:true,drag:true,thirdBody:true,radiation:true}
export const xyz=(x:Vector3)=>x.toArray() as Vector
export const vector=(x:number[])=>new Vector3().fromArray(x)
const finite=(a:number[])=>a.every(Number.isFinite)
export function parseElements(values:number[],utc:number):OrbitState{
  const [a,e,i,node,peri,anomaly]=values
  if(values.length!==6||!finite(values)||e<0||e>=1||a*(1-e)<=earthRadius||i<0||i>180)throw Error('请输入地球外的椭圆轨道，倾角 0–180°')
  const p=a*(1-e*e),f=anomaly*DEG,r=p/(1+e*Math.cos(f))
  const axes=new Matrix4().makeRotationZ(node*DEG).multiply(new Matrix4().makeRotationX(i*DEG)).multiply(new Matrix4().makeRotationZ(peri*DEG))
  return {utc,position:xyz(new Vector3(Math.cos(f),Math.sin(f),0).multiplyScalar(r).applyMatrix4(axes)),
    velocity:xyz(new Vector3(-Math.sin(f),e+Math.cos(f),0).multiplyScalar(Math.sqrt(mu/p)).applyMatrix4(axes))}
}
function checksum(line:string){
  if(line.length!==69)return false
  const sum=[...line.slice(0,68)].reduce((n,c)=>n+(c==='-'?1:/\d/.test(c)?Number(c):0),0)
  return sum%10===Number(line[68])
}
export function readGP(text:string){
  const data=text.trim()
  let sat:SatRec
  if(data.startsWith('{')||data.startsWith('[')){
    const parsed=JSON.parse(data)
    const record:OMMJsonObject=Array.isArray(parsed)?parsed[0]:parsed
    if(!record||!record.EPOCH||record.REF_FRAME&&record.REF_FRAME!=='TEME'||record.TIME_SYSTEM&&record.TIME_SYSTEM!=='UTC'||
      record.CENTER_NAME&&record.CENTER_NAME!=='EARTH'||record.MEAN_ELEMENT_THEORY&&record.MEAN_ELEMENT_THEORY!=='SGP4')
      throw Error('仅支持地心 TEME / UTC 的 SGP4 OMM 数据')
    sat=json2satrec(record)
  }else{
    const lines=data.split(/\r?\n/).map(line=>line.trimEnd()).filter(Boolean)
    const [a,b]=lines.slice(-2)
    if(!a?.startsWith('1 ')||!b?.startsWith('2 ')||!checksum(a)||!checksum(b)||a.slice(2,7)!==b.slice(2,7))
      throw Error('TLE 行号、卫星编号或校验位不正确')
    sat=twoline2satrec(a,b)
  }
  if(!finite([sat.no,sat.jdsatepoch,sat.inclo,sat.ecco,sat.bstar,sat.nodeo,sat.mo,sat.argpo])||
    sat.ecco<0||sat.ecco>=1||sat.no<=0||sat.error!==0)throw Error('轨道根数不能用于 SGP4')
  const utc=(sat.jdsatepoch-2440587.5)*day
  return {sat,utc,catalog:sat.satnum}
}
export function fromGP(gp:ReturnType<typeof readGP>,utc:number):OrbitState{
  const result=sgp4(gp.sat,(utc-gp.utc)/60)
  if(!result)throw Error('SGP4 传播失败，检查历元或轨道衰减情况')
  const pos=new Vector3().copy(result.position).multiplyScalar(1000)
  const vel=new Vector3().copy(result.velocity).multiplyScalar(1000)
  const toGcrf=earthFrame(utc).temeToGcrf
  // dR/dt * r retains the effect of the time-dependent frame on velocity.
  const shift=pos.clone().applyMatrix4(earthFrame(utc+.5).temeToGcrf).sub(pos.clone().applyMatrix4(earthFrame(utc-.5).temeToGcrf))
  return {utc,position:xyz(pos.applyMatrix4(toGcrf)),velocity:xyz(vel.applyMatrix4(toGcrf).add(shift))}
}
export function initialState(data:InitialOrbit,utc:number):OrbitState{
  if(!Number.isFinite(utc)||utc<0||utc>=4102444800)throw Error('起始日期须在 1970–2099 年内')
  const x=data.kind==='gp'?fromGP(readGP(data.data),utc):data.kind==='elements'?parseElements(data.values,utc):{...data,utc}
  const r=vector(x.position),v=vector(x.velocity)
  if(!finite([...x.position,...x.velocity])||r.length()<=earthRadius||r.clone().cross(v).length()<1||!isFinite(period(r,v)))
    throw Error('起始状态须为有效地球轨道')
  return {utc,position:x.position,velocity:x.velocity}
}
export function elements(r:Vector3,v:Vector3){
  const h=r.clone().cross(v),axis=new Vector3(0,0,1),n=axis.clone().cross(h)
  const ecc=v.clone().cross(h).divideScalar(mu).sub(r.clone().normalize())
  const a=1/(2/r.length()-v.lengthSq()/mu)
  const angle=(x:Vector3,y:Vector3)=>(Math.atan2(h.clone().normalize().dot(x.clone().cross(y)),x.dot(y))/DEG+360)%360
  if(n.length()<1e-10)n.set(1,0,0)
  const e=ecc.length()
  return {a,e,i:axis.angleTo(h)/DEG,node:(Math.atan2(n.y,n.x)/DEG+360)%360,peri:e>1e-10?angle(n,ecc):0,
    anomaly:angle(e>1e-10?ecc:n,r),apogee:a*(1+e)-earthRadius,perigee:a*(1-e)-earthRadius}
}
export type Surface={cd:number;area:number;pressureArea:number;mass:number}
const J2=.00108262668
function tide(body:Vector3,r:Vector3,gm:number){
  const relative=body.clone().sub(r)
  return relative.multiplyScalar(gm/relative.length()**3).addScaledVector(body,-gm/body.length()**3)
}
export function acceleration(utc:number,r:Vector3,v:Vector3,surface:Surface,model:ForceModel){
  const length=r.length(),r2=length*length
  const g=r.clone().multiplyScalar(-mu/length**3)
  if(model.j2){
    const pole=new Vector3(0,0,1).transformDirection(earthFrame(utc).itrfToGcrf)
    const z=r.dot(pole)
    const k=1.5*J2*mu*earthRadius**2/length**5
    g.addScaledVector(r,k*(5*z*z/r2-1)).addScaledVector(pole,-2*k*z)
  }
  if(model.drag){
    const relative=v.clone().sub(new Vector3(-r.y,r.x,0).multiplyScalar(7.292115e-5))
    // Local exponential sensitivity model about 400 km. No space-weather input.
    const rho=3.725e-12*Math.exp(Math.min(8,-(length-earthRadius-400000)/58515))
    g.addScaledVector(relative,-.5*rho*relative.length()*surface.cd*surface.area/surface.mass)
  }
  if(model.thirdBody||model.radiation){
    const {sun,moon}=ephemeris(utc)
    if(model.thirdBody)g.add(tide(sun,r,1.32712440018e20)).add(tide(moon,r,4.902800066e12))
    if(model.radiation){
      const toSun=sun.clone().sub(r)
      g.addScaledVector(toSun,-4.56e-6*1.35*surface.pressureArea/surface.mass*sunlight(r,sun)*au**2/toSun.length()**3)
    }
  }
  return g
}
// Embedded Dormand–Prince 5(4). Error norm in position and velocity,
// independent of display frames. Never skip a rejected integration step.
const c=[0,1/5,3/10,4/5,8/9,1,1]
const a=[[],[1/5],[3/40,9/40],[44/45,-56/15,32/9],[19372/6561,-25360/2187,64448/6561,-212/729],
  [9017/3168,-355/33,46732/5247,49/176,-5103/18656],
  [35/384,0,500/1113,125/192,-2187/6784,11/84]]
const low=[5179/57600,0,7571/16695,393/640,-92097/339200,187/2100,1/40]
export function integrate(initial:OrbitState,seconds:number,surface:Surface,forces:ForceModel):OrbitState{
  if(!Number.isFinite(seconds))throw Error('时间间隔无效')
  let y=[...initial.position,...initial.velocity],elapsed=0,h=Math.sign(seconds)*Math.min(45,Math.abs(seconds))
  let attempts=0
  while(Math.abs(seconds-elapsed)>1e-10){
    if(++attempts>100000)throw Error('积分步数超过上限，请缩短区间')
    if(Math.abs(h)>Math.abs(seconds-elapsed))h=seconds-elapsed
    const k:number[][]=[]
    const combine=(b:number[])=>y.map((n,i)=>n+h*b.reduce((sum,w,j)=>sum+w*k[j][i],0))
    let high:number[]=[]
    for(let j=0;j<7;j++){
      high=combine(a[j])
      const v=vector(high.slice(3)),g=acceleration(initial.utc+elapsed+h*c[j],vector(high),v,surface,forces)
      k.push([...v.toArray(),...g.toArray()])
    }
    const lower=combine(low)
    const error=Math.max(...high.map((val,i)=>Math.abs(val-lower[i])/((i<3?1e-5:1e-8)+1e-11*Math.max(Math.abs(y[i]),Math.abs(val)))))
    if(!Number.isFinite(error)||Math.abs(h)<1e-8&&error>1)throw Error('积分不收敛')
    if(error<=1){y=high;elapsed+=h}
    const factor=Math.min(4,Math.max(.2,.91*Math.max(1e-15,error)**(-.2)))
    h=Math.sign(h)*Math.min(45,Math.abs(h)*factor)
  }
  return {utc:initial.utc+seconds,position:y.slice(0,3) as Vector,velocity:y.slice(3) as Vector}
}
export function asSample(s:OrbitState){
  const r=vector(s.position),v=vector(s.velocity)
  return {utc:s.utc,r,v,orientation:localAxes(r,v)}
}

// Elliptic Lagrange f and g, solved in eccentric anomaly increments.
// No division by eccentricity or by the node vector for a circular orbit.
export function kepler(state:OrbitState,seconds:number):OrbitState{
  const p=vector(state.position),v=vector(state.velocity),r=p.length()
  const a=1/(2/r-v.lengthSq()/mu),n=Math.sqrt(mu/a**3)
  if(!Number.isFinite(n))throw Error('二体解析模式仅适用于椭圆轨道')
  const ec=1-r/a,es=p.dot(v)/Math.sqrt(mu*a)
  const mean=n*seconds
  let d=mean
  for(let i=0;i<40;i++){
    const diff=d-ec*Math.sin(d)+es*(1-Math.cos(d))-mean
    if(Math.abs(diff)<1e-14)break
    d-=diff/(1-ec*Math.cos(d)+es*Math.sin(d))
  }
  const f=1-a/r*(1-Math.cos(d)),g=(mean-d+Math.sin(d))/n
  const resulting=p.clone().multiplyScalar(f).addScaledVector(v,g)
  const fdot=-n*a*a*Math.sin(d)/(r*resulting.length()),gdot=1-a/resulting.length()*(1-Math.cos(d))
  return {utc:state.utc+seconds,position:xyz(resulting),velocity:xyz(v.multiplyScalar(gdot).addScaledVector(p,fdot))}
}
