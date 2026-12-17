import {day, geodetic, period} from '../orbit/earth.ts'
import {elements, initialState, readGP, vector, type InitialOrbit} from '../physics/trajectory.ts'

/** The native datetime field displays milliseconds. Preserve a finer GP epoch
 * if the user accepted its displayed value, for both preview and launch. */
export function startEpoch(data: InitialOrbit, utc: number) {
  if (data.kind !== 'gp') return utc
  const source = readGP(data.data).utc
  return Math.round(utc*1000) === Math.trunc(source*1000) ? source : utc
}

export function initialReadings(data: InitialOrbit, utc: number) {
  const epoch = startEpoch(data,utc)
  const state = initialState(data,epoch)
  const p = vector(state.position), v = vector(state.velocity)
  const warnings: string[] = []
  if (elements(p,v).perigee < 100_000) warnings.push('近地点低于 100 km，可能超出轨道模型适用范围。')
  if (data.kind === 'gp' && Math.abs(epoch-readGP(data.data).utc) > 7 * day)
    warnings.push('起点距离根数历元超过 7 天，请核对时间与外推范围。')
  return {height: geodetic(p,epoch).height, speed:v.length(), period:period(p,v), warning:warnings.join(' ')}
}
