import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4,Vector3} from 'three'
import {eop,earthFrame,geodetic,earthRadius,ephemeris,sunlight} from '../src/orbit/earth.ts'
import {readGP,vector,initialState,defaultForces,integrate} from '../src/physics/trajectory.ts'
import {mergeMomentum} from '../src/physics/attitude.ts'
import {basis,orientation} from '../src/physics/mechanics.ts'
import {totalMass,transfer,clusters,stock,tickResources} from '../src/physics/resources.ts'
import {lumped,combineMass,properties} from '../src/physics/properties.ts'
import {telemetry} from '../src/physics/monitor.ts'
import {vallado,nesc,twoBody,pointMass,sphere} from './support/reference-checks.ts'
import {config,frames,simulate} from './support/simulation.ts'
import {Simulation} from '../src/physics/engine.ts'

test('Vallado 四颗卫星 68 个 TEME 样本及其 GCRF 往返变换',()=>{
  const cases=vallado()
  assert.equal(cases.reduce((sum,x)=>sum+x.samples,0),68)
  for(const x of cases){
    assert.ok(x.positionM<=10&&x.velocityMS<=.01,x.id)
    assert.ok(x.roundtripM<=10&&x.roundtripMS<=.01,x.id)
  }
})
test('一圈二体积分能量、闭合差及偏近点角解析解对照',()=>{
  const r=twoBody()
  assert.ok(r.energyDrift<1e-7)
  assert.ok(r.closureM<.01&&r.closureMS<.00001&&r.analyticM<.01&&r.analyticMS<.00001)
})
test('NASA NESC 08B 八小时姿态与自旋、四元数归一化、无外力矩守恒',()=>{
  const x=nesc()
  assert.equal(x.samples,481);assert.equal(x.time,28800)
  assert.ok(x.angleRad<1e-6&&x.rateRadS<1e-9)
  assert.ok(x.quaternionError<=1e-8&&x.angularMomentumDrift<=1e-6&&x.energyDrift<=1e-6)
})
test('轨道输入、地球定向覆盖和地影判别，四项摄动能独立开关',()=>{
  const c=config(),s=initialState(c.initial,c.epoch),r=vector(s.position)
  assert.throws(()=>readGP('1 11111\n2 11111'))
  assert.throws(()=>initialState({kind:'elements',values:[earthRadius,.3,30,10,0,0]},c.epoch))
  assert.throws(()=>initialState({kind:'state',position:[6950000,0,0],velocity:[0,13000,0]},c.epoch))
  assert.match(eop(c.epoch).quality,/IERS/)
  assert.match(eop(0).quality,/近似/)
  assert.ok(r.clone().applyMatrix4(earthFrame(s.utc).gcrfToItrf).applyMatrix4(earthFrame(s.utc).itrfToGcrf).distanceTo(r)<1e-7)
  const height=geodetic(r,s.utc).height
  assert.ok(height>350000&&height<410000)
  const {sun}=ephemeris(s.utc)
  assert.equal(sunlight(sun.clone().setLength(r.length()),sun),1)
  assert.equal(sunlight(sun.clone().setLength(-r.length()),sun),0)
  const free=integrate(s,600,sphere,pointMass)
  for(const k of Object.keys(defaultForces)){
    const variant=integrate(s,600,sphere,{...pointMass,[k]:true})
    assert.ok(vector(free.position).distanceTo(vector(variant.position))>1e-7,k)
  }
})
test('轨道维持消耗推进剂，SGP4 变轨后只用数值积分，错误机动回滚',()=>{
  const c=config();c.propagator='sgp4'
  const a=new Simulation(c,frames)
  a.command({type:'step'})
  const t=telemetry(a.s),before=structuredClone(a.s.bodies)
  a.command({type:'predict',id:'Tianhe',dv:[0,.3,0]})
  assert.deepEqual(before,a.s.bodies)
  a.command({type:'burn',id:'Tianhe',dv:[0,.3,0]})
  assert.equal(a.s.propagator,'numerical')
  const after=telemetry(a.s)
  assert.ok(Math.abs(t.mass-after.mass-a.s.lastBurn!.cost)<1e-7)
  const old=structuredClone(a.s)
  assert.throws(()=>a.command({type:'burn',id:'Tianhe',dv:[0,600,0]}))
  assert.deepEqual(a.s,old)
})
test('并轴张量与解析双圆柱相符，分离后线动量和总角动量连续',()=>{
  const p=properties('Tianhe')
  const single=lumped(p,new Matrix4(),20)
  const pair=combineMass([-3,3].map(x=>lumped(p,new Matrix4().makeTranslation(x,0,0),20)))
  assert.ok(pair.center.distanceTo(new Vector3(0,p.length/2,0))<1e-12)
  assert.ok(Math.abs(pair.inertia.elements[4]-2*single.inertia.elements[4]-360)<1e-10)
  const run=simulate(),b=structuredClone(run.s.bodies.Tianhe)
  run.command({type:'depart',port:'Tianhe/wentianSide'})
  const [a,d]=Object.values(run.s.bodies),combined=mergeMomentum(a,d)
  assert.ok(combined.p.distanceTo(vector(b.position))<1e-7)
  assert.ok(combined.v.distanceTo(vector(b.velocity))<1e-8)
  assert.ok(combined.h.distanceTo(vector(b.momentum))/vector(b.momentum).length()<1e-6)
  assert.equal(clusters(run.s,'materials').length,2)
  assert.equal(clusters(run.s,'power').length,2)
  assert.equal(clusters(run.s,'air').length,2)
})
test('捕获前强制拒绝，满足条件后按质量和动量合并，气体通道默认关闭',()=>{
  const run=simulate(2),pair={host:'Tianhe/forward',guest:'Shenzhou-1/dock',twist:0}
  assert.throws(()=>run.command({type:'capture',...pair}),/捕获/)
  run.command({type:'approach',...pair})
  run.advance(66)
  run.command({type:'monitor',...pair})
  for(let i=0;i<50&&run.s.approach!.distance>.05;i++)run.advance(.05)
  const [a,b]=Object.values(run.s.bodies)
  const before=mergeMomentum(a,b)
  run.command({type:'capture',...pair})
  const now=run.s.bodies.Tianhe
  assert.ok(before.p.distanceTo(vector(now.position))<1e-8)
  assert.ok(before.v.distanceTo(vector(now.velocity))<1e-9)
  assert.ok(before.h.distanceTo(vector(now.momentum))<1e-7)
  assert.equal(Object.keys(run.s.bodies).length,1)
  assert.equal(clusters(run.s,'air').length,2)
})
test('关闭气密通道、电力和物资只影响对应网络，转移量保守并改变质心',()=>{
  const run=simulate(4),s=run.s
  run.command({type:'door',port:'Tianhe/wentianSide',open:false})
  assert.equal(clusters(s,'air').length,3)
  assert.equal(clusters(s,'power').length,1)
  const from='Tianzhou-1',to='Tianhe',name='Tianhe/aft'
  run.command({type:'bus',port:name,route:'materials',value:false})
  assert.throws(()=>transfer(s,from,to,'water',1))
  run.command({type:'bus',port:name,route:'materials',value:true})
  run.command({type:'bus',port:name,route:'power',value:false})
  assert.equal(clusters(s,'power').length,2)
  const old=telemetry(s),center=vector(s.bodies.Tianhe.center)
  run.command({type:'transfer',key:'water',from,to,kg:80})
  assert.equal(telemetry(s).water,old.water)
  assert.ok(Math.abs(telemetry(s).mass/old.mass-1)<1e-12)
  assert.ok(center.distanceTo(vector(s.bodies.Tianhe.center))>.001)
  assert.equal(s.buses[name].lastTransfer!.kg,-80)
})
test('可逆电力收支、乘员代谢和各气体混合守恒，故障时按优先级卸载',()=>{
  const {s}=simulate()
  const ids=Object.keys(s.stores)
  const all=()=>Object.values(s.stores)
  const mass=()=>ids.reduce((n,id)=>n+totalMass(s.stores[id],s.params[id]),0)
  for(const p of Object.values(s.params))p.chargeEfficiency=p.dischargeEfficiency=1
  const m=mass(),start=telemetry(s).charge
  let change=0
  for(let i=0;i<300;i++){
    const watts={Tianhe:48000,Wentian:0,Mengtian:0}
    tickResources(s,2,i<150?1:0,watts)
    change+=all().reduce((n,r)=>n+(r.generation-r.served)*2,0)
    assert.ok(Math.abs(all().reduce((n,r)=>n+r.airRate,0))<1e-9)
    assert.ok(Math.abs(all().reduce((n,r)=>n+r.exportedWatts,0))<1e-6)
  }
  assert.ok(Math.abs((mass()-m)/m)<1e-6)
  assert.ok(Math.abs((telemetry(s).charge-start-change)/start)<1e-6)
  for(const r of all()){r.charge=0;r.settings.experiment=true}
  tickResources(s,1,1,{Tianhe:12500,Wentian:0,Mengtian:0})
  assert.equal(s.stores.Tianhe.devices.bus.state,'正常')
  assert.equal(s.stores.Tianhe.devices.experiment.state,'待机')
  assert.ok(s.stores.Tianhe.lost>0)
  const init=stock(s.layout.instances[0],s.params.Tianhe,0)
  assert.ok(init.pressure>98000&&init.pressure<105000)
})
test('高倍率分步更新对地目标，无持续满力矩，电池故障可重演',()=>{
  const run=simulate()
  run.command({type:'play'});run.advance(5300)
  const b=run.s.bodies.Tianhe
  assert.ok(orientation(b).angleTo(basis(b))<.002)
  assert.ok(vector(b.torque).length()<5)
  const r=run.s.stores.Tianhe,capacity=r.capacity
  run.command({type:'fault',id:'Tianhe',key:'battery',duration:0,delay:20})
  run.advance(40)
  assert.equal(run.s.playing,false);assert.ok(r.capacity<capacity)
  run.command({type:'repair',id:'Tianhe',key:'battery'})
  assert.equal(r.devices.storage.state,'维修中')
  run.command({type:'play'});run.advance(61)
  assert.equal(r.devices.storage.state,'正常')
  run.command({type:'reset'});run.command({type:'play'});run.advance(6000)
  assert.equal(run.s.elapsed,5320)
  assert.equal(run.s.stores.Tianhe.devices.storage.state,'降级')
})
test('延时故障严格按半开区间记账，触发前电量不应变化',()=>{
  const a=simulate(),b=simulate()
  a.command({type:'fault',id:'Tianhe',key:'load',delay:10,duration:10})
  a.advance(10,true);b.advance(10,true)
  assert.equal(telemetry(a.s).charge,telemetry(b.s).charge)
  assert.equal(a.s.stores.Tianhe.devices.experiment.watts,42000)
  a.advance(10,true);b.advance(10,true)
  assert.equal(a.s.stores.Tianhe.devices.experiment.state,'关闭')
  assert.ok(Math.abs(telemetry(b.s).charge-telemetry(a.s).charge-42000*10*.92)<.01)
})
test('任务总结使用遥测中的 WGS 84 高度，失败时指明原因',()=>{
  const a=simulate(5)
  a.command({type:'play'});a.advance(5600)
  const height=telemetry(a.s).altitude
  assert.ok(a.s.mission.summary.includes((height/1000).toFixed(1)+' km'))
  const b=simulate(10)
  b.s.stores.Tianhe.food=0
  b.command({type:'step'})
  assert.equal(b.s.mission.result,'失败');assert.match(b.s.mission.summary,/食物已耗尽/)
})
test('九项故障消耗备件后可恢复，维修中不能提前恢复发电',()=>{
  for(const key of ['wing','battery','load','oxygen','scrubber','cooling','comms','joint','hatch'] as const){
    const run=simulate(),id='Tianhe',r=run.s.stores[id],initial=r.generation,spares=r.spares
    run.command({type:'fault',id,key,delay:0,duration:0})
    assert.ok(run.s.alarms.length>0,key)
    if(key==='hatch')assert.throws(()=>run.command({type:'door',port:'Tianhe/wentianSide',open:false}))
    if(key==='joint')assert.throws(()=>run.command({type:'arm',layout:run.s.layout}))
    if(key==='wing')assert.ok(r.generation<initial*.13)
    run.command({type:'repair',id,key})
    assert.equal(run.s.stores[id].spares,spares-1)
    run.advance(59,true)
    if(key==='wing')assert.ok(run.s.stores[id].generation<initial*.2)
    assert.ok(Object.values(run.s.stores[id].devices).some(d=>d.state==='维修中'))
    run.advance(1,true)
    assert.ok(Object.values(run.s.stores[id].devices).every(d=>d.state!=='维修中'))
    if(key==='wing')assert.ok(run.s.stores[id].generation>initial*.75)
  }
})
