import {Ray,Vector3,Matrix3,Matrix4} from 'three'
import type {LayoutV2,ModuleInstance} from '../workspace.ts'
import {parentId,portList,instance} from '../workspace.ts'
import {obstacles} from '../clearance.ts'
import {hasWings} from '../catalog.ts'
import {wingAxis,wingMatrix} from './wings.ts'
import {baseSettings,type CabinState} from '../cabin/devices.ts'
import type {PhysicalProperties} from './properties.ts'
import {day} from '../orbit/earth.ts'

export const commodityNames={water:'水',food:'食物',oxygen:'氧气',propellant:'推进剂',science:'实验物资',spares:'备件'}
export type Commodity=keyof typeof commodityNames
export const faultNames={
  wing:'太阳翼展开异常',battery:'电池容量下降',load:'实验负载异常',oxygen:'制氧器停止',
  scrubber:'二氧化碳处理降级',cooling:'热控降级',comms:'通信中断',joint:'机械臂关节锁止',hatch:'舱门故障'
} as const
export type Fault=keyof typeof faultNames
export type FaultState={key:Fault;id:string;start:number;end:number|null;repaired?:boolean}
export type DeviceState='正常'|'关闭'|'待机'|'降级'|'故障'|'维修中'
export type Device={name:string;state:DeviceState;watts:number;priority:number}
export type ResourceState=Record<Commodity,number>&{
  charge:number;capacity:number;generation:number;demand:number;served:number;lost:number;
  nitrogen:number;co2:number;vapor:number;waste:number;temperature:number;humidity:number;
  pressure:number;crew:number;settings:CabinState;devices:Record<string,Device>;tracking:number;shade:number;illumination?:number
  exportedWatts:number;airRate:number;waterRate:number;foodRate:number;oxygenRate:number;fuelRate:number;fuelSpent:number
}
export type Bus={power:boolean;materials:boolean;watts?:number;gas?:number;lastTransfer?:{time:number;key:Commodity;kg:number}}
export type ResourceNetwork={
  stores:Record<string,ResourceState>;params:Record<string,PhysicalProperties>;faults:FaultState[]
  layout:LayoutV2;doors:string[];buses:Record<string,Bus>;elapsed:number
}
export function faulty(net:ResourceNetwork,id:string,key:Fault){
  return net.faults.some(f=>f.id===id&&f.key===key&&!f.repaired&&net.elapsed>=f.start&&(f.end===null||net.elapsed<f.end))
}
export function maintenance(net:ResourceNetwork,id:string,key:Fault){
  return net.faults.some(f=>f.id===id&&f.key===key&&f.repaired&&f.end!==null&&net.elapsed<f.end)
}
export function atmosphere(r:ResourceState,p:PhysicalProperties){
  if(!p.volume){r.pressure=r.humidity=0;return}
  const k=r.temperature/p.volume
  r.pressure=k*(r.oxygen*259.84+r.nitrogen*296.8+r.co2*188.92+r.vapor*461.5)
  const temp=r.temperature-273.15
  const saturation=610.94*Math.exp(17.625*temp/(temp+243.04))
  r.humidity=r.vapor*461.5*k/saturation
}
export function stock(part:ModuleInstance,p:PhysicalProperties,crew=0):ResourceState{
  const cargo=part.model==='Tianzhou5'||part.model==='Logistics'
  const v=p.volume,life=part.model==='Tianhe'||part.model==='Wentian'||part.model==='Expansion'
  const r:ResourceState={
    propellant:p.propellant,charge:p.capacityKWh*3.6e6*.86,capacity:p.capacityKWh*3.6e6,generation:0,demand:0,served:0,lost:0,
    oxygen:v*.271,nitrogen:v*.893,co2:v*.001,vapor:v*.0088,temperature:295.15,pressure:0,humidity:0,
    water:cargo?1300:life?292:v?48:0,food:cargo?980:life?220:v?15:0,science:cargo?1520:65,
    spares:cargo?840:28,waste:0,crew,settings:{...baseSettings,tracker:hasWings(part.model),life,scrubber:life,oxygen:life,cooling:true,recycling:life,
      ...{experiment:false}},devices:{},tracking:0,shade:0,exportedWatts:0,airRate:0,waterRate:0,foodRate:0,oxygenRate:0,fuelRate:0,fuelSpent:0
  }
  atmosphere(r,p)
  return r
}
export function totalMass(s:ResourceState,p:PhysicalProperties){
  return p.dryMass+s.propellant+s.oxygen+s.nitrogen+s.co2+s.vapor+s.waste+s.food+s.water+s.science+s.spares+s.crew*75
}
export function clusters(net:ResourceNetwork,route:'power'|'air'|'materials'){
  const parents=new Map(net.layout.instances.map(i=>[i.id,i.id]))
  function find(id:string):string{
    const p=parents.get(id)!
    if(id===p)return id
    const root=find(p)
    parents.set(id,root)
    return root
  }
  for(const l of net.layout.links){
    const a=parentId(l.host),b=parentId(l.guest)
    if(route==='air'){
      if(![l.host,l.guest].every(k=>net.doors.includes(k)&&
        portList(instance(net.layout,parentId(k))).some(p=>p.key===k&&p.walkable)))continue
    }else if(!net.buses[l.host]?.[route])continue
    parents.set(find(b),find(a))
  }
  const map=new Map<string,string[]>()
  for(const id of parents.keys()){
    const key=find(id)
    if(!map.has(key))map.set(key,[])
    map.get(key)!.push(id)
  }
  return [...map.values()]
}
export function transfer(net:ResourceNetwork,from:string,to:string,key:Commodity,kg:number){
  if(!Object.hasOwn(commodityNames,key)||!net.stores[from]||!net.stores[to]||from===to||!(kg>0)||!Number.isFinite(kg))
    throw Error('需要两个不同的在场舱船和正数数量')
  if(net.stores[from][key]<kg)throw Error('来源库存不足')
  if(!clusters(net,'materials').some(group=>group.includes(from)&&group.includes(to)))throw Error('物资通路未连接')
  if(key==='oxygen'&&!net.params[to].volume)throw Error('目标没有密封容积')
  net.stores[from][key]-=kg;net.stores[to][key]+=kg
  for(const l of net.layout.links){
    const side=branch(net,l.host)
    if(side.has(from)===side.has(to))continue
    net.buses[l.host].lastTransfer={time:net.elapsed,key,kg:side.has(from)?kg:-kg}
  }
  for(const id of [from,to])atmosphere(net.stores[id],net.params[id])
}
export function shadows(net:ResourceNetwork,poses:Map<string,Matrix4>,sunById:ReadonlyMap<string,Vector3>){
  const panels=new Map<string,ReturnType<typeof obstacles>>()
  for(const item of net.layout.instances){
    const world=poses.get(item.id)!,r=net.stores[item.id]
    if(!hasWings(item.model)){
      panels.set(item.id,obstacles(item,world))
      continue
    }
    const localSun=sunById.get(item.id)!.clone().transformDirection(world.clone().invert())
      .applyAxisAngle(new Vector3(1,0,0),-(item.wingTilt??0)*Math.PI/180)
    const sine=wingAxis(item.model)==='x'?localSun.y:-localSun.x
    // During load shedding or motor service the joint holds the last angle.
    if(r.settings.tracker&&r.settings.power&&r.devices.tracker?.state!=='待机'&&
      !maintenance(net,item.id,'wing')&&item.deployed!==false)r.tracking=Math.atan2(sine,localSun.z)
    const boxes=obstacles({...item,wingTilt:0},world)
    const turn=world.clone().multiply(wingMatrix({...item,deployed:true},r.tracking)).multiply(world.clone().invert())
    for(const b of boxes)if(b.part.startsWith('太阳翼')){
      b.box.center.applyMatrix4(turn)
      b.box.rotation.premultiply(new Matrix3().setFromMatrix4(turn))
    }
    panels.set(item.id,boxes)
  }
  for(const item of net.layout.instances){
    const id=item.id,r=net.stores[id],p=net.params[id],world=poses.get(id)!
    const sun=sunById.get(id)!
    const localSun=sun.clone().transformDirection(world.clone().invert())
    localSun.applyAxisAngle(new Vector3(1,0,0),-(item.wingTilt??0)*Math.PI/180)
    const axle=wingAxis(item.model)
    const sine=axle==='x'?localSun.y:-localSun.x
    const cosine=Math.max(0,Math.cos(r.tracking)*localSun.z+Math.sin(r.tracking)*sine)
    const samples=panels.get(id)!.filter(b=>b.part.startsWith('太阳翼'))
    let blocked=0,total=0
    for(const {box} of samples){
      const ext=box.halfSize
      const along=ext.x>ext.y?'x':'y'
      for(const f of [-.8,-.4,0,.4,.8]){
        const point=new Vector3();point[along]=ext[along]*f
        point.applyMatrix3(box.rotation).add(box.center)
        const ray=new Ray(point,sun)
        total++
        for(const [other,bounds] of panels){
          if(bounds.some(b=>(other!==id||!b.part.startsWith('太阳翼'))&&b.box.intersectsRay(ray))){blocked++;break}
        }
      }
    }
    r.shade=total?blocked/total:0
    r.generation=p.solarArea*p.activeFraction*p.efficiency*p.panelFlux*cosine*(1-r.shade)*
      (item.deployed===false||faulty(net,id,'wing')||maintenance(net,id,'wing') ? .12:1)
  }
}

function loads(net:ResourceNetwork,id:string){
  const r=net.stores[id],p=net.params[id],s=r.settings
  const items:Record<string,Device>={}
  function use(k:string,name:string,w:number,priority:number,fault?:Fault,enabled=!!s[k]){
    const f=fault&&faulty(net,id,fault)
    const unavailable=f&&['oxygen','comms','joint','hatch'].includes(fault!)
    const state:DeviceState=!enabled?'关闭':unavailable?'故障':f?'降级':s.power||priority===0?'正常':'待机'
    const repairing=fault&&maintenance(net,id,fault)
    items[k]={name,priority,state:repairing?'维修中':state,watts:repairing||['关闭','故障','待机'].includes(state)?0:w}
  }
  use('bus','平台与应急电源',p.baseLoad*.64,0,undefined,true)
  use('comms','通信',p.baseLoad*.08,2,'comms',true)
  use('cooling','热控',p.baseLoad*.18,1,'cooling')
  use('fan','通风机',p.volume?76:0,1)
  use('oxygen','电解制氧',560,1,'oxygen')
  use('scrubber','二氧化碳处理',310,1,'scrubber')
  use('recycling','水回收',290,2)
  use('lighting','照明',125*Number(s.brightness),3)
  use('screen','工作显示器',68,3)
  use('lamp','阅读灯',12,3)
  use('heater','食品加热器',630,4)
  use('exercise','锻炼器材',60+175*Number(s.resistance),4)
  use('glove','手套箱',164,4)
  use('materials','材料柜',690,4)
  use('fluid','流体柜',720,4)
  use('platform','转移平台',184,3)
  use('experiment','实验负载',faulty(net,id,'load')?42000:2200,5,'load',!!s.experiment||faulty(net,id,'load'))
  use('hatch','舱门控制',24,1,'hatch',p.volume>0)
  use('joint','机械臂控制',85,3,'joint',!!net.layout.arm)
  use('water','水箱液位计',4,2,undefined,!!s.water&&p.volume>0)
  if(hasWings(instance(net.layout,id).model))use('tracker','对日跟踪',32,2,'wing')
  use('storage','储能监控',18,1,'battery',true)
  r.devices=items
}
function allocate(net:ResourceNetwork,ids:string[],generation:Record<string,number>,dt:number){
  const all=ids.map(i=>net.stores[i])
  const solar=ids.reduce((sum,id)=>sum+generation[id],0)
  const outputs=all.map((r,i)=>Math.min(r.capacity/4200,r.charge*net.params[ids[i]].dischargeEfficiency/Math.max(1e-6,dt)))
  const discharge=outputs.reduce((x,y)=>x+y,0)
  let budget=solar+discharge
  const pending=all.flatMap(r=>Object.values(r.devices).map(device=>({device,r}))).sort((a,b)=>a.device.priority-b.device.priority)
  let spent=0
  for(const r of all)r.served=r.demand=r.lost=0
  for(const {device,r} of pending){
    r.demand+=device.watts
    if(device.watts>budget+.00001){
      device.state='待机';continue
    }
    spent+=device.watts;r.served+=device.watts;budget-=device.watts
  }
  const surplus=solar-spent
  if(surplus>=0){
    const incoming=all.map((r,i)=>Math.min(r.capacity/5400,(r.capacity-r.charge)/(net.params[ids[i]].chargeEfficiency*Math.max(1e-6,dt))))
    const rate=incoming.reduce((x,y)=>x+y,0)
    all.forEach((r,i)=>{
      const load=rate>0?Math.min(rate,surplus)*incoming[i]/rate:0
      const shed=solar>0?Math.max(0,surplus-rate)*generation[ids[i]]/solar:0
      r.charge+=load*net.params[ids[i]].chargeEfficiency*dt
      r.exportedWatts=generation[ids[i]]-shed-r.served-load
    })
  }else if(discharge>0)all.forEach((r,i)=>{
    const provided=(-surplus)*outputs[i]/discharge
    r.charge-=provided*dt/net.params[ids[i]].dischargeEfficiency
    r.exportedWatts=generation[ids[i]]+provided-r.served
  })
  all.forEach(r=>{r.charge=Math.max(0,Math.min(r.capacity,r.charge));r.lost=r.demand-r.served})
}
function running(r:ResourceState,k:string){return ['正常','降级'].includes(r.devices[k]?.state)}
function support(net:ResourceNetwork,id:string,dt:number){
  const r=net.stores[id],p=net.params[id]
  if(!p.volume)return
  const mass=dt*r.crew/day
  const consume=(key:Commodity,n:number)=>{const used=Math.min(r[key],n);r[key]-=used;return used}
  const eaten=consume('food',mass*p.foodPerDay),water=consume('water',mass*p.waterPerDay),o=consume('oxygen',mass*p.oxygenPerDay)
  const co2=Math.min(mass*p.carbonPerDay,o+eaten),vapor=Math.min(water,mass*p.vaporPerDay)
  r.co2+=co2;r.vapor+=vapor
  r.waste+=eaten+water+o-co2-vapor
  if(running(r,'oxygen')){
    const oxygen=Math.min(p.oxygenProduction*dt/day,Math.max(0,p.volume*.275-r.oxygen),r.water*8/9)
    r.water-=oxygen*9/8;r.oxygen+=oxygen;r.waste+=oxygen/8
  }
  if(running(r,'scrubber')){
    const captured=Math.min(r.co2,p.carbonRemoval*dt/day*(faulty(net,id,'scrubber') ? .22:1))
    r.co2-=captured;r.waste+=captured
  }
  if(running(r,'recycling')){
    const condensed=Math.min(p.condensation*dt/day,Math.max(0,r.vapor-p.volume*.0084))
    r.vapor-=condensed;r.water+=condensed*p.recovery;r.waste+=condensed*(1-p.recovery)
  }
  const heat=r.served*.58+r.crew*p.crewHeat
  const maxCooling=(p.baseLoad+3900)*(faulty(net,id,'cooling') ? .24:1)
  const removal=running(r,'cooling')?Math.min(maxCooling,Math.max(0,heat+550*(r.temperature-295.15))):0
  r.temperature=Math.max(235,Math.min(390,r.temperature+(heat-removal)*dt/(p.dryMass*p.thermalCapacity)))
}
// Removing one link of the verified tree splits its network into two sets.
// Sum signed injections on the host side to obtain the flux across that cut.
function branch(net:ResourceNetwork,host:string){
  const group=new Set([parentId(host)])
  for(const id of group)for(const l of net.layout.links)if(l.host!==host){
    if(parentId(l.host)===id)group.add(parentId(l.guest))
    if(parentId(l.guest)===id)group.add(parentId(l.host))
  }
  return group
}
function flows(net:ResourceNetwork){
  for(const l of net.layout.links){
    const bag=net.buses[l.host],side=[...branch(net,l.host)]
    bag.watts=bag.power?side.reduce((n,id)=>n+net.stores[id].exportedWatts,0):0
    bag.gas=[l.host,l.guest].every(p=>net.doors.includes(p))?side.reduce((n,id)=>n+net.stores[id].airRate,0):0
  }
}
export function tickResources(net:ResourceNetwork,dt:number,light:number,raw:Record<string,number>){
  const before:Record<string,number[]>={}
  const solar:Record<string,number>={}
  for(const [id,r] of Object.entries(net.stores)){
    before[id]=[r.oxygen,r.water,r.food]
    r.capacity=net.params[id].capacityKWh*3.6e6*(faulty(net,id,'battery')||maintenance(net,id,'battery') ? .48:1)
    r.charge=Math.min(r.charge,r.capacity)
    loads(net,id)
    solar[id]=r.generation=raw[id]*light
  }
  for(const group of clusters(net,'power'))allocate(net,group,solar,dt)
  if(!dt){flows(net);return}
  for(const id of Object.keys(net.stores)){net.stores[id].airRate=0;support(net,id,dt)}
  for(const group of clusters(net,'air')){
    if(group.length===1)continue
    const volume=group.reduce((n,id)=>n+net.params[id].volume,0)
    if(!volume)continue
    const mix=1-Math.exp(-dt/26)
    for(const key of ['nitrogen','oxygen','co2','vapor'] as const){
      const total=group.reduce((n,id)=>n+net.stores[id][key],0)
      for(const id of group){
        const r=net.stores[id]
        const change=mix*(total*net.params[id].volume/volume-r[key])
        r[key]+=change;r.airRate-=change/dt
      }
    }
  }
  for(const [id,r] of Object.entries(net.stores)){
    atmosphere(r,net.params[id])
    const v=before[id]
    r.oxygenRate=(v[0]-r.oxygen)/dt;r.waterRate=(v[1]-r.water)/dt;r.foodRate=(v[2]-r.food)/dt
  }
  flows(net)
}
export function serviceDays(value:number,perSecond:number){
  return perSecond>1e-12?value/perSecond/day:Infinity
}
