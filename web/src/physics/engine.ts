import {Matrix4,Quaternion,type Vector3} from 'three'
import {pose,type Frames} from '../layout.ts'
import {hasWings} from '../catalog.ts'
import {addPart,instance,join,verified,portList,resolveLayout,parentId,checkClearance} from '../workspace.ts'
import {interlock,type DeviceId} from '../cabin/devices.ts'
import {ephemeris,sunlight,period} from '../orbit/earth.ts'
import {properties,units,type ParameterKey} from './properties.ts'
import {initialState,readGP,fromGP,integrate,kepler,vector,elements} from './trajectory.ts'
import {modes,quat,rotateBody} from './attitude.ts'
import {basis,initializeGroup,structure,renderPoses,updateMass,orientation,transition,planBurn,slew,propulsion,
  guide,relative,capture,depart,readyToLock,projected,type Structure} from './mechanics.ts'
import {faultNames,faulty,maintenance,shadows,tickResources,stock,transfer,commodityNames,atmosphere} from './resources.ts'
import {mark,missions,progress} from './tasks.ts'
import {rates,type RunConfig,type SimulationState,type Command} from './contracts.ts'
import {monitor,log,telemetry} from './monitor.ts'

export function validateValue(key:ParameterKey,n:number){
  if(!Object.hasOwn(units,key)||!Number.isFinite(n)||n>1e8||n<0||
    n<.01&&['dryMass','length','radius','isp','capacityKWh','chargeEfficiency','dischargeEfficiency','thermalCapacity'].includes(key)||
    ['efficiency','chargeEfficiency','dischargeEfficiency','activeFraction','recovery'].includes(key)&&n>1)
    throw Error('物理参数超出范围，请检查数值和单位')
}
export function validateConfig(c:RunConfig,frames:Frames){
  if(!c||!Number.isInteger(c.mission)||!missions[c.mission]||typeof c.name!=='string'||!c.name.trim()||
    !Number.isInteger(c.crew)||c.crew<0||c.crew>20||!['sgp4','kepler','numerical'].includes(c.propagator)||
    !['gp','elements','state'].includes(c.initial.kind)||c.propagator==='sgp4'&&c.initial.kind!=='gp'||
    !['j2','thirdBody','radiation','drag'].every(k=>typeof c.forces[k as keyof typeof c.forces]==='boolean'))throw Error('任务初值不完整')
  verified(c.layout,frames)
  for(const [id,data] of Object.entries(c.overrides)){
    instance(c.layout,id)
    for(const [key,n] of Object.entries(data))validateValue(key as ParameterKey,n!)
  }
  for(const item of c.incidents??[]){
    if(!hasWings(instance(c.layout,item.id).model)&&item.key==='wing')throw Error('此舱没有太阳翼')
    if(!Object.hasOwn(faultNames,item.key)||![item.start,item.duration].every(n=>Number.isFinite(n)&&n>=0))throw Error('故障计划无效')
  }
  return initialState(c.initial,c.epoch)
}
function fresh(config:RunConfig,frames:Frames){
  const base=validateConfig(config,frames)
  const layout=structuredClone(config.layout)
  const reference=Object.hasOwn(layout.roots,'Tianhe')?'Tianhe':Object.keys(layout.roots)[0]??''
  const s:SimulationState={layout,config,reference,utc:config.epoch,elapsed:0,bodies:{},stores:{},params:{},doors:[],
    buses:{},faults:[],illumination:0,propagator:config.propagator,events:0,sampleTime:0,rate:1,playing:false,pausedBy:'准备就绪',
    log:[],alarms:[],mission:{index:config.mission,steps:[],summary:'',startedAt:base.utc,result:'进行中'},integrity:1,powerLoss:0}
  const groups=structure(layout,frames)
  let aboard=false
  for(const item of layout.instances){
    const id=item.id,p=s.params[id]={...properties(item.model),...config.overrides[id]}
    const crew:number=!aboard&&p.volume?config.crew:0
    const r=s.stores[id]=stock(item,p,crew)
    Object.assign(r.settings,layout.equipment?.[id])
    aboard||=!!crew
  }
  for(const link of layout.links){
    s.buses[link.host]={power:true,materials:true}
    if([link.host,link.guest].every(k=>portList(instance(layout,parentId(k))).some(p=>p.key===k&&p.walkable)))s.doors.push(link.host,link.guest)
  }
  for(const id of [reference,...Object.keys(groups).filter(k=>k!==reference)].filter(Boolean))initializeGroup(s,groups,base,id)
  for(const {id,key,start,duration} of config.incidents??[])s.faults.push({id,key,start,end:duration?start+duration:null})
  if(config.mission===9)s.faults.push({id:'Tianhe',key:'oxygen',start:0,end:null})
  if(config.mission===5)s.mission.target=period(vector(base.position),vector(base.velocity))
  if(config.mission===6)s.mission.target=elements(vector(base.position),vector(base.velocity)).a+500
  log(s,'创建任务 · '+config.name)
  renderPoses(s)
  return s
}

export class Simulation{
  s:SimulationState
  frames:Frames
  groups:Structure
  gp?:ReturnType<typeof readGP>
  constructor(config:RunConfig,frames:Frames,restored?:SimulationState){
    this.frames=frames
    this.s=restored??fresh(structuredClone(config),frames)
    this.groups=structure(this.s.layout,frames)
    if(config.initial.kind==='gp')this.gp=readGP(config.initial.data)
    this.s.playing=false
    // A validated checkpoint already has the solved instruments and resource
    // flows. Re-evaluating it with dt=0 can change the load-shed decision.
    if(!restored)this.update(0)
  }
  update(dt:number){
    const s=this.s,ref=s.bodies[s.reference]
    if(!ref)return
    renderPoses(s)
    const poses=resolveLayout(s.layout,this.frames)
    if(Object.keys(s.bodies).length>1)checkClearance(s.layout,poses)
    const sun=ephemeris(s.utc).sun,axes=basis(ref).invert()
    const directions=new Map<string,Vector3>()
    for(const body of Object.values(s.bodies)){
      const p=vector(body.position),fraction=sunlight(p,sun)
      const direction=sun.clone().sub(p).normalize().applyQuaternion(axes)
      if(body===ref)s.illumination=fraction
      for(const {id} of this.groups[body.id]){
        directions.set(id,direction)
        s.stores[id].illumination=fraction
      }
    }
    const settle=(interval:number)=>{
      shadows(s,poses,directions)
      const raw=Object.fromEntries(Object.entries(s.stores).map(([id,r])=>[id,r.generation*r.illumination!]))
      tickResources(s,interval,1,raw)
      // Count only the interval just served. The instantaneous display pass
      // at an event boundary may use different devices and a different load.
      if(interval>0&&Object.values(s.stores).some(r=>r.lost>.01))s.powerLoss+=interval
    }
    // A slice ending exactly at an event belongs to the previous state.
    // Post the new instrument readings only after closing that ledger.
    const end=s.elapsed
    if(dt>0&&s.faults.some(e=>e.start===end||e.end===end)){
      s.elapsed=end-dt/2
      try{settle(dt)}finally{s.elapsed=end}
      settle(0)
    }else settle(dt)
    updateMass(s,this.groups)
    if(s.guidance){
      relative(s,s.guidance,this.groups,this.frames)
      if(dt>0&&s.guidance.capture&&readyToLock(s.approach!))this.lock()
    }
    monitor(s,dt);progress(s)
  }
  lock(){
    const s=this.s,{host,guest}=s.guidance!
    this.groups=capture(s,this.groups,this.frames)
    log(s,'接合锁紧 · '+host+' ↔ '+guest)
    s.playing=false;s.pausedBy='已接合，电力与物资已接通，通道门关闭'
  }
  // Integrate to the next physical event rather than skipping over a scheduled failure.
  interval(left:number){
    const s=this.s,free=Object.values(s.bodies)
    let dt=Math.min(left,s.guidance?.capture ? .2:10)
    for(const event of s.faults)for(const t of [event.start,event.end]){
      if(t!==null&&t>s.elapsed+1e-8)dt=Math.min(dt,t-s.elapsed)
    }
    for(let i=0;i<free.length;i++)for(let j=0;j<i;j++){
      const distance=vector(free[i].position).distanceTo(vector(free[j].position))
      const speed=vector(free[i].velocity).distanceTo(vector(free[j].velocity))
      if(distance<100){
        if(s.rate>10)s.rate=10
        dt=Math.min(dt,.5,.08/Math.max(speed,.01))
      }else dt=Math.min(dt,(distance-80)/Math.max(speed,.01))
    }
    return dt
  }
  step(dt:number){
    const s=this.s
    const previous=Object.fromEntries(Object.entries(s.stores).map(([id,r])=>[id,r.fuelSpent]))
    const sun=ephemeris(s.utc+dt/2).sun
    const autopilot=s.guidance?.capture?guide(s,this.groups,this.frames,dt):undefined
    for(const body of Object.values(s.bodies)){
      const id=body.id,parts=this.groups[id]
      const prop=propulsion(s,body)
      const torque=rotateBody(body,dt,sun,true,autopilot?.id===id?autopilot.target:undefined,prop.fuel>0,s.params[id])
      if(torque>1e-10)prop.consume(Math.min(prop.fuel,torque/(prop.exhaust*2)))
      const next=s.propagator==='sgp4'&&id===s.reference?fromGP(this.gp!,s.utc+dt):
        s.propagator==='kepler'?kepler(body,dt):integrate(body,dt,projected(s,body,parts,sun),s.config.forces)
      Object.assign(body,next)
    }
    s.elapsed+=dt
    for(const f of s.faults)for(const when of [f.start,f.end])
      if(when!==null&&Math.abs(when-s.elapsed)<1e-8)s.elapsed=when
    s.utc=s.config.epoch+s.elapsed
    for(const body of Object.values(s.bodies))body.utc=s.utc
    for(const [id,r] of Object.entries(s.stores))r.fuelRate=(r.fuelSpent-previous[id])/dt
    this.update(dt)
  }
  advance(seconds:number,force=false){
    const s=this.s,start=s.elapsed
    if(!Number.isFinite(seconds)||seconds<0||!s.reference)throw Error('请先加入航天器并选择有效时长')
    const initialRate=s.rate
    for(let left=seconds,n=0;left>1e-8&&(force||s.playing)&&n<1024;n++){
      const dt=this.interval(left)
      const backup=Object.keys(s.bodies).length>1?structuredClone(s):null
      try{this.step(dt)}catch(e){
        if(!backup)throw e
        this.s=backup;this.groups=structure(backup.layout,this.frames)
        backup.playing=false;backup.rate=1
        backup.pausedBy='已停在上个安全位置 · '+(e as Error).message
        backup.guidance=undefined;backup.approach=undefined
        log(backup,backup.pausedBy,'alarm')
        break
      }
      left-=dt
      if(!s.playing&&!force||s.rate!==initialRate||s.integrity<=0||s.mission.result!=='进行中'&&s.mission.index)break
    }
    return this.s.elapsed-start
  }
  command(c:Command){
    const old=structuredClone(this.s)
    try{
      this.apply(c)
      if(!['pause','play','warp','step','inspect','predict'].includes(c.type))this.update(0)
    }catch(e){this.s=old;this.groups=structure(old.layout,this.frames);throw e}
  }
  apply(c:Command){
    const s=this.s,l=s.layout
    const locate=(id:string)=>instance(l,id)
    const get=(id:string)=>{
      if(!Object.hasOwn(s.bodies,id))throw Error('请选择组合体')
      return s.bodies[id]
    }
    switch(c.type){
      case 'reset':
        this.s=fresh(s.config,this.frames);this.groups=structure(this.s.layout,this.frames)
        return
      case 'play':
      case 'step':
        if(!s.reference)throw Error('空白场景需要先加入首个舱船')
        if(s.integrity<=0||s.mission.result!=='进行中')throw Error('本次运行已结束，请重置或恢复检查点')
        s.pausedBy='';s.playing=c.type==='play'
        if(c.type==='step')this.advance(1,true)
        return
      case 'pause':s.playing=false;s.pausedBy='手动暂停';return
      case 'warp':
        if(!rates.includes(c.rate))throw Error('时间倍率无效')
        s.rate=Math.min(c.rate,s.guidance?.capture?5:3600);return
      case 'inspect':return
      case 'insert':{
        if(s.config.mission||!c.at.every(Number.isFinite)||Math.hypot(...c.at)>1e5)throw Error('仅自由运行可新增舱船，范围 100 km')
        s.layout=verified(addPart(l,c.model,pose(new Matrix4().makeTranslation(...c.at))),this.frames)
        const item=s.layout.instances.at(-1)!,id=item.id,p=s.params[id]=properties(item.model)
        s.stores[id]=stock(item,p,p.volume&&!Object.values(s.stores).some(r=>r.crew)?s.config.crew:0)
        this.groups=structure(s.layout,this.frames)
        const base=s.bodies[s.reference]??initialState(s.config.initial,s.utc)
        if(!s.reference)s.reference=id
        initializeGroup(s,this.groups,base,id)
        log(s,'加入 '+item.name);return
      }
      case 'mode':{
        const body=get(c.id)
        if(!Object.hasOwn(modes,c.mode))throw Error('定向模式无效')
        body.mode=c.mode
        body.target=c.mode==='nadir'?quat(basis(body).invert().multiply(orientation(body))):body.q
        log(s,c.id+' · '+modes[c.mode]);return
      }
      case 'attitude':slew(get(c.id),c.rate,s);log(s,c.id+' · 角速度调整，切至自由漂移');return
      case 'predict':
      case 'burn':{
        const b=get(c.id),{forecast,velocity}=planBurn(s,c.id,c.dv)
        s.prediction=forecast
        if(c.type==='predict')return
        if(forecast.after[1]<100000||forecast.after[4]>=1)throw Error('机动后的近地点或离心率超出模型范围')
        if(c.id===s.reference)transition(s)
        propulsion(s,b).consume(forecast.cost)
        b.velocity=velocity;b.deltaV+=Math.hypot(...c.dv)
        s.lastBurn=forecast;s.prediction=undefined
        if(s.mission.index===6&&c.id===s.reference&&Math.abs(forecast.after[0]-s.mission.target!)<=100)mark(s,'达到目标半长轴')
        log(s,c.id+' · 机动 '+Math.hypot(...c.dv).toFixed(3)+' m/s，消耗 '+forecast.cost.toFixed(3)+' kg')
        return
      }
      case 'monitor':
      case 'capture':
      case 'approach':{
        if(!Number.isFinite(c.twist))throw Error('需指定滚转角')
        join(l,c.host,c.guest,c.twist,this.frames)
        s.guidance={host:c.host,guest:c.guest,twist:c.twist,capture:c.type==='approach',phase:'监视'}
        const {b}=relative(s,s.guidance,this.groups,this.frames)
        if(c.type==='capture')this.lock()
        if(c.type==='approach'){
          if(b.id===s.reference)throw Error('请将参考站设为接收端')
          if(s.approach!.distance>500)throw Error('近距离引导范围为 500 m')
          transition(s);s.rate=Math.min(s.rate,5);s.playing=true;s.pausedBy=''
          log(s,'自动接近 · '+c.guest+' → '+c.host)
        }
        return
      }
      case 'cancelGuidance':s.guidance=undefined;s.approach=undefined;log(s,'已解除引导，自由飞行');return
      case 'depart':
        this.groups=depart(s,c.port,this.frames)
        log(s,'分离 · '+c.port+' · 初始相对速度 0.12 m/s');return
      case 'transfer':{
        transfer(s,c.from,c.to,c.key,c.kg)
        if(c.kg>=50&&['food','water'].includes(c.key)&&locate(c.from).model==='Tianzhou5'&&c.to==='Tianhe')mark(s,'补给完成')
        if(c.kg>=1&&c.key==='spares'&&locate(c.to).model==='Xuntian')mark(s,'维护补给')
        log(s,locate(c.from).name+' → '+locate(c.to).name+' · '+commodityNames[c.key]+' '+c.kg+' kg');return
      }
      case 'bus':{
        if(!Object.hasOwn(s.buses,c.port)||!['power','materials'].includes(c.route))throw Error('通路不存在')
        s.buses[c.port][c.route]=c.value
        log(s,c.port+(c.route==='power'?' 电力':' 物资')+(c.value?' 接通':' 断开'));return
      }
      case 'door':{
        const link=l.links.find(p=>[p.host,p.guest].includes(c.port))
        if(!link)throw Error('没有相连的通道')
        const pair=[link.host,link.guest]
        for(const port of pair){
          const id=parentId(port)
          if(!portList(locate(id)).some(p=>p.key===port&&p.walkable))throw Error('该接口没有气密通道')
          const r=s.stores[id]
          if(faulty(s,id,'hatch')||r.devices.hatch?.state!=='正常'||c.open&&r.settings.airlock)throw Error('舱门关闭联锁或设备不可用')
        }
        const changing=c.paired?pair:[c.port]
        s.doors=s.doors.filter(k=>!changing.includes(k))
        if(c.open)s.doors.push(...changing)
        log(s,c.port+(c.open?' 通道开启':' 通道关闭'));return
      }
      case 'wing':{
        const p=locate(c.id)
        if(!hasWings(p.model))throw Error('此舱没有太阳翼')
        p.deployed=c.deployed
        verified(l,this.frames);log(s,p.name+(c.deployed?' · 太阳翼展开':' · 太阳翼收拢'));return
      }
      case 'device':{
        const id=c.id,name=locate(id).name,r=s.stores[id],k=c.key
        if(k==='tracker'&&!hasWings(locate(id).model))throw Error('此舱没有太阳翼')
        if(!Object.hasOwn(r.settings,k)||typeof c.value!==typeof r.settings[k]||
          typeof c.value==='number'&&!(c.value>=0&&c.value<=1))throw Error('无效设备设置')
        const reason=interlock(r.settings,k as DeviceId,!!c.value,s.doors.some(p=>parentId(p)===id))
        if(reason)throw Error(reason)
        if(['维修中','故障'].includes(r.devices[k]?.state))throw Error('设备当前不可用')
        r.settings[k]=c.value
        l.equipment??={};l.equipment[id]={...r.settings}
        log(s,name+' · '+(r.devices[k]?.name??k)+' '+(typeof c.value==='boolean'?(c.value?'开':'关'):c.value));return
      }
      case 'fault':{
        const name=locate(c.id).name
        if(c.key==='wing'&&!hasWings(locate(c.id).model))throw Error('此舱没有太阳翼')
        if(!Object.hasOwn(faultNames,c.key)||![c.delay,c.duration].every(n=>Number.isFinite(n)&&n>=0))throw Error('故障参数无效')
        const start=s.elapsed+c.delay
        s.faults.push({id:c.id,key:c.key,start,end:c.duration?start+c.duration:null})
        if(s.config.layout.instances.some(p=>p.id===c.id)){
          s.config.incidents??=[]
          s.config.incidents.push({id:c.id,key:c.key,start,duration:c.duration})
        }
        log(s,name+' · 设定 '+faultNames[c.key]+' · T+'+start.toFixed(1)+' s');return
      }
      case 'repair':{
        const name=locate(c.id).name,r=s.stores[c.id]
        if(!faulty(s,c.id,c.key))throw Error('未发生该故障')
        if(c.key!=='comms'&&['维修中','故障'].includes(r.devices.comms?.state))throw Error('请先恢复通信')
        if(r.spares<1)throw Error('维修至少需要 1 kg 备件')
        r.spares--;r.waste++
        for(const f of s.faults)if(f.id===c.id&&f.key===c.key&&f.start<=s.elapsed&&!f.repaired&&(f.end===null||f.end>s.elapsed)){
          f.repaired=true;f.end=s.elapsed+60
        }
        log(s,name+' · 维修 '+faultNames[c.key]+' · 60 s 后完成');return
      }
      case 'arm':{
        if(s.playing||l.instances.some(i=>faulty(s,i.id,'joint')||maintenance(s,i.id,'joint')))throw Error('请暂停模拟并排除机械臂故障或等待维修完成')
        if(JSON.stringify(l.links)!==JSON.stringify(c.layout.links)||JSON.stringify(l.instances)!==JSON.stringify(c.layout.instances))
          throw Error('机械臂作业期间构型已更新')
        s.layout=verified({...l,arm:c.layout.arm,roots:c.layout.roots},this.frames)
        this.groups=structure(s.layout,this.frames)
        const ref=s.bodies[s.reference],base=basis(ref)
        const anchor=vector(ref.position).sub(vector(ref.center).applyQuaternion(orientation(ref)))
        for(const [id,root] of Object.entries(s.layout.roots)){
          const b=get(id),q=base.clone().multiply(new Quaternion().fromArray(root.rotation))
          b.position=vector(root.translation).applyQuaternion(base).add(anchor).add(vector(b.center).applyQuaternion(q)).toArray()
          b.q=quat(q)
          if(b.mode==='nadir')b.target=root.rotation
        }
        if(c.action==='grip'&&c.key==='cargo'&&s.layout.arm?.grip?.id==='cargo')mark(s,'抓取载荷')
        if(c.action==='drop'&&c.key==='outside'&&s.layout.arm?.stations.cargo==='outside')mark(s,'安装载荷')
        if(c.action)log(s,'机械臂 · '+c.action+' · '+(c.key??''))
        return
      }
      case 'parameter':{
        validateValue(c.key,c.value)
        const id=c.id,name=locate(id).name,r=s.stores[id]
        if(c.key==='volume'&&r.crew&&!c.value)throw Error('有乘员的舱段需保留密封容积')
        s.params[id][c.key]=c.value
        s.tuned??={};s.tuned[id]??={};s.tuned[id][c.key]=Date.now()
        if(c.key==='propellant')r.propellant=c.value
        atmosphere(r,s.params[id]);log(s,name+' · D 级参数 '+c.key+' = '+c.value+' '+units[c.key])
        return
      }
      default:throw Error('不支持的操作')
    }
  }
  diagnostic(id:string,key:ParameterKey,factor:number){
    const item=instance(this.s.layout,id)
    const before=telemetry(this.s)
    const copy=new Simulation(this.s.config,this.frames,structuredClone(this.s))
    copy.command({type:'parameter',id,key,value:copy.s.params[id][key]*factor})
    const modified=telemetry(copy.s)
    const delta=(modified.generation-before.generation)/1000
    const a=copy.s.bodies[copy.s.reference]
    const burn=planBurn(copy.s,a.id,[0,1,0])
    return item.name+' ×'+factor.toFixed(2)+' · Δ质量 '+(modified.mass-before.mass).toFixed(1)+' kg · Δ发电 '+
      delta.toFixed(2)+' kW · Δ需求 '+(modified.demand-before.demand).toFixed(0)+' W · 1 m/s 需 '+burn.forecast.cost.toFixed(3)+' kg'
  }
}
