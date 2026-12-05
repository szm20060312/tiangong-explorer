import { Mesh, MeshStandardMaterial, type Object3D } from 'three'

// The source assigns full white emission to both painted cargo hull materials.
// Keep the GLB intact and let the same scene lights shade the hull as the cabins.
export function correctTianzhouHullLighting(model:Object3D) {
  model.getObjectByName('Part_body')?.traverse(part=>{
    if(!(part instanceof Mesh))return
    for(const material of Array.isArray(part.material)?part.material:[part.material]){
      if(material instanceof MeshStandardMaterial && (material.name==='Material.003' || material.name==='Material'))
        material.emissive.set(0x000000)
    }
  })
}
