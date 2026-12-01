import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, InstancedMesh, Mesh, MeshStandardMaterial, Raycaster, Vector3, type Material } from 'three'
import { part, readAsset } from '../scripts/asset-geometry.ts'
import { craftFiles } from '../src/layout.ts'

// Linear base colours and triangle counts from w29572227's published glTF.
// Geometry can be merged or instanced; the original visible cells still count.
function surface(material: Material) {
  if (!(material instanceof MeshStandardMaterial)) return
  const {r,g,b} = material.color
  if (Math.abs(r-.0318181)<1e-4 && Math.abs(g-.00170562)<1e-4 && Math.abs(b-.8)<1e-4) return 'cells'
  if (Math.abs(r-.8)<1e-4 && Math.abs(g-.388879)<1e-4 && Math.abs(b-.168154)<1e-4) return 'backing'
}

function checkPaintedMesh(wing: ReturnType<typeof part>, cells: number, backing: number) {
  const counts = {cells:0,backing:0}
  wing.traverse(object => {
    if (!(object instanceof Mesh)) return
    const geometry = object.geometry
    const instances = object instanceof InstancedMesh ? object.count : 1
    const batches = Array.isArray(object.material)
      ? geometry.groups.map(g => ({material:object.material[g.materialIndex!], count:g.count}))
      : [{material:object.material, count:geometry.index?.count ?? geometry.getAttribute('position').count}]
    for (const batch of batches) {
      const kind = surface(batch.material)
      if (kind) counts[kind] += instances * batch.count / 3
    }
  })
  assert.deepEqual(counts,{cells,backing})
}

test('三舱的原作电池片、背板和舱体贴花随所属舱段移动', async () => {
  const station = await readAsset('tiangong-t.glb')
  for (const id of ['Tianhe','Wentian','Mengtian']) {
    const root = part(station,id)
    checkPaintedMesh(part(root,'Part_'+id.toLowerCase()+'_arrays'),138240,253600)
    let hasDecal = false
    root.traverse(object => {
      if (!(object instanceof Mesh)) return
      const materials = Array.isArray(object.material) ? object.material : [object.material]
      if (materials.some(m => m instanceof MeshStandardMaterial && m.map && /^flag/i.test(m.name))) hasDecal = true
    })
    assert(hasDecal, id+' must contain its original textured decal')
  }
})

for (const id of Object.keys(craftFiles) as Array<keyof typeof craftFiles>) {
  test(id+' 两片太阳翼保留原版正面电池和反面背板', async () => {
    const visitor = await readAsset('visitors/'+craftFiles[id])
    const wing = part(visitor,'Part_arrays')
    checkPaintedMesh(wing,id==='Tianzhou5'?216:288,id==='Tianzhou5'?920:1220)

    const bounds = new Box3().setFromObject(wing,true)
    const size = bounds.getSize(new Vector3())
    const [thin,wide,span] = (['x','y','z'] as const).slice().sort((a,b)=>size[a]-size[b])
    const normal = new Vector3()
    normal[thin] = 1
    function visible(sample: Vector3, side: number) {
      const eye = sample.clone().addScaledVector(normal,side * (1 + size[thin]))
      const [hit] = new Raycaster(eye,normal.clone().multiplyScalar(-side)).intersectObject(wing)
      if (!hit || !(hit.object instanceof Mesh)) return
      const material = Array.isArray(hit.object.material)
        ? hit.object.material[hit.face!.materialIndex] : hit.object.material
      return surface(material)
    }
    for (const half of [-1,1]) {
      let bothFaces = 0
      for (const reach of [.21,.32,.41]) for (const across of [-.16,.12]) {
        const point = bounds.getCenter(new Vector3())
        point[span] += half*reach*size[span]
        point[wide] += across*size[wide]
        const views = new Set([visible(point,1),visible(point,-1)])
        if (views.has('cells') && views.has('backing')) bothFaces++
      }
      assert(bothFaces>0, 'each wing must show separate cell and backing surfaces')
    }
  })
}
