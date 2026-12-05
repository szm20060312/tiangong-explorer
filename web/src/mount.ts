import { BufferGeometry, Float32BufferAttribute, Matrix4, Mesh, Object3D, Vector3 } from 'three'

// Cut a cylindrical footprint out of the *triangulated* node skin. Retain
// the original triangle planes all the way to the seam, including between
// vertices. A flat flange or a sampled height map bridges those creases.
const radius=.19
const sides=48
const apothem=radius*Math.cos(Math.PI/sides)
const normals=Array.from({length:sides},(_,i)=>{
  const a=(i+.5)*2*Math.PI/sides
  return new Vector3(Math.cos(a),Math.sin(a),0)
})

function clip(triangle:Vector3[]){
  let polygon=triangle
  for(const n of normals){
    const next:Vector3[]=[]
    let a=polygon[polygon.length-1],da=a.dot(n)-apothem
    for(const b of polygon){
      const db=b.dot(n)-apothem
      if((da<0)!==(db<0))next.push(a.clone().lerp(b,da/(da-db)))
      if(db<=0)next.push(b)
      a=b; da=db
    }
    if(next.length<3)return []
    polygon=next
  }
  return polygon
}

// post is in Station coordinates, with +Z pointing into the wall.
export function mountingPad(station:Object3D,post:Matrix4,length:number){
  const hub=station.getObjectByName('Part_hub')!
  hub.updateWorldMatrix(true,true)
  const local=station.matrixWorld.clone().multiply(post).invert()
  const faces:Vector3[][]=[]
  let top=Infinity
  hub.traverse(mesh=>{
    if(!(mesh instanceof Mesh))return
    const transform=local.clone().multiply(mesh.matrixWorld)
    const {index,attributes:{position}}=mesh.geometry
    const a=new Vector3(),b=new Vector3(),c=new Vector3()
    function read(i:number,v:Vector3){
      v.fromBufferAttribute(position,index?index.getX(i):i).applyMatrix4(transform)
    }
    for(let i=0;i<(index?.count??position.count);i+=3){
      read(i,a);read(i+1,b);read(i+2,c)
      if(Math.min(a.x,b.x,c.x)>radius || Math.max(a.x,b.x,c.x)<-radius ||
         Math.min(a.y,b.y,c.y)>radius || Math.max(a.y,b.y,c.y)<-radius ||
         Math.min(a.z,b.z,c.z)>length+.3 || Math.max(a.z,b.z,c.z)<length-.3)continue
      // Reverse the skin winding so the sole faces into the skin.
      if((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)>=0)continue
      const polygon=clip([a.clone(),c.clone(),b.clone()])
      if(!polygon.length)continue
      for(const p of polygon)top=Math.min(top,p.z)
      faces.push(polygon)
    }
  })
  if(!faces.length)throw new Error('未找到转位支座下方的节点舱外壁')
  top-=.038
  const positions:number[]=[]
  const tri=(a:Vector3,b:Vector3,c:Vector3)=>positions.push(...a.toArray(),...b.toArray(),...c.toArray())
  const center=new Vector3(0,0,top)
  for(const face of faces){
    for(let i=1;i<face.length-1;i++)tri(face[0],face[i],face[i+1])
    for(let i=0;i<face.length;i++){
      const a=face[i],b=face[(i+1)%face.length]
      if(!normals.some(n=>Math.abs(n.dot(a)-apothem)<1e-8 && Math.abs(n.dot(b)-apothem)<1e-8))continue
      const c=a.clone().setZ(top),d=b.clone().setZ(top)
      tri(b,a,c);tri(b,c,d);tri(d,c,center)
    }
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.computeVertexNormals()
  return {geometry,top}
}
