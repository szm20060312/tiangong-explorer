import {v3Layout,verified,instance,peer,parentId,portList,type LayoutV3} from '../workspace.ts'
import {uid,database,transaction} from '../saves.ts'
import type {Frames} from '../layout.ts'
import {units,type ParameterKey} from './properties.ts'
import {faultNames,stock} from './resources.ts'
import {rates,type Journal,type SimulationSave,type SimulationState,type Telemetry} from './contracts.ts'
import {angularVelocity,modes} from './attitude.ts'
import {massFor,structure,rootOf} from './mechanics.ts'
import {missions} from './tasks.ts'
import {validateConfig,validateValue} from './engine.ts'

export function checkpoint(s:SimulationState,rows:Telemetry[],commands:Journal[],name:string,id=uid()):SimulationSave{
  const state=structuredClone(s)
  const config={...state.config,layout:v3Layout(state.config.layout)}
  return {id,version:3,kind:'simulation',updatedAt:new Date().toISOString(),name:name.trim().slice(0,100),
    state:{...state,config,layout:v3Layout(state.layout),playing:false},telemetry:rows.slice(),commands:commands.slice()}
}
function assertValid(ok:unknown):asserts ok{
  if(!ok)throw Error('模拟检查点不完整或已损坏，原任务已保留')
}
function validNumbers(v:unknown[],size:number){
  return Array.isArray(v)&&v.length===size&&v.every(Number.isFinite)
}
function safeObject(value:unknown,depth=0){
  assertValid(depth<32)
  if(value===null)return
  if(typeof value==='number')assertValid(Number.isFinite(value))
  if(typeof value==='object')for(const [key,child] of Object.entries(value)){
    assertValid(!['__proto__','constructor','prototype'].includes(key))
    safeObject(child,depth+1)
  }
}
export function restore(raw:unknown,frames:Frames){
  const file=raw as SimulationSave
  safeObject(file)
  assertValid(file?.version===3&&file.kind==='simulation'&&typeof file.name==='string'&&file.name.trim().length&&
    Number.isFinite(Date.parse(file.updatedAt))&&Array.isArray(file.commands)&&Array.isArray(file.telemetry))
  function read(layout:LayoutV3){
    assertValid(layout.schemaVersion===3)
    return verified({...structuredClone(layout),schemaVersion:2},frames)
  }
  const saved=structuredClone(file.state)
  const s:SimulationState={...saved,playing:false,pausedBy:'已恢复检查点',layout:read(saved.layout),
    config:{...saved.config,layout:read(saved.config.layout)}}
  validateConfig(s.config,frames)
  assertValid(Number.isFinite(s.elapsed)&&s.elapsed>=0&&Number.isFinite(s.utc)&&Math.abs(s.utc-s.config.epoch-s.elapsed)<.001&&rates.includes(s.rate)&&
    Number.isFinite(s.powerLoss)&&s.powerLoss>=0&&s.powerLoss<=s.elapsed+1e-6&&
    Number.isFinite(s.sampleTime)&&s.sampleTime>=0&&s.sampleTime<=s.elapsed+1e-6&&
    Number.isSafeInteger(s.events)&&s.events>=0&&Number.isFinite(s.illumination)&&s.illumination>=0&&s.illumination<=1&&
    ['sgp4','kepler','numerical'].includes(s.propagator)&&(s.propagator!=='sgp4'||s.config.initial.kind==='gp')&&
    typeof s.integrity==='number'&&s.mission.index===s.config.mission&&
    ['进行中','失败','完成'].includes(s.mission.result)&&Array.isArray(s.mission.steps)&&
    s.mission.steps.every((step,i)=>step===missions[s.mission.index].required[i])&&Array.isArray(s.log)&&
    s.log.every(k=>typeof k.message==='string'&&Number.isFinite(k.time))&&Array.isArray(s.alarms)&&
    s.alarms.every(k=>typeof k==='string')&&Array.isArray(s.doors)&&Array.isArray(s.faults))
  const ids=s.layout.instances.map(i=>i.id)
  const groups=structure(s.layout,frames)
  for(const [id,changes] of Object.entries(s.tuned??{})){
    assertValid(ids.includes(id)&&changes&&typeof changes==='object'&&!Array.isArray(changes))
    for(const [key,time] of Object.entries(changes)){
      assertValid(Object.hasOwn(units,key)&&typeof time==='number'&&Number.isFinite(new Date(time).getTime()))
    }
  }
  if(s.guidance){
    const g=s.guidance,a=s.approach
    assertValid(typeof g.capture==='boolean'&&typeof g.phase==='string'&&Number.isFinite(g.twist))
    for(const key of [g.host,g.guest]){
      assertValid(typeof key==='string'&&ids.includes(parentId(key))&&!peer(s.layout,key)&&
        portList(instance(s.layout,parentId(key))).some(port=>port.key===key))
    }
    assertValid(rootOf(s.layout,parentId(g.host))!==rootOf(s.layout,parentId(g.guest))&&a&&
      validNumbers(a.relative,3)&&validNumbers(a.velocity,3)&&
      [a.distance,a.angle,a.speed,a.spin].every(n=>Number.isFinite(n)&&n>=0))
  }else assertValid(!s.approach)
  assertValid(Object.keys(s.bodies).length===Object.keys(s.layout.roots).length&&
    (ids.length?Object.hasOwn(s.bodies,s.reference):s.reference==='')&&
    Object.keys(s.stores).length===ids.length&&Object.keys(s.params).length===ids.length)
  for(const id of ids){
    const r=s.stores[id],p=s.params[id]
    for(const key of Object.keys(units))validateValue(key as ParameterKey,p[key as ParameterKey])
    assertValid(validNumbers(p.axis,3)&&Math.abs(Math.hypot(...p.axis)-1)<1e-6)
    const defaults=stock(instance(s.layout,id),p)
    for(const [key,val] of Object.entries(defaults))if(typeof val==='number')
      assertValid(Number.isFinite(r[key as keyof typeof r]))
    assertValid(Number.isInteger(r.crew)&&r.crew>=0&&r.charge>=0&&r.charge<=r.capacity+.01&&r.temperature>0&&
      Math.min(r.propellant,r.food,r.water,r.oxygen,r.nitrogen,r.spares,r.science,r.vapor,r.waste,r.co2)>=0)
    for(const [key,val] of Object.entries(defaults.settings))assertValid(typeof r.settings[key]===typeof val)
    assertValid(r.devices?.bus&&Object.values(r.devices).every(d=>
      typeof d.name==='string'&&Number.isFinite(d.watts)&&d.watts>=0&&Number.isInteger(d.priority)&&
      ['正常','关闭','待机','降级','故障','维修中'].includes(d.state)))
  }
  for(const id of Object.keys(s.layout.roots)){
    const b=s.bodies[id]
    assertValid(b?.id===id&&Math.abs(b.utc-s.utc)<.01&&b.mass>0&&validNumbers(b.inertia,9)&&validNumbers(b.q,4)&&
      validNumbers(b.target,4)&&Math.abs(Math.hypot(...b.q)-1)<1e-7&&Math.abs(Math.hypot(...b.target)-1)<1e-6&&
      Object.hasOwn(modes,b.mode)&&[b.center,b.momentum,b.gyro,b.angularVelocity,b.position,b.velocity,b.torque].every(v=>validNumbers(v,3))&&
      Math.hypot(...b.position)>6378137&&Math.hypot(...b.velocity)<50000&&Math.hypot(...b.angularVelocity)<50)
    const expected=massFor(s,groups[id])
    const close=(x:number,y:number)=>Math.abs(x-y)<=1e-8*Math.max(1,Math.abs(y))
    assertValid(close(b.mass,expected.mass)&&b.center.every((v,i)=>close(v,expected.center.getComponent(i)))&&
      b.inertia.every((v,i)=>close(v,expected.inertia.elements[i]))&&
      b.angularVelocity.every((v,i)=>close(v,angularVelocity(b).getComponent(i))))
  }
  for(const f of s.faults)assertValid(ids.includes(f.id)&&Object.hasOwn(faultNames,f.key)&&Number.isFinite(f.start)&&
    (f.end===null||Number.isFinite(f.end)))
  for(const d of s.doors)assertValid(peer(s.layout,d))
  for(const {host} of s.layout.links)assertValid(typeof s.buses[host].power==='boolean'&&typeof s.buses[host].materials==='boolean')
  let lastSample=-1
  for(const row of file.telemetry){
    assertValid(row&&columns.every(k=>Number.isFinite(row[k]))&&row.time>=0&&
      row.time>=lastSample&&row.time<=s.elapsed+1e-6)
    lastSample=row.time
  }
  for(const row of file.commands)assertValid(Number.isFinite(row.time)&&row.time>=0&&typeof row.command?.type==='string')
  return {state:s,rows:file.telemetry,commands:file.commands}
}
export function archive(){
  // Once open, enqueue writes in the event handler itself. Waiting even for
  // a resolved promise can move the final pagehide write past document exit.
  let opened:IDBDatabase|undefined
  const db=database('tiangong-runs-v3').then(base=>opened=base).catch(()=>undefined)
  async function use<T>(action:(store:IDBObjectStore)=>IDBRequest<T>,mode:IDBTransactionMode='readwrite'){
    const base=opened??await db
    if(!base)throw Error('本机存储不可用，请导出 JSON')
    return transaction(base,action,mode)
  }
  return {
    save:(file:SimulationSave)=>use(store=>store.put(file)),
    remove:(id:string)=>use(store=>store.delete(id)),
    async list(){
      const files=await use<SimulationSave[]>(store=>store.getAll(),'readonly')
      return files.filter(f=>f.kind==='simulation'&&typeof f.updatedAt==='string').sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
    }
  }
}
const fields:Record<keyof Telemetry,string>={time:'T_s',altitude:'height_m',speed:'speed_m_s',light:'illumination',
    generation:'generated_W',demand:'requested_W',charge:'charge_J',capacity:'capacity_J',oxygen:'O2_kg',co2:'CO2_kg',
    water:'water_kg',food:'food_kg',fuel:'fuel_kg',pressure:'pressure_Pa',temperature:'temperature_K',mass:'mass_kg'}
const columns=Object.keys(fields) as (keyof Telemetry)[]
export function csv(rows:Telemetry[]){
  return [Object.values(fields).join(','),...rows.map(r=>columns.map(k=>r[k]).join(','))].join('\r\n')
}
export function download(name:string,value:unknown,format:'csv'|'json'='json'){
  const a=document.createElement('a')
  a.download=name+'.'+format
  const text=format==='csv'?'\ufeff'+String(value):JSON.stringify(value)
  a.href=URL.createObjectURL(new Blob([text],{type:format==='csv'?'text/csv;charset=utf-8':'application/json'}))
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),20000)
}
