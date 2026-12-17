import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mu, earthRadius} from '../src/orbit/earth.ts'
import {compareOrbits, referenceSample, comparisonCSV} from '../src/physics/comparison.ts'
import {defaultForces, vector} from '../src/physics/trajectory.ts'
import {series} from '../src/simulation/comparison-plot.ts'
import {simulate} from './support/simulation.ts'
import {verifyExperiment} from '../scripts/verify-experiment.mjs'

const none = {j2:false, drag:false, thirdBody:false, radiation:false}

test('无摄动一圈数值解与解析解独立交叉检查，任务状态、输入、时钟不变', () => {
  const run = simulate()
  run.command({type:'step'})
  const snapshot = structuredClone(run.s)
  const seed = referenceSample(run.s,run.groups)
  const input = {...seed, seconds:seed.period, forces:none}
  const study = compareOrbits(input)
  assert.deepEqual(run.s,snapshot)
  assert.deepEqual(study.input,input)
  assert.notEqual(study.input, input)
  assert.equal(study.samples.length,121)
  assert.equal(study.samples[0].distance,0)
  const last = study.samples.at(-1)!
  assert.equal(last.seconds, seed.period)
  assert.ok(last.distance < .005)
  assert.ok(last.velocity < .00001)
  assert.ok(vector(last.analytic.position).distanceTo(vector(seed.initial.position)) < 1e-6)
  assert.deepEqual(compareOrbits(JSON.parse(JSON.stringify(study.input))), study)
})

test('赤道圆轨道四分之一圈到达正 Y 轴，速度指向负 X，单位为 SI', () => {
  const run = simulate()
  const seed = referenceSample(run.s,run.groups)
  const r = earthRadius + 420000, v = Math.sqrt(mu/r)
  const period = 2*Math.PI*r/v
  const copy = compareOrbits({...seed,period, initial:{utc:seed.initial.utc,position:[r,0,0],velocity:[0,v,0]},
    seconds:period/4, forces:none})
  for (const key of ['analytic','numerical'] as const) {
    const state = copy.samples.at(-1)![key]
    assert.ok(vector(state.position).distanceTo(vector([0,r,0])) < .001)
    assert.ok(vector(state.velocity).distanceTo(vector([-v,0,0])) < 1e-5)
  }
})

test('四类摄动可分别启用，局部分量平方和与位置差一致，样本可重建', () => {
  const run = simulate(2)
  const seed = referenceSample(run.s,run.groups)
  assert.ok(seed.surface.mass < Object.values(run.s.bodies).reduce((sum,b) => sum+b.mass,0))
  for (const key of Object.keys(none)) {
    const study = compareOrbits({...seed,forces:{...none,[key]:true},seconds:seed.period})
    assert.ok(study.samples.at(-1)!.distance > .01, key)
    for (const point of study.samples) {
      assert.equal(point.analytic.utc,point.numerical.utc)
      assert.ok(Math.abs(Math.hypot(point.crossTrack,point.alongTrack,point.nadir)-point.distance) < 1e-8)
    }
    const rows = comparisonCSV(study).split('\r\n').map(line => line.split(','))
    assert.equal(rows.length, 122)
    assert.ok(rows.slice(1).every(row => row.length === rows[0].length && row.every(n => Number.isFinite(Number(n)))))
    assert.equal(Number(rows.at(-1)![2]),study.samples.at(-1)!.distance)
    assert.ok(rows[0].includes('nadir_m'))
  }
})

test('对照任务拒绝不适用的输入，六小时窗口、全零曲线和带符号分量可读', () => {
  const run = simulate()
  const seed = referenceSample(run.s,run.groups)
  const input = {...seed, forces:defaultForces, seconds:21600}
  for (const seconds of [NaN,-1,0,21601]) assert.throws(() => compareOrbits({...input,seconds}),/时长/)
  assert.throws(() => compareOrbits({...input,surface:{...seed.surface,mass:0}}), /质量/)
  assert.throws(() => compareOrbits({...input,initial:{...seed.initial,position:[earthRadius,0,0]}}), /适用范围/)
  const samples = compareOrbits(input).samples
  const zero = series([samples[0]],'distance')
  assert.ok(zero.high>zero.low && zero.tick>0)
  const signed = series(samples,'nadir')
  assert.ok(signed.high >= Math.max(...signed.values)*signed.scale)
  assert.ok(signed.low <= Math.min(...signed.values)*signed.scale)
})

test('离线复算检查历元、模型、轨道向量和带符号分量，拒绝错版或被修改的样本', () => {
  const run=simulate(), seed=referenceSample(run.s,run.groups)
  const study=compareOrbits({...seed,seconds:600,forces:{...none,j2:true}})
  const file=JSON.parse(JSON.stringify(study))
  const report=verifyExperiment(file)
  assert.equal(report.samples,121)
  assert.equal(report.maxResidual.metres,0)
  assert.throws(()=>verifyExperiment({...file,kind:'simulation'}),/第 1 版/)
  assert.throws(()=>verifyExperiment({...file,mu:0}),/版本不匹配/)
  assert.throws(()=>verifyExperiment({...file,samples:file.samples.slice(1)}),/数量/)
  file.samples[12].analytic.velocity[0]+=10
  assert.throws(()=>verifyExperiment(file),/第 13 个采样点.*velocity/)
  file.samples[12]=structuredClone(study.samples[12])
  file.samples[19].alongTrack+=1
  assert.throws(()=>verifyExperiment(file),/第 20 个采样点.*alongTrack/)
})
