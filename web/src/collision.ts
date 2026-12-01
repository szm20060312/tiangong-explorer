import { Matrix3, Matrix4, Vector3 } from 'three'
import { OBB } from 'three/addons/math/OBB.js'
import type { ModuleId } from './layout'

import measurements from './collision-bounds.json' with { type: 'json' }

// Measured offline from calibrated shell sections and each separate wing.
const volumes = new Map<ModuleId, OBB[]>()
for (const [id, entries] of Object.entries(measurements)) {
  volumes.set(id as ModuleId, entries.map(([x,y,z,w,h,d]) =>
    new OBB(new Vector3(x,y,z), new Vector3(w/2,h/2,d/2), new Matrix3())
  ))
}
export function collides(poses: Map<ModuleId,Matrix4>, moving: Set<ModuleId>) {
  function placed(v:OBB, transform:Matrix4) {
    const result=v.clone().applyMatrix4(transform)
    result.center.copy(v.center).applyMatrix4(transform)
    return result
  }
  const fixed = [...poses].filter(([id])=>!moving.has(id))
    .flatMap(([id,m])=>volumes.get(id)!.map(v=>placed(v,m)))
  return [...moving].some(id=>volumes.get(id)!.some(v=>{
    const transformed=placed(v,poses.get(id)!)
    return fixed.some(other=>transformed.intersectsOBB(other))
  }))
}
