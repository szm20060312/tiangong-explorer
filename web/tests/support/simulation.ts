import {readAsset,part} from '../../scripts/asset-geometry.ts'
import {anchorFrames} from '../../src/layout.ts'
import {missionLayout} from '../../src/physics/tasks.ts'
import {Simulation} from '../../src/physics/engine.ts'
import {defaultForces,readGP,sampleOrbit} from '../../src/physics/trajectory.ts'
import type {RunConfig} from '../../src/physics/contracts.ts'
const station=await readAsset('lite/tiangong-t.glb')
const anchor=(key:string)=>part(station,'Port_'+key).matrix.clone()
export const frames=anchorFrames({Port_Forward:anchor('Forward'),Port_Aft:anchor('Aft'),Port_Nadir:anchor('Nadir'),
  Port_WentianSide:anchor('WentianSide'),Port_MengtianSide:anchor('MengtianSide')})
const data=JSON.stringify(sampleOrbit.omm)
export function config(mission=0):RunConfig{
  return {layout:missionLayout(mission,frames),name:'任务 '+mission,epoch:readGP(data).utc,
    initial:{kind:'gp',data},forces:defaultForces,propagator:mission===6?'kepler':'numerical',crew:3,mission,overrides:{}}
}
export function simulate(mission=0){return new Simulation(config(mission),frames)}
export function approach(run:Simulation,host:string,guest:string){
  run.command({type:'approach',host:'Tianhe/'+host,guest:guest+'/dock',twist:0})
  for(let i=0;i<40&&run.s.playing;i++)run.advance(10)
}
