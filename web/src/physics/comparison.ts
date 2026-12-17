import {earthRadius, eop, ephemeris, localAxes, mu, period} from '../orbit/earth.ts'
import {projected, type Structure} from './mechanics.ts'
import {integrate, kepler, vector, xyz, type ForceModel, type OrbitState, type Surface} from './trajectory.ts'
import type {SimulationState} from './contracts.ts'

export type ReferenceSample = {
  reference: string
  name: string
  elapsed: number
  initial: OrbitState
  surface: Surface
  period: number
  source: SimulationState['propagator']
}
export type ComparisonInput = ReferenceSample & {seconds: number; forces: ForceModel}
export type Difference = {
  seconds: number
  distance: number
  velocity: number
  crossTrack: number
  alongTrack: number
  nadir: number
  analytic: OrbitState
  numerical: OrbitState
}
export type Comparison = {
  kind: 'orbit-comparison'
  version: 1
  frame: 'GCRF'
  units: 'SI'
  method: 'Kepler / DOPRI 5(4)'
  projection: 'fixed-at-epoch'
  mu: number
  earthRadius: number
  earthOrientation: string[]
  input: ComparisonInput
  samples: Difference[]
}

/** Capture only the active reference body, excluding other free-flying craft. */
export function referenceSample(state: SimulationState, groups: Structure): ReferenceSample {
  const body = state.bodies[state.reference]
  if (!body || !groups[body.id]?.length) throw Error('请先在构型页添加参考舱船')
  const {position, velocity, utc} = body
  const surface = projected(state, body, groups[body.id], ephemeris(utc).sun)
  return {
    reference: body.id,
    name: state.layout.instances.find(p => p.id === body.id)!.name,
    source: state.propagator,
    elapsed: state.elapsed,
    initial: {utc, position:[...position], velocity:[...velocity]},
    surface,
    period: period(vector(position), vector(velocity)),
  }
}

function difference(analytic: OrbitState, numerical: OrbitState, seconds: number): Difference {
  const r = vector(analytic.position), v = vector(analytic.velocity)
  const dr = vector(numerical.position).sub(r)
  const velocity = vector(numerical.velocity).distanceTo(v)
  if (Math.min(r.length(), vector(numerical.position).length()) < earthRadius + 100_000)
    throw Error('轨道样本低于模型适用范围，请缩短时长或更换初值')
  const [crossTrack, alongTrack, nadir] = xyz(dr.clone().applyQuaternion(localAxes(r, v).invert()))
  const distance = dr.length()
  if (![crossTrack, alongTrack, nadir, distance, velocity].every(Number.isFinite))
    throw Error('传播结果无效，请检查轨道和质量参数')
  return {seconds, distance, velocity, crossTrack, alongTrack, nadir, analytic, numerical}
}

/**
 * Same epoch and GCRF vectors. The analytic path is sampled from t=0 each
 * time. The numerical path advances monotonically, without touching the
 * task clock, attitude, resources, spacecraft or command journal.
 */
export function compareOrbits(input: ComparisonInput): Comparison {
  const {initial, surface, seconds, forces} = input
  const {mass, area, cd, pressureArea} = surface
  if (!(seconds > 0 && seconds <= 21600)) throw Error('请选择 6 小时以内的对照时长')
  if (![mass, area, cd, pressureArea].every(n => Number.isFinite(n) && n >= 0) || mass < .01)
    throw Error('请检查参考站质量、阻力系数和投影面积')
  if (!Number.isFinite(period(vector(initial.position), vector(initial.velocity))) ||
    !Number.isFinite(initial.utc) || initial.utc < 0 || initial.utc + seconds >= 4102444800)
    throw Error('实验需要有效的椭圆轨道和 1970–2099 年内的 UTC 时刻')
  const samples: Difference[] = []
  const orientation = new Set<string>()
  const count = 120
  let numerical = structuredClone(initial)
  for (let i = 0; i <= count; i++) {
    const elapsed = seconds * (i / count)
    const analytic = i === 0 ? structuredClone(initial) : kepler(initial, elapsed)
    if (i) {
      // Compute the duration from relative times to avoid subtracting two
      // large Unix timestamps and accumulating sub-microsecond phase errors.
      numerical = integrate(numerical, elapsed - samples[i-1].seconds, surface, forces)
      numerical.utc = initial.utc + elapsed
    }
    orientation.add(eop(analytic.utc).quality)
    samples.push(difference(analytic, numerical, elapsed))
  }
  return {kind:'orbit-comparison', version:1, frame:'GCRF', units:'SI',
    method:'Kepler / DOPRI 5(4)', projection:'fixed-at-epoch',
    mu, earthRadius, earthOrientation:[...orientation], input:structuredClone(input), samples}
}

export function comparisonCSV(run: Comparison) {
  const header = ['elapsed_s','unix_utc_s','position_difference_m','velocity_difference_m_s',
    'cross_track_m','along_track_m','nadir_m',
    ...['kepler','numerical'].flatMap(model =>
      ['x_m','y_m','z_m','vx_m_s','vy_m_s','vz_m_s'].map(component => model + '_' + component)),
    'j2','drag','third_body','solar_pressure','mass_kg','drag_area_m2','cd','pressure_area_m2']
  const {forces, surface} = run.input
  const parameters = [forces.j2, forces.drag, forces.thirdBody, forces.radiation].map(Number)
  parameters.push(surface.mass, surface.area, surface.cd, surface.pressureArea)
  return [header.join(','), ...run.samples.map(row => [
    row.seconds, row.analytic.utc, row.distance, row.velocity,
    row.crossTrack, row.alongTrack, row.nadir,
    ...row.analytic.position, ...row.analytic.velocity,
    ...row.numerical.position, ...row.numerical.velocity, ...parameters,
  ].join(','))].join('\r\n')
}
