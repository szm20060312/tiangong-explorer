import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { BufferGeometry, DoubleSide, Float32BufferAttribute, FrontSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'

// Cast through the actual shipped triangles, including the old atlas mesh.
// Looking only at the added skins would miss an overlapping gold triangle.
for (const [name, sections, normal] of [
  ['shenzhou-forward', 8, new Vector3(0,0,-1)],
  ['shenzhou-nadir', 8, new Vector3(0,1,0)],
  ['tianzhou', 6, new Vector3(0,0,-1)],
] as const) test(name+' has continuous cell faces and separate reverse faces',()=>{
  const b=readFileSync(new URL('../public/tiangong/visitors/tiangong-'+name+'.glb',import.meta.url))
  const length=b.readUInt32LE(12)
  const doc=JSON.parse(b.toString('utf8',20,20+length))
  function read(id:number):number[] {
    const a=doc.accessors[id], view=doc.bufferViews[a.bufferView]
    const components=a.type==='VEC3'?3:1
    const bytes=a.componentType===5126 || a.componentType===5125?4:2
    const values=[]
    for(let i=0;i<a.count;i++) for(let k=0;k<components;k++){
      const at=28+length+(view.byteOffset??0)+(a.byteOffset??0)+i*(view.byteStride??bytes*components)+k*bytes
      switch(a.componentType){
        case 5122: values.push(Math.max(-1,b.readInt16LE(at)/32767));break
        case 5123: values.push(b.readUInt16LE(at));break
        case 5125: values.push(b.readUInt32LE(at));break
        case 5126: values.push(b.readFloatLE(at));break
        default: assert.fail('Unsupported component type '+a.componentType)
      }
    }
    return values
  }
  const meshes:Mesh<BufferGeometry,MeshBasicMaterial>[]=[]
  for(const index of doc.scenes[doc.scene??0].nodes){
    const node=doc.nodes[index]
    for(const p of doc.meshes[node.mesh].primitives){
      const geo=new BufferGeometry()
      geo.setAttribute('position',new Float32BufferAttribute(read(p.attributes.POSITION),3))
      if(p.indices!==undefined) geo.setIndex(read(p.indices))
      const m=doc.materials[p.material]
      const obj=new Mesh(geo,new MeshBasicMaterial({side:m.doubleSided?DoubleSide:FrontSide}))
      obj.name=m.name
      if(node.scale)obj.scale.fromArray(node.scale)
      if(node.translation)obj.position.fromArray(node.translation)
      if(node.rotation)obj.quaternion.fromArray(node.rotation)
      obj.updateMatrixWorld()
      meshes.push(obj)
    }
  }
  const cells=meshes.find(m=>m.name==='Cell face')!
  const vertices=cells.geometry.getAttribute('position')
  assert.equal(vertices.count,sections*6)
  let left=0
  for(let start=0;start<vertices.count;start+=6){
    const points=Array.from({length:6},(_,i)=>new Vector3().fromBufferAttribute(vertices,start+i))
    const lo=points.reduce((v,p)=>v.min(p),points[0].clone())
    const hi=points.reduce((v,p)=>v.max(p),points[0].clone())
    if(hi.x<0)left++
    const span=hi.clone().sub(lo)
    assert(span.x>1 && Math.max(span.y,span.z)>1)
    for(const u of [.15,.42,.83])for(const v of [.22,.69,.86]){
      const sample=lo.clone().add(new Vector3(span.x*u,span.y*v,span.z*v))
      for(const side of [1,-1]){
        const eye=sample.clone().addScaledVector(normal,side*4)
        const ray=new Raycaster(eye,normal.clone().multiplyScalar(-side))
        const hit=ray.intersectObjects(meshes,false)[0]
        assert.equal(hit?.object.name,side===1?'Cell face':'Insulated backing')
      }
    }
  }
  assert.equal(left,sections/2)
})
