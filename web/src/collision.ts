import { Matrix3, Matrix4, Vector3 } from 'three'
import { OBB } from 'three/addons/math/OBB.js'
import type { ModuleId } from './layout'
import {extraIds,extraVolumes,type ModelId} from './catalog.ts'

import measurements from './collision-bounds.json' with { type: 'json' }

// Measured offline from calibrated shell sections and each separate wing.
const volumes = new Map<ModelId, OBB[]>()
for(const id of extraIds)volumes.set(id,extraVolumes(id).map(([x,y,z,w,h,d])=>
  new OBB(new Vector3(x,y,z),new Vector3(w/2,h/2,d/2),new Matrix3())))
for (const [id, entries] of Object.entries(measurements)) {
  volumes.set(id as ModuleId, entries.map(([x,y,z,w,h,d]) =>
    new OBB(new Vector3(x,y,z), new Vector3(w/2,h/2,d/2), new Matrix3())
  ))
}
export function placedBoxes(id:ModelId,pose:Matrix4,mengtianWing?:Matrix4){
  function placed(v:OBB, transform:Matrix4) {
    const result=v.clone().applyMatrix4(transform)
    result.center.copy(v.center).applyMatrix4(transform)
    return result
  }
  const wing=id==='Mengtian' && mengtianWing ? pose.clone().multiply(mengtianWing) : pose
  return volumes.get(id)!.map((v,i,all)=>placed(v,i>=all.length-2?wing:pose))
}
export function collides(poses: Map<ModuleId,Matrix4>, moving: Set<ModuleId>, mengtianWing?:Matrix4) {
  const boxes=(id:ModuleId)=>placedBoxes(id,poses.get(id)!,mengtianWing)
  const fixed = [...poses.keys()].filter(id=>!moving.has(id)).flatMap(boxes)
  return [...moving].some(id=>boxes(id).some(box=>fixed.some(other=>box.intersectsOBB(other))))
}
