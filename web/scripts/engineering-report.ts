import assert from 'node:assert/strict'
import {nesc,twoBody,vallado} from '../tests/support/reference-checks.ts'
import {simulate,config,frames} from '../tests/support/simulation.ts'
import {Simulation} from '../src/physics/engine.ts'
import {vector,elements} from '../src/physics/trajectory.ts'
import {mergeMomentum} from '../src/physics/attitude.ts'
import {planBurn} from '../src/physics/mechanics.ts'
import {telemetry} from '../src/physics/monitor.ts'
import {tickResources} from '../src/physics/resources.ts'
import type {ParameterKey} from '../src/physics/properties.ts'
import {mkdir,writeFile} from 'node:fs/promises'

function balance(){
  const {s}=simulate(),initial=telemetry(s)
  for(const p of Object.values(s.params))p.chargeEfficiency=p.dischargeEfficiency=1
  let energy=0,airKg=0,netWatts=0
  for(let i=0;i<600;i++){
    tickResources(s,1,i<300?1:0,{Tianhe:48000,Wentian:0,Mengtian:0})
    const all=Object.values(s.stores)
    energy+=all.reduce((n,r)=>n+r.generation-r.served,0)
    airKg=Math.max(airKg,Math.abs(all.reduce((n,r)=>n+r.airRate,0)))
    netWatts=Math.max(netWatts,Math.abs(all.reduce((n,r)=>n+r.exportedWatts,0)))
  }
  const end=telemetry(s)
  return {massRelative:Math.abs(end.mass/initial.mass-1),
    energyRelative:Math.abs((end.charge-initial.charge-energy)/initial.charge),airKg,netWatts}
}
function separation(){
  const run=simulate(),before=structuredClone(run.s.bodies.Tianhe)
  run.command({type:'depart',port:'Tianhe/wentianSide'})
  const [a,b]=Object.values(run.s.bodies),combined=mergeMomentum(a,b)
  return {centerM:combined.p.distanceTo(vector(before.position)),velocityMS:combined.v.distanceTo(vector(before.velocity)),
    angularRelative:combined.h.distanceTo(vector(before.momentum))/vector(before.momentum).length()}
}
function sweep(key?:ParameterKey,factor=1){
  const c=config()
  if(key)c.overrides.Tianhe={[key]:simulate().s.params.Tianhe[key]*factor}
  const run=new Simulation(c,frames)
  const before=telemetry(run.s)
  const dvKg=planBurn(run.s,'Tianhe',[0,1,0]).forecast.cost
  run.command({type:'play'})
  let minimum=1
  for(let i=0;i<93;i++){
    run.advance(60)
    const r=telemetry(run.s)
    minimum=Math.min(minimum,r.charge/r.capacity)
  }
  assert.equal(run.s.elapsed,5580)
  const b=run.s.bodies.Tianhe,after=telemetry(run.s)
  return {key:key??'baseline',factor,startKg:before.mass,dvKg,initialWatts:before.generation,minimumSOC:minimum,
    waterUsed:before.water-after.water,finalA:elements(vector(b.position),vector(b.velocity)).a}
}
const report={sgp4:vallado(),twoBody:twoBody(),nesc:nesc(),balance:balance(),separation:separation(),
  sensitivity:[sweep(),...(['dryMass','baseLoad','solarArea','efficiency','cd','isp','waterPerDay','capacityKWh'] as ParameterKey[])
    .flatMap(key=>[.8,1.2].map(factor=>sweep(key,factor)))]}
await mkdir('../docs/qa/v3.0',{recursive:true})
await writeFile('../docs/qa/v3.0/engineering.json',JSON.stringify(report,null,2)+'\n')
console.log(report.balance,report.separation)
console.table(report.sensitivity.map(({key,factor,dvKg,minimumSOC,waterUsed,finalA})=>
  ({key,factor,dvKg:+dvKg.toFixed(3),minimumSOC:+minimumSOC.toFixed(5),waterUsed:+waterUsed.toFixed(4),finalA:+finalA.toFixed(4)})))
