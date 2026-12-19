import {Matrix4,Vector3} from 'three'
import {placedBoxes} from '../collision.ts'
import {hasWings,isExtra,type ModelId} from '../catalog.ts'
import type {ModuleInstance} from '../workspace.ts'

const stored=new Map<ModelId,Vector3>()
export function wingAxis(model:ModelId){return model==='Wentian'||model==='Mengtian'?'y':'x'}
export function wingName(model:ModelId){
  return isExtra(model)?'Wings':['Tianhe','Wentian','Mengtian'].includes(model)?'Part_'+model.toLowerCase()+'_arrays':'Part_arrays'
}
function hinge(model:ModelId){
  if(!stored.has(model)){
    const bounds=placedBoxes(model,new Matrix4()),a=model==='Tianhe'?12:bounds.length-2
    stored.set(model,bounds[a].center.clone().lerp(bounds[a+1].center,.5))
  }
  return stored.get(model)!
}
export function normal(part:ModuleInstance,angle:number){
  const n=new Vector3(0,0,1)
  if(wingAxis(part.model)==='y')n.applyAxisAngle(new Vector3(0,1,0),-angle)
  else n.applyAxisAngle(new Vector3(1,0,0),-angle)
  return n.applyAxisAngle(new Vector3(1,0,0),(part.wingTilt??0)*Math.PI/180)
}
// Apply tracking about the measured hinge in model coordinates. The original
// Mengtian articulation is an independent rotation about the longitudinal axis.
export function wingMatrix(part:ModuleInstance,angle:number){
  if(!hasWings(part.model))return new Matrix4()
  const p=hinge(part.model)
  const offset=part.model==='Shenzhou14'?Math.PI/2:0
  const turn=wingAxis(part.model)==='x'?new Matrix4().makeRotationX(-angle-offset):new Matrix4().makeRotationY(-angle)
  turn.setPosition(p.clone().sub(p.clone().applyMatrix4(turn)))
  const m=new Matrix4().makeRotationX((part.wingTilt??0)*Math.PI/180).multiply(turn)
  if(part.deployed===false)m.scale(new Vector3(.21,1,1))
  return m
}
