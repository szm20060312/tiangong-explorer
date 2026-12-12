// Derive both display levels from the calibrated meshes. Keep the same node,
// primitive and material order so a resolution change only swaps geometries.
import {readFile, writeFile, mkdir} from 'node:fs/promises'
import {MeshoptEncoder as encoder, MeshoptSimplifier as simplifier} from 'meshoptimizer'
import {craftFiles,cabinIds} from '../src/layout.ts'
import {dirname} from 'node:path'
import {fileURLToPath} from 'node:url'

const dir=new URL('../public/tiangong/',import.meta.url)
await Promise.all([encoder.ready,simplifier.ready])
const ext='EXT_meshopt_compression'
const pad=n=>Math.ceil(n/4)*4
function word(n){
  const b=Buffer.alloc(4)
  b.writeUInt32LE(n)
  return b
}
function readGlb(b){
  const end=20+b.readUInt32LE(12)
  const g=JSON.parse(b.subarray(20,end))
  const bin=b.subarray(end+8)
  const raw=view=>{
    const {byteOffset=0,byteLength}=g.bufferViews[view]
    return bin.subarray(byteOffset,byteOffset+byteLength)
  }
  const array=id=>{
    const a=g.accessors[id],v=raw(a.bufferView)
    if(a.byteOffset||g.bufferViews[a.bufferView].byteStride)throw Error('Expected tightly packed source')
    const Type=({5126:Float32Array,5123:Uint16Array,5125:Uint32Array})[a.componentType]
    return new Type(v.buffer,v.byteOffset,v.byteLength/Type.BYTES_PER_ELEMENT)
  }
  return {g,raw,array}
}
// The flexible blankets contain hundreds of disconnected, very thin cells.
// A global triangle budget can discard a whole cell or fold it behind the foil.
// Fit a plane to each separate cell and keep the original seams and tilt.
function blankets(triangles,pos,norm,blue){
  const parent=Uint32Array.from({length:pos.length/3},(_,i)=>i)
  function root(i){
    while(i!==parent[i]){parent[i]=parent[parent[i]];i=parent[i]}
    return i
  }
  for(let i=0;i<triangles.length;i+=3){
    parent[root(triangles[i])]=root(triangles[i+1])
    parent[root(triangles[i+2])]=root(triangles[i+1])
  }
  const cells=Map.groupBy(parent.keys(),root),indices=[]
  for(let i=0;i<triangles.length;i+=3){
    if(cells.get(root(triangles[i])).length<100)indices.push(...triangles.subarray(i,i+3))
  }
  for(const cell of cells.values()){
    if(cell.length<100)continue
    const mean=[0,0,0],min=[Infinity,Infinity],max=[-Infinity,-Infinity]
    for(const j of cell)for(let k=0;k<3;k++){
      const v=pos[3*j+k]
      mean[k]+=v/cell.length
      if(k<2){min[k]=Math.min(min[k],v);max[k]=Math.max(max[k],v)}
    }
    let xx=0,xy=0,yy=0,xz=0,yz=0
    for(const j of cell){
      const x=pos[3*j]-mean[0],y=pos[3*j+1]-mean[1],z=pos[3*j+2]-mean[2]
      xx+=x*x;xy+=x*y;yy+=y*y;xz+=x*z;yz+=y*z
    }
    const det=xx*yy-xy*xy
    const a=(xz*yy-xy*yz)/det,b=(yz*xx-xy*xz)/det
    const f=(blue?-1:1)/Math.hypot(a,b,1)
    for(const [k,x,y] of [[0,min[0],min[1]],[1,max[0],min[1]],[2,max[0],max[1]],[3,min[0],max[1]]]){
      pos.set([x,y,mean[2]+a*(x-mean[0])+b*(y-mean[1])],cell[k]*3)
      norm.set([-a*f,-b*f,f],cell[k]*3)
    }
    const [u,v,w,t]=cell
    indices.push(...(blue?[u,w,v,u,t,w]:[u,v,w,u,w,t]))
  }
  return indices
}
function reduce(name,triangles,pos,norm,material){
  // Preserve original hub skin (mounting pads), all mating faces and decals.
  if(/Rim_|Part_hub/.test(name)||triangles.length<=4500)return triangles
  const wing=name.includes('arrays')
  if(wing && /^solar_(gold|blue)/.test(material))return blankets(triangles,pos,norm,material.startsWith('solar_blue'))
  const core=name.includes('tianhe')
  const keep=new Uint8Array(pos.length/3)
  if(!wing)for(let i=0;i<pos.length;i+=3){
    const x=pos[i],y=pos[i+1]-(core ? .237 : 0),z=pos[i+2]
    if(x*x+y*y+z*z<1.36**2)keep[i/3]=1
  }
  const strut=wing && (material.startsWith('metal_silver') || name.includes('wentian') && material==='material_0')
  const target=Math.max(150,Math.floor(triangles.length*(strut ? .135 : wing ? .012 : .056)/3))*3
  const [indices]=simplifier.simplifyWithAttributes(triangles,pos,3,norm,3,[.002,.002,.002],
    keep,target,.06,['Permissive','Prune','Regularize'])
  return indices.length?indices:triangles
}
async function save(src,output,light,root){
  const {g,raw,array}=src
  const out={...g,nodes:[],meshes:[],accessors:[],bufferViews:[],extensionsUsed:[ext],extensionsRequired:[ext]}
  let offset=0,unpacked=0,count=0
  const chunks=[]
  function append(data){
    const view={buffer:0,byteOffset:offset,byteLength:data.byteLength}
    chunks.push(data,Buffer.alloc(pad(data.byteLength)-data.byteLength))
    offset+=pad(data.byteLength)
    return view
  }
  function encode(data,a,mode){
    const stride=data.byteLength/a.count
    const bytes=new Uint8Array(data.buffer,data.byteOffset,data.byteLength)
    const compressed=encoder.encodeGltfBuffer(bytes,a.count,stride,mode)
    const view={buffer:1,byteOffset:unpacked,byteLength:bytes.length,
      extensions:{[ext]:{...append(compressed),byteStride:stride,count:a.count,mode}}}
    unpacked+=pad(bytes.length)
    return out.accessors.push({...a,bufferView:out.bufferViews.push(view)-1})-1
  }
  function primitive(name,p){
    const pos=array(p.attributes.POSITION).slice()
    const normals=array(p.attributes.NORMAL).slice()
    const original=array(p.indices)
    const indices=Uint32Array.from(light?reduce(name,original,pos,normals,g.materials[p.material].name):original)
    const [remap,n]=encoder.reorderMesh(indices,true,true)
    count+=indices.length/3
    const small=n<65535
    const attributes={}
    for(const [key,id] of Object.entries(p.attributes)){
      const attr=g.accessors[id],data=key==='POSITION'?pos:key==='NORMAL'?normals:array(id),width=data.length/attr.count
      const values=new Float32Array(n*width)
      for(let i=0;i<attr.count;i++){
        const dst=remap[i]
        if(dst===undefined || dst>=n)continue
        for(let k=0;k<width;k++)values[dst*width+k]=data[i*width+k]
      }
      const next={...attr,count:n}
      if(key==='POSITION'){
        next.min=[Infinity,Infinity,Infinity];next.max=next.min.map(v=>-v)
        for(let i=0;i<values.length;i++){
          next.min[i%3]=Math.min(next.min[i%3],values[i])
          next.max[i%3]=Math.max(next.max[i%3],values[i])
        }
      }
      // Quantize lighting normals only. Socket and mounting positions stay in float32.
      if(light && key==='NORMAL'){
        for(let i=0;i<values.length;i++)values[i]=Math.round(values[i]*512)/512
      }
      attributes[key]=encode(values,next,'ATTRIBUTES')
    }
    return {...p,attributes,indices:encode(small?Uint16Array.from(indices):indices,
      {type:'SCALAR',componentType:small?5123:5125,count:indices.length},'TRIANGLES')}
  }
  function node(i){
    const obj={...g.nodes[i]},index=out.nodes.push(obj)-1
    if(obj.children)obj.children=obj.children.map(node)
    if(obj.mesh!=null){
      const m=g.meshes[obj.mesh]
      obj.mesh=out.meshes.push({...m,primitives:m.primitives.map(p=>primitive(obj.name,p))})-1
    }
    return index
  }
  out.scenes=[{nodes:(root?[g.nodes.findIndex(n=>n.name===root)]:g.scenes[0].nodes).map(node)}]
  out.images=g.images?.map(img=>({...img,bufferView:out.bufferViews.push(append(raw(img.bufferView)))-1}))
  out.buffers=[{byteLength:offset},{byteLength:unpacked,extensions:{[ext]:{fallback:true}}}]
  let json=Buffer.from(JSON.stringify(out))
  json=Buffer.concat([json,Buffer.alloc(pad(json.length)-json.length,32)])
  const bytes=Buffer.concat([Buffer.from('glTF'),word(2),word(28+json.length+offset),
    word(json.length),Buffer.from('JSON'),json,word(offset),word(0x004e4942),...chunks])
  const url=new URL(output,dir)
  await mkdir(dirname(fileURLToPath(url)),{recursive:true})
  await writeFile(url,bytes)
  console.log(output,count,'triangles',bytes.length,'bytes')
}
const station=readGlb(await readFile(new URL('tiangong-t.glb',dir)))
await save(station,'lite/tiangong-t.glb',true)
for(const id of cabinIds)await save(station,'detail/'+id+'.glb',false,id)
for(const [id,file] of Object.entries(craftFiles)){
  const src=readGlb(await readFile(new URL('visitors/'+file,dir)))
  await save(src,'lite/visitors/'+file,true)
  await save(src,'detail/'+id+'.glb',false)
}
