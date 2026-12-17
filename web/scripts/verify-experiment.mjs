// Replay the numeric content of a browser export using the checked-out physics.
import {readFile} from 'node:fs/promises'
import {compareOrbits} from '../src/physics/comparison.ts'
import {period} from '../src/orbit/earth.ts'
import {vector} from '../src/physics/trajectory.ts'

const requireValue = (ok,message) => { if (!ok) throw Error(message) }
const isVector = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
const tolerances = {seconds:1e-6, metres:.001, metresPerSecond:1e-6}

export function verifyExperiment(file) {
  requireValue(file?.version===1 && file.kind==='orbit-comparison' && file.units==='SI' && file.frame==='GCRF',
    '请选择从轨道对照实验导出的第 1 版 JSON')
  const input = file.input, initial = input?.initial
  requireValue(isVector(initial?.position) && isVector(initial?.velocity) && Number.isFinite(initial.utc) &&
    Number.isFinite(input.seconds) && input.surface && input.forces &&
    ['j2','drag','thirdBody','radiation'].every(key=>typeof input.forces[key]==='boolean'),
    '缺少有效的初值、表面参数或摄动设置')
  const orbitalPeriod=period(vector(initial.position),vector(initial.velocity))
  requireValue(Number.isFinite(input.period) && Math.abs(input.period-orbitalPeriod) <= tolerances.seconds,
    '起始二体周期与位置速度不符')
  const replay = compareOrbits(input)
  for (const field of ['method','projection','mu','earthRadius','earthOrientation'])
    requireValue(JSON.stringify(file[field])===JSON.stringify(replay[field]),'模型或数据版本不匹配，检查 '+field)
  requireValue(Array.isArray(file.samples) && file.samples.length===replay.samples.length,'采样点数量不匹配')
  const maxResidual={seconds:0,metres:0,metresPerSecond:0}
  for (const [i,expected] of replay.samples.entries()) {
    const observed=file.samples[i]
    const check=(value,reference,unit,label) => {
      const residual = Number.isFinite(value) ? Math.abs(value-reference) : Infinity
      requireValue(residual <= tolerances[unit], '第 '+(i+1)+' 个采样点的 '+label+' 与复算结果不符')
      maxResidual[unit]=Math.max(maxResidual[unit],residual)
    }
    for (const key of ['seconds','velocity','distance','crossTrack','alongTrack','nadir']) {
      const unit=key==='seconds'?'seconds':key==='velocity'?'metresPerSecond':'metres'
      check(observed?.[key],expected[key],unit,key)
    }
    for (const model of ['analytic','numerical']) {
      const actual=observed[model], wanted=expected[model]
      check(actual?.utc,wanted.utc,'seconds',model+'.utc')
      for (const component of ['position','velocity']) {
        const label = model+'.'+component
        requireValue(isVector(actual[component]), '第 '+(i+1)+' 个采样点缺少 '+label)
        const unit=component==='position'?'metres':'metresPerSecond'
        actual[component].forEach((value,j) => check(value,wanted[component][j],unit,label+'['+j+']'))
      }
    }
  }
  return {samples:replay.samples.length, seconds:input.seconds, finalDistanceM:replay.samples.at(-1).distance,
    forces:input.forces, maxResidual, tolerances}
}

if (import.meta.main) {
  try {
    const path=process.argv[2]
    requireValue(path,'用法 npm run experiment:verify -- 实验文件.json')
    const text=await readFile(path,'utf8')
    const report=verifyExperiment(JSON.parse(text.replace(/^\uFEFF/,'')))
    console.log('实验复算通过，文件与当前模型计算结果在容差内一致。')
    console.log(JSON.stringify(report,null,2))
  } catch (error) {
    console.error('实验复算失败。'+error.message)
    process.exitCode=1
  }
}
