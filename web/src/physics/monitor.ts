import {geodetic,day} from '../orbit/earth.ts'
import {vector} from './trajectory.ts'
import {faultNames,faulty,serviceDays,type Fault} from './resources.ts'
import type {SimulationState,Telemetry,LogEntry} from './contracts.ts'

export function log(s:SimulationState,message:string,level:LogEntry['level']='info'){
  s.events++
  s.log.push({time:s.elapsed,message,level})
  if(s.log.length>500)s.log.splice(0,s.log.length-500)
}
export function telemetry(s:SimulationState):Telemetry{
  const r=s.bodies[s.reference]
  const all=Object.values(s.stores)
  const crewer=all.find(a=>a.crew)??all[0]
  const total=(key:'charge'|'capacity'|'demand'|'generation'|'oxygen'|'co2'|'water'|'food'|'propellant')=>all.reduce((n,a)=>n+a[key],0)
  return {time:s.elapsed,altitude:r?geodetic(vector(r.position),s.utc).height:0,speed:r?vector(r.velocity).length():0,
    light:s.illumination,generation:total('generation'),demand:total('demand'),charge:total('charge'),capacity:total('capacity'),
    oxygen:total('oxygen'),co2:total('co2'),water:total('water'),food:total('food'),fuel:total('propellant'),
    pressure:crewer?.pressure??0,temperature:crewer?.temperature??0,mass:Object.values(s.bodies).reduce((a,b)=>a+b.mass,0)}
}
export function monitor(s:SimulationState,dt:number){
  const alarms:string[]=[],critical:string[]=[]
  let loss=false
  for(const item of s.layout.instances){
    const id=item.id,r=s.stores[id],p=s.params[id]
    const report=(label:string,urgent=false)=>{
      const message=item.name+' · '+label
      alarms.push(message)
      if(urgent)critical.push(message)
    }
    for(const key of Object.keys(faultNames) as Fault[])if(faulty(s,id,key))report(faultNames[key],true)
    if(r.charge<.2*r.capacity)report('电池余量低于 20%',r.charge<.05*r.capacity)
    if(r.lost>.01){loss=true;report('电力不足，已按优先级切除负载',true)}
    if(r.propellant<.08*p.propellant)report('推进剂不足 8%')
    if(serviceDays(r.propellant,r.fuelRate)<1)report('按当前消耗，推进剂不足一天')
    if(r.crew){
      if(r.food<r.crew*p.foodPerDay*2)report('食物不足两日',!r.food)
      if(r.water<r.crew*p.waterPerDay*2)report('水储量不足两日',!r.water)
      if(r.oxygen*259.84*r.temperature/p.volume<17500)report('氧分压偏低',true)
      if(r.pressure<80000||r.pressure>114000)report('舱压异常',true)
      if(r.co2*188.92*r.temperature/p.volume>600)report('二氧化碳积累',true)
      if(r.humidity>.8||r.humidity<.2)report('湿度超出示例范围')
      if(r.temperature>303||r.temperature<288)report('温度超出示例范围',true)
    }
  }
  if(loss)s.powerLoss+=dt
  for(const b of Object.values(s.bodies)){
    if(vector(b.position).length()<6478137){
      critical.push('已离开轨道模型适用高度')
      alarms.push(critical.at(-1)!);s.integrity=0
    }
  }
  const stop=critical.find(k=>!s.alarms.includes(k))
  for(const k of alarms)if(!s.alarms.includes(k))log(s,k,'alarm')
  for(const k of s.alarms)if(!alarms.includes(k))log(s,'解除 · '+k)
  if(stop){s.playing=false;s.pausedBy=stop;s.rate=1}
  s.alarms=alarms
  if(s.propagator==='sgp4'&&s.elapsed>=7*day&&s.elapsed-dt<7*day)log(s,'长时间外推，轨道误差可能增长','alarm')
}
