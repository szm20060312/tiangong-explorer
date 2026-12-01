import { Matrix3, Matrix4, Vector3 } from 'three'
import { OBB } from 'three/addons/math/OBB.js'
import type { ModuleId } from './layout'

// Separate wing halves leave the real gap around each mounting bracket.
function box(x:number,y:number,z:number, w:number,h:number,d:number) {
  return new OBB(new Vector3(x,y,z),new Vector3(w/2,h/2,d/2),new Matrix3().identity())
}
function lab(sign: number) {
  return [box(sign*9.5,0,0,16,3.6,3.6),
    ...[-1,1].map(side=>box(sign*16,side*16,0,3.6,22,.12))]
}
const volumes = {
  Tianhe:[box(0,6,0,3.6,11.5,3.6),box(0,14.4,0,2,3.4,2),
    box(.022,14.45,2.48,1.75,1.75,1.97),
    ...[-1,1].map(side=>box(side*7,8.7,0,9,5,.12))],
  Wentian:lab(-1), Mengtian:lab(1),
  Shenzhou14:[box(0,0,.16,1.48,1.48,.54),box(0,0,4.8,2.5,2.5,8.6),box(0,0,6.6,15,.25,1.7)],
  Shenzhou15:[box(0,4.8,0,2.5,8.6,2.5),box(0,6.6,0,15,1.7,.25)],
  Tianzhou5:[box(0,5,0,3.0,9.6,3.0),box(0,2.6,0,14,3.0,.22)],
}
export function collides(poses: Map<ModuleId,Matrix4>, moving: Set<ModuleId>) {
  function placed(v:OBB, transform:Matrix4) {
    const result=v.clone().applyMatrix4(transform)
    result.center.copy(v.center).applyMatrix4(transform)
    return result
  }
  const fixed = [...poses].filter(([id])=>!moving.has(id))
    .flatMap(([id,m])=>volumes[id].map(v=>placed(v,m)))
  return [...moving].some(id=>volumes[id].some(v=>{
    const transformed=placed(v,poses.get(id)!)
    return fixed.some(other=>transformed.intersectsOBB(other))
  }))
}
