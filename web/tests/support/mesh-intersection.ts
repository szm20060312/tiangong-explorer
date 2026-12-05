import { Box3, InstancedMesh, Matrix4, Mesh, Ray, Triangle, Vector3, type Object3D } from 'three'

type ThreePoints=[Vector3,Vector3,Vector3]
type Face={p:ThreePoints;box:Box3;name:string}
export type Tree={box:Box3;faces?:Face[];children?:[Tree,Tree]}
const eps=.00001 // 0.01 mm. Flush bearings, mounting faces and shared edges may touch.
const axes=['x','y','z'] as const
const size=new Vector3()
function build(faces:Face[]):Tree{
  const box=new Box3()
  for(const face of faces)box.union(face.box)
  if(faces.length<=8)return {box,faces}
  box.getSize(size)
  const axis=size.x>size.y && size.x>size.z?'x':size.y>size.z?'y':'z'
  faces.sort((a,b)=>a.box.min[axis]+a.box.max[axis]-b.box.min[axis]-b.box.max[axis])
  const half=faces.length>>1
  return {box,children:[build(faces.slice(0,half)),build(faces.slice(half))]}
}
export function triangles(module:Object3D,frame:Matrix4,include:(m:Mesh)=>boolean){
  const faces:Face[]=[]
  module.updateWorldMatrix(true,true)
  const local=frame.clone().invert().multiply(module.matrixWorld.clone().invert())
  const region=new Box3(new Vector3(-1.15,-1.15,-.42),new Vector3(1.15,1.15,.45))
  module.traverse(mesh=>{
    if(!(mesh instanceof Mesh) || !include(mesh))return
    const g=mesh.geometry,pos=g.getAttribute('position'),index=g.index!
    if(!g.boundingBox)g.computeBoundingBox()
    for(let j=0;j<(mesh instanceof InstancedMesh?mesh.count:1);j++){
      const m=local.clone().multiply(mesh.matrixWorld)
      if(mesh instanceof InstancedMesh){const inst=new Matrix4();mesh.getMatrixAt(j,inst);m.multiply(inst)}
      if(!region.intersectsBox(g.boundingBox!.clone().applyMatrix4(m)))continue
      const xyz=Array.from({length:pos.count},(_,i)=>new Vector3().fromBufferAttribute(pos,i).applyMatrix4(m))
      for(let i=0;i<index.count;i+=3){
        const p:ThreePoints=[xyz[index.getX(i)],xyz[index.getX(i+1)],xyz[index.getX(i+2)]]
        const box=new Box3().setFromPoints(p)
        if(box.intersectsBox(region))faces.push({p,box,name:mesh.name||'guide insert'})
      }
    }
  })
  return build(faces)
}

const v=new Vector3(),direction=new Vector3(),normal=new Vector3(),hit=new Vector3(),ray=new Ray()
function cuts(a:ThreePoints,b:ThreePoints){
  normal.subVectors(b[1],b[0]).cross(v.subVectors(b[2],b[0])).normalize()
  const depth=a.map(p=>normal.dot(v.subVectors(p,b[0])))
  for(let i=0;i<3;i++){
    const j=(i+1)%3
    if(Math.min(depth[i],depth[j])>=-eps || Math.max(depth[i],depth[j])<=eps)continue
    const length=direction.subVectors(a[j],a[i]).length()
    ray.set(a[i],direction.divideScalar(length))
    if(ray.intersectTriangle(...b,false,hit) && hit.distanceTo(a[i])<length-eps &&
      Triangle.getBarycoord(hit,...b,v) && Math.min(v.x,v.y,v.z)>1e-7)return true
  }
  return false
}

// Broad phase only discards disjoint boxes. A failure identifies two actual
// triangles whose interiors cross, with transforms of each instance applied.
export function crossing(a:Tree,b:Tree,m=new Matrix4()):string|undefined{
  const boxes=new Map<Tree,Box3>()
  function visit(l:Tree,r:Tree):string|undefined{
    let box=boxes.get(l)
    if(!box){box=l.box.clone().applyMatrix4(m);boxes.set(l,box)}
    if(!box.intersectsBox(r.box))return
    if(l.faces && r.faces){
      for(const f of l.faces){
        const p=f.p.map(pt=>pt.clone().applyMatrix4(m)) as ThreePoints
        const bb=new Box3().setFromPoints(p)
        for(const q of r.faces){
          if(axes.some(k=>bb.max[k]<=q.box.min[k]+eps||q.box.max[k]<=bb.min[k]+eps))continue
          if(cuts(p,q.p)||cuts(q.p,p))return f.name+' × '+q.name
        }
      }
      return
    }
    const left=l.children && (!r.children || l.box.getSize(v).lengthSq()>r.box.getSize(v).lengthSq())
    for(const c of (left?l.children:r.children)!){
      const found=left?visit(c,r):visit(l,c)
      if(found)return found
    }
  }
  return visit(a,b)
}
