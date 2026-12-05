import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { Box3, InstancedMesh, Matrix4, Mesh, Vector3, type Object3D } from 'three'
import { part, readAsset } from './asset-geometry.ts'
import { craftFiles, isCraft, moduleIds, type ModuleId } from '../src/layout.ts'

type Axis='x'|'y'|'z'
// Enclose every triangle across *all* slabs it spans. No docking trim.
// A separate sparse set of real surface points guards against looking
// through empty space between wings or disconnected modules.
function measure(root:Object3D, axis:Axis, exclude?:Object3D) {
  const inv=root.matrixWorld.clone().invert(), inst=new Matrix4()
  const boxes=new Map<number,Box3>(), points=new Map<string,Vector3>()
  const tri=[new Vector3(),new Vector3(),new Vector3()], bb=new Box3()
  const min=new Vector3(),max=new Vector3()
  const width=exclude ? .85 : 2
  function sample(p:Vector3){
    const k=[Math.round(p.x),Math.round(p.y),Math.round(p.z)].join(',')
    if(!points.has(k)) points.set(k,p.clone())
  }
  root.traverse(obj=>{
    if(!(obj instanceof Mesh))return
    for(let p=obj.parent;p;p=p.parent)if(p===exclude)return
    const {index,attributes:{position}}=obj.geometry
    const vertices=new Float64Array(position.count*3)
    for(let j=0;j<(obj instanceof InstancedMesh?obj.count:1);j++){
      const m=inv.clone().multiply(obj.matrixWorld)
      if(obj instanceof InstancedMesh){obj.getMatrixAt(j,inst);m.multiply(inst)}
      for(let i=0;i<position.count;i++)
        min.fromBufferAttribute(position,i).applyMatrix4(m).toArray(vertices,i*3)
      for(let i=0;i<(index?.count??position.count);i+=3){
        for(let t=0;t<3;t++)tri[t].fromArray(vertices,(index?index.getX(i+t):i+t)*3)
        bb.setFromPoints(tri)
        // Only referenced vertices count as witnesses, even on shared buffers.
        sample(tri[0])
        for(let s=Math.floor(bb.min[axis]/width);s<=Math.floor(bb.max[axis]/width);s++){
          if(!boxes.has(s))boxes.set(s,new Box3())
          min.copy(bb.min);max.copy(bb.max)
          min[axis]=Math.max(min[axis],s*width)
          max[axis]=Math.min(max[axis],(s+1)*width)
          boxes.get(s)!.expandByPoint(min).expandByPoint(max)
        }
      }
    }
  })
  const mm=(v:Vector3,round:(x:number)=>number)=>v.toArray().map(x=>round(x*1000))
  return {
    boxes:Array.from(boxes.values(),b=>[...mm(b.min,Math.floor),...mm(b.max,Math.ceil)]),
    points:Array.from(points.values(),p=>mm(p,Math.round)).flat(),
  }
}

export async function measureCameraProxies(){
  const station=await readAsset('tiangong-t.glb')
  const proxies:Partial<Record<ModuleId,unknown>>={}
  for(const id of moduleIds){
    const root=isCraft(id)?await readAsset('visitors/'+craftFiles[id]):part(station,id)
    const lab=id==='Mengtian'||id==='Wentian'
    const arrays=isCraft(id)?'Part_arrays':'Part_'+id.toLowerCase()+'_arrays'
    const wing=part(root,arrays)
    proxies[id]={arrays,body:measure(root,lab?'x':id==='Shenzhou14'?'z':'y',wing),
      wing:measure(wing,lab?'y':'x')}
  }
  return proxies
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const data=await measureCameraProxies()
  await writeFile(new URL('../src/camera-proxies.json',import.meta.url),
    '{\n'+moduleIds.map(id=>JSON.stringify(id)+':'+JSON.stringify(data[id])).join(',\n')+'\n}\n')
}
