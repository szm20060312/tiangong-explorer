import {mkdir,writeFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {simulate} from '../tests/support/simulation.ts'
import {telemetry} from '../src/physics/monitor.ts'
import {day} from '../src/orbit/earth.ts'

const revision=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()
const run=simulate(10),start=performance.now()
run.command({type:'transfer',key:'water',kg:460,from:'Tianzhou-1',to:'Tianhe'})
run.command({type:'warp',rate:3600})
run.command({type:'play'})
const summary=()=>({
  ...telemetry(run.s),coreWater:run.s.stores.Tianhe.water,coreFood:run.s.stores.Tianhe.food,
  alarms:run.s.alarms,quaternionError:Math.abs(Math.hypot(...run.s.bodies.Tianhe.q)-1)})
const report={revision,initial:run.s.config,started:new Date().toISOString(),samples:[summary()],events:[] as unknown[],
  maxMassError:0,minBatteryFraction:1,wallSeconds:0,result:'running'}
const file='../docs/qa/v3.0/residence-'+revision+'.json'
const store=async()=>writeFile(file,JSON.stringify(report,null,2)+'\n')
await mkdir('../docs/qa/v3.0',{recursive:true})
try{
  let previous=0
  while(run.s.elapsed<30*day&&run.s.playing){
    run.advance(600)
    const s=summary()
    const delta=(s.mass-s.fuel)-(report.samples[0].mass-report.samples[0].fuel)
    report.maxMassError=Math.max(report.maxMassError,Math.abs(delta))
    report.minBatteryFraction=Math.min(report.minBatteryFraction,s.charge/s.capacity)
    assert.ok(Number.isFinite(s.mass)&&s.quaternionError<=1e-8&&s.time>previous)
    previous=s.time
    if(!(run.s.elapsed%day)||!run.s.playing){
      console.log('day',s.time/day,run.s.pausedBy,'water',s.coreWater,'food',s.coreFood,'SOC',s.charge/s.capacity)
      report.samples.push(s);await store()
    }
  }
  assert.equal(run.s.mission.result,'完成')
  assert.equal(run.s.elapsed,30*day)
  assert.equal(run.s.powerLoss,0)
  assert.ok(report.maxMassError<report.samples[0].mass*1e-6)
  report.result='passed'
}finally{
  report.events=run.s.log
  report.wallSeconds=(performance.now()-start)/1000
  if(report.result==='running')report.result='failed'
  await store()
}
