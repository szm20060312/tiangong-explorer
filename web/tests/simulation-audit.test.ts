import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {earthRadius,ephemeris,mu,sunlight} from '../src/orbit/earth.ts'
import {Simulation} from '../src/physics/engine.ts'
import {telemetry} from '../src/physics/monitor.ts'
import {checkpoint,restore} from '../src/physics/records.ts'
import {tickResources} from '../src/physics/resources.ts'
import {vector} from '../src/physics/trajectory.ts'
import {sourceFor} from '../src/simulation/instruments.ts'
import {approach,config,frames,simulate} from './support/simulation.ts'

function close(actual:number,expected:number,tolerance=1e-9){
  assert.ok(Math.abs(actual-expected)<tolerance,`${actual} 与 ${expected} 相差超过 ${tolerance}`)
}

function saved(run:Simulation){
  return checkpoint(run.s,[telemetry(run.s)],[],'审核检查点')
}

function resume(run:Simulation){
  const {state}=restore(JSON.parse(JSON.stringify(saved(run))),frames)
  return new Simulation(state.config,frames,state)
}

test('任务 01 问天撤离后不再计为就位',()=>{
  const run=simulate(1)
  approach(run,'wentianSide','Wentian-1')
  assert.deepEqual(run.s.mission.steps,['问天就位'])
  run.command({type:'depart',port:'Tianhe/wentianSide'})
  assert.deepEqual(run.s.mission.steps,[])
  assert.equal(run.s.mission.result,'进行中')
})

test('任务 02 交会中恢复检查点，重新启动后锁紧时刻和遥测均与连续运行一致',()=>{
  const run=simulate(2)
  run.command({type:'approach',host:'Tianhe/forward',guest:'Shenzhou-1/dock',twist:0})
  run.advance(23)
  assert.ok(run.s.approach!.distance>1&&run.s.approach!.distance<22)
  const copy=resume(run)
  assert.equal(copy.s.playing,false)
  assert.deepEqual(copy.s.guidance,run.s.guidance)
  assert.deepEqual(copy.s.approach,run.s.approach)
  copy.command({type:'play'})
  for(const sim of [run,copy]){
    sim.advance(150)
    assert.equal(sim.s.mission.result,'完成')
    assert.equal(Object.keys(sim.s.bodies).length,1)
    assert.equal(sim.s.guidance,undefined)
  }
  assert.deepEqual(telemetry(copy.s),telemetry(run.s))
})

test('任务 03 只有新飞船留站时撤离原船才能完成轮换',()=>{
  const run=simulate(3)
  approach(run,'forward','Shenzhou-1')
  assert.deepEqual(run.s.mission.steps,['载人船接合'])
  const valid=resume(run)
  valid.command({type:'depart',port:'Tianhe/nadir'})
  assert.equal(valid.s.mission.result,'完成')
  run.command({type:'depart',port:'Tianhe/forward'})
  run.command({type:'depart',port:'Tianhe/nadir'})
  assert.notEqual(run.s.mission.result,'完成')
  assert.deepEqual(run.s.mission.steps,[])
})

test('任务 07 关节维修期间拒绝动作，满 60 秒后才可恢复操作',()=>{
  const run=simulate(7)
  const action=()=>run.command({type:'arm',layout:run.s.layout})
  run.command({type:'fault',id:'Tianhe',key:'joint',delay:0,duration:0})
  run.command({type:'repair',id:'Tianhe',key:'joint'})
  run.advance(59,true)
  assert.equal(run.s.stores.Tianhe.devices.joint.state,'维修中')
  assert.throws(action,/机械臂|维修/)
  run.advance(1,true)
  assert.doesNotThrow(action)
})

// Three 12 kWh batteries can deliver about 30.9 kW. This covers the baseline
// load (19.7 kW), but the extra 42 kW experiment cannot be supplied.
function energyTask(delay:number){
  const c=config(5)
  for(const {id} of c.layout.instances)c.overrides[id]={solarArea:0,capacityKWh:12}
  const run=new Simulation(c,frames)
  run.command({type:'fault',id:'Tianhe',key:'load',delay,duration:10})
  run.command({type:'play'})
  return run
}

test('延时故障刚触发时告警，前十秒正常供电不计入任务中断',()=>{
  const run=energyTask(10),before=telemetry(run.s)
  run.advance(10)
  const after=telemetry(run.s)
  close((before.charge-after.charge)*.94,10*before.demand,1e-5)
  assert.equal(after.demand-before.demand,42000)
  assert.equal(run.s.stores.Tianhe.lost,42000)
  assert.equal(run.s.playing,false)
  assert.equal(run.s.powerLoss,0)
  assert.equal(run.s.mission.result,'进行中')
})

test('故障刚解除时仍记入此前整段的供电中断',()=>{
  const run=energyTask(0)
  assert.equal(run.s.stores.Tianhe.lost,42000)
  run.advance(10)
  assert.equal(run.s.stores.Tianhe.lost,0)
  assert.equal(run.s.powerLoss,10)
  assert.equal(run.s.mission.result,'失败')
  assert.match(run.s.mission.summary,/供电中断/)
})

test('天和单舱充电功率受限，进入地影按放电效率消耗电量',()=>{
  const {s}=simulate(7),r=s.stores.Tianhe
  const start=r.charge
  tickResources(s,10,1,{Tianhe:120000})
  close(r.charge-start,102*3.6e6/5400*.92*10,1e-6)
  close(r.exportedWatts,0)
  const charged=r.charge
  tickResources(s,10,0,{Tianhe:120000})
  assert.equal(r.generation,0)
  assert.equal(r.demand,r.served)
  close(charged-r.charge,r.served*10/.94,1e-6)
  close(r.exportedWatts,0)
})

test('地影边缘相距约 100 km 的独立飞船和参考站按各自位置发电',()=>{
  // In a circular orbit containing the Sun vector, a 100 km along-track
  // offset spans about 0.015 rad. Place the shadow boundary midway.
  for(const sense of [-1,1]){
    const c=config(),sun=ephemeris(c.epoch).sun,radius=earthRadius+390000
    const normal=new Vector3(0,0,1).cross(sun).normalize()
    const angle=Math.PI-Math.asin(earthRadius/radius)-sense*.0075
    const radial=sun.clone().normalize().applyAxisAngle(normal,angle)
    const tangent=normal.cross(radial).multiplyScalar(sense*Math.sqrt(mu/radius))
    c.initial={kind:'state',position:radial.multiplyScalar(radius).toArray(),velocity:tangent.toArray()}
    const run=new Simulation(c,frames)
    run.command({type:'insert',model:'Shenzhou15',at:[0,99999,0]})
    const id='Shenzhou-1',light=sunlight(vector(run.s.bodies[id].position),sun)
    assert.equal(run.s.illumination,sense===1?1:0)
    assert.equal(light,1-run.s.illumination)
    if(light)assert.ok(run.s.stores[id].generation>0)
    else assert.equal(run.s.stores[id].generation,0)
  }
})

test('舱段断电时跟踪器待机，太阳翼不能继续自动转动',()=>{
  const run=simulate(),id='Tianhe'
  run.command({type:'device',id,key:'power',value:false})
  const r=run.s.stores[id],stopped=r.tracking
  assert.equal(r.devices.tracker.state,'待机')
  assert.equal(r.devices.tracker.watts,0)
  run.advance(100,true)
  close(r.tracking,stopped)
  run.command({type:'device',id,key:'power',value:true})
  run.advance(1,true)
  assert.equal(r.devices.tracker.state,'正常')
  assert.notEqual(r.tracking,stopped)
})

test('天和单舱分项核算三人代谢、制氧、除碳、冷凝与废物收支',()=>{
  const run=simulate(7),r=run.s.stores.Tianhe
  const setLife=(value:boolean)=>{
    for(const key of ['oxygen','scrubber','recycling'])run.command({type:'device',id:'Tianhe',key,value})
  }
  const days=60/86400
  setLife(false)
  const first=structuredClone(r)
  run.advance(60,true)
  close(first.oxygen-r.oxygen,3*.84*days)
  close(r.co2-first.co2,3*days)
  close(r.vapor-first.vapor,3*2.28*days)
  close(first.food-r.food,3*.78*days)
  close(first.water-r.water,3*3.5*days)
  close(r.waste-first.waste,3*(.78+3.5+.84-1-2.28)*days)
  setLife(true)
  const next=structuredClone(r)
  run.advance(60,true)
  close(r.oxygen-next.oxygen,(4-3*.84)*days)
  close(r.co2-next.co2,(3-5)*days)
  close(r.vapor-next.vapor,(3*2.28-13)*days)
  close(next.water-r.water,(3*3.5+4*9/8-13*.87)*days)
  close(r.waste-next.waste,(3*(.78+3.5+.84-1-2.28)+4/8+5+13*.13)*days)
})

test('检查点保留实例自定义参数及日期，恢复后计算与原任务一致',()=>{
  const run=simulate()
  const original=sourceFor(run.s,'Tianhe','oxygenPerDay')
  assert.equal(original.grade,'A')
  assert.equal(original.value,.84)
  run.command({type:'parameter',id:'Tianhe',key:'oxygenPerDay',value:.96})
  const changed=sourceFor(run.s,'Tianhe','oxygenPerDay')
  assert.equal(changed.grade,'D')
  assert.equal(changed.value,.96)
  assert.ok(Number.isFinite(Date.parse(changed.date)))
  const copy=resume(run)
  assert.deepEqual(sourceFor(copy.s,'Tianhe','oxygenPerDay'),changed)
  run.advance(60,true)
  copy.advance(60,true)
  assert.deepEqual(telemetry(copy.s),telemetry(run.s))
  assert.deepEqual(sourceFor(simulate().s,'Tianhe','oxygenPerDay'),original)
})

test('恢复时拒绝不完整遥测、缺失断电时长、悬空引导和无效参数日期',()=>{
  const run=simulate(2)
  run.command({type:'monitor',host:'Tianhe/forward',guest:'Shenzhou-1/dock',twist:0})
  const good=saved(run)
  const invalid={
    telemetry:{...good,telemetry:good.telemetry.map(({mass,...row})=>row)},
    powerLoss:{...good,state:{...good.state,powerLoss:undefined}},
    guidance:{...good,state:{...good.state,guidance:{...good.state.guidance!,guest:'Bogus/dock'}}},
    tuned:{...good,state:{...good.state,tuned:{Tianhe:{baseLoad:1e25}}}}
  }
  for(const [name,file] of Object.entries(invalid))assert.throws(()=>restore(JSON.parse(JSON.stringify(file)),frames),name)
  assert.doesNotThrow(()=>restore(good,frames))
})
