import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Matrix4, Mesh, Vector3, type Object3D } from 'three'
import { part, auditAsset as readAsset } from '../scripts/asset-geometry.ts'
import { anchorFrames, connect, craftFiles, detach, owner, preset, solve, type ModuleId, type Port } from '../src/layout.ts'
import { flightGuideFit, guideFit, installDockGuides, setGuideFit } from '../src/docking-guides.ts'
import { planTransition, sampleStep } from '../src/transition.ts'

const station=await readAsset('tiangong-t.glb'),core=part(station,'Tianhe')
const anchor=(key:string)=>part(core,'Port_'+key).matrix.clone()
const frames=anchorFrames({Port_Forward:anchor('Forward'),Port_Aft:anchor('Aft'),Port_Nadir:anchor('Nadir'),
  Port_WentianSide:anchor('WentianSide'),Port_MengtianSide:anchor('MengtianSide')})
const modules:Partial<Record<ModuleId,Object3D>>={Tianhe:core,Wentian:part(station,'Wentian'),Mengtian:part(station,'Mengtian')}
for(const [id,file] of Object.entries(craftFiles))modules[id as ModuleId]=await readAsset('visitors/'+file)
for(const [id,module] of Object.entries(modules))if(id!=='Tianhe')
  installDockGuides(module,id as Exclude<ModuleId,'Tianhe'>,frames[(id+'/dock') as Port])

// Probe the indexed GLB surfaces, including the recess below each tip. A
// centred pair of rings or a collision box says nothing about petal clearance.
type Facet={a:Vector3;b:Vector3;c:Vector3;det:number}
function aperture(port:Port){
  const module=modules[owner(port)]!
  module.updateWorldMatrix(true,true)
  const local=frames[port].clone().invert().multiply(module.matrixWorld.clone().invert())
  const region=new Box3(new Vector3(-.61,-.61,-.48),new Vector3(.61,.61,.33))
  const grid=new Map<number,Facet[]>(),points=new Map<string,Vector3>(),cell=.04
  const key=(x:number,y:number)=>x+128*y
  function probe(p:Vector3){
    if(p.z>-.07 && p.z<.33 && Math.hypot(p.x,p.y)<.55)
      points.set(p.toArray().map(v=>Math.round(v*1e5)).join(','),p)
  }
  module.traverse(mesh=>{
    if(!(mesh instanceof Mesh) || !mesh.geometry.index)return
    const g=mesh.geometry,mat=local.clone().multiply(mesh.matrixWorld)
    g.computeBoundingBox()
    if(!g.boundingBox!.clone().applyMatrix4(mat).intersectsBox(region))return
    const pos=g.getAttribute('position'),indices=g.index!.array
    const xyz=Array.from({length:pos.count},(_,i)=>new Vector3().fromBufferAttribute(pos,i).applyMatrix4(mat))
    for(let i=0;i<indices.length;i+=3){
      const a=xyz[indices[i]],b=xyz[indices[i+1]],c=xyz[indices[i+2]]
      const box=new Box3().setFromPoints([a,b,c]).intersect(region)
      if(box.isEmpty())continue
      probe(a);probe(b);probe(c);probe(a.clone().add(b).add(c).multiplyScalar(1/3))
      const det=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
      if(Math.abs(det)<1e-12)continue
      const face={a,b,c,det}
      for(let x=Math.floor(box.min.x/cell);x<=Math.floor(box.max.x/cell);x++)
        for(let y=Math.floor(box.min.y/cell);y<=Math.floor(box.max.y/cell);y++){
          const k=key(x,y)
          if(!grid.has(k))grid.set(k,[])
          grid.get(k)!.push(face)
        }
    }
  })
  assert(points.size>100,'missing guides at '+port)
  return {points:[...points.values()],height(x:number,y:number){
    let top=-Infinity
    for(const {a,b,c,det} of grid.get(key(Math.floor(x/cell),Math.floor(y/cell)))??[]){
      const u=((x-a.x)*(c.y-a.y)-(y-a.y)*(c.x-a.x))/det
      const v=((b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x))/det
      if(u>=0 && v>=0 && u+v<=1)top=Math.max(top,a.z+u*(b.z-a.z)+v*(c.z-a.z))
    }
    return top
  }}
}
type Surface=ReturnType<typeof aperture>
const fixed=new Map<Port,Surface>()
function receiver(port:Port){
  if(!fixed.has(port))fixed.set(port,aperture(port))
  return fixed.get(port)!
}
function clearance(src:Surface,dst:Surface,transform:Matrix4){
  let min=Infinity
  const p=new Vector3()
  for(const q of src.points){
    p.copy(q).applyMatrix4(transform)
    if(p.z<=.33 && Math.hypot(p.x,p.y)<.55)min=Math.min(min,p.z-dst.height(p.x,p.y))
  }
  return min
}
const gap=(a:Surface,b:Surface,m:Matrix4)=>Math.min(clearance(a,b,m),clearance(b,a,m.clone().invert()))

test('问天回前向口：同相位确实会穿模，错位后两侧瓣尖同时伸入对侧空隙',()=>{
  const step=planTransition(preset('elbow'),'inline',frames)![0],port=step.port
  const module=modules.Wentian!,self='Wentian/dock'
  const m=frames[port].clone().invert().multiply(step.end).multiply(frames[self])
  const host=receiver(port)
  setGuideFit(module,{roll:0,inset:0})
  assert(gap(aperture(self),host,m)<-.15,'negative control must detect the original interference')
  setGuideFit(module,guideFit(step.after,step.id))
  const guest=aperture(self)
  assert(gap(guest,host,m)>.005)
  // Neither face is backed away to fake clearance. Each set still projects
  // well past the mating plane, and each of its three tips enters a gap.
  for(const [surface,mat,opposite] of [[guest,m,host],[host,m.clone().invert(),guest]] as const){
    const sectors=new Set<number>()
    for(const tip of surface.points.filter(p=>p.z>.18)){
      const p=tip.clone().applyMatrix4(mat)
      assert(p.z<-.18 && opposite.height(p.x,p.y)<p.z)
      sectors.add(Math.floor(((Math.atan2(p.y,p.x)+2*Math.PI)%(2*Math.PI))/(2*Math.PI/3)))
    }
    assert.equal(sectors.size,3)
  }
})

test('手动换口保留舱体所选滚转角，正反选择主客端口均可交错入槽',()=>{
  let free=preset('afterArrival')
  for(const link of free.links)free=detach(free,link.guest,frames)
  const ports=Object.keys(frames) as Port[],cache=new Map<string,Surface>()
  const directions=new Map<Surface,Vector3[]>()
  function tips(s:Surface){
    if(directions.has(s))return directions.get(s)!
    const points=s.points.filter(p=>p.z>.018),angles=points.map(p=>Math.atan2(p.y,p.x))
    const center=Math.atan2(angles.reduce((v,a)=>v+Math.sin(3*a),0),angles.reduce((v,a)=>v+Math.cos(3*a),0))/3
    const bins=[new Vector3(),new Vector3(),new Vector3()]
    for(const [i,a] of angles.entries()){
      const k=(Math.round((a-center)/(Math.PI*2/3))+3)%3
      bins[k].addScaledVector(new Vector3(Math.cos(a),Math.sin(a),0),points[i].z**2)
    }
    assert(bins.every(v=>v.lengthSq()>0),'three projecting petals')
    const result=bins.map(v=>v.normalize())
    directions.set(s,result);return result
  }
  for(const a of ports)for(const b of ports)for(const twist of [0,90,180,-90]){
    if(owner(a)===owner(b))continue
    const l=connect(free,a,b,twist),poses=solve(l,frames)
    function surface(p:Port){
      const fit=guideFit(l,owner(p)),k=p+JSON.stringify(fit)
      setGuideFit(modules[owner(p)]!,fit)
      if(!cache.has(k))cache.set(k,aperture(p))
      return cache.get(k)!
    }
    const host=surface(a),guest=surface(b)
    const m=poses.get(owner(a))!.clone().multiply(frames[a]).invert().multiply(poses.get(owner(b))!).multiply(frames[b])
    const label=b+' → '+a+' '+twist+'°'
    assert(gap(guest,host,m)>.001,label)
    for(const v of tips(guest)){
      const dir=v.clone().transformDirection(m)
      const nearest=Math.min(...tips(host).map(other=>dir.angleTo(other)*180/Math.PI))
      assert(nearest>50 && nearest<67,label+' tip-to-tip angle '+nearest)
    }
  }
})

test('两次转位的正反行程及三船进出站，近场逐帧检查导向瓣与对侧端面的双向间隙',()=>{
  const steps=[...planTransition(preset('inline'),'afterArrival',frames)!,
    ...planTransition(preset('afterArrival'),'inline',frames)!]
  for(const step of steps){
    const id=step.id,self=(id+'/dock') as Port
    const layouts=step.kind==='transfer'?[step.before,step.after]:[step.kind==='depart'?step.before:step.after]
    for(const layout of layouts){
      const port=layout.links.find(l=>l.guest===self)!.host
      const fit=guideFit(layout,id)!
      setGuideFit(modules[id]!,fit)
      const guest=aperture(self),host=receiver(port)
      const inv=frames[port].clone().invert()
      let previous:Matrix4|undefined
      const n=step.seconds*60
      for(let i=0;i<=n;i++){
        const t=i/n,frame=sampleStep(step,t,frames)
        const m=inv.clone().multiply(frame.poses.get(id)!).multiply(frames[self])
        // Bounding spheres of the two measured interface patches.
        if(new Vector3().setFromMatrixPosition(m).length()>1.45 || previous?.equals(m))continue
        previous=m
        const current=flightGuideFit(step,t)!
        assert(Math.abs(current.roll-fit.roll)<1e-8,'guide rotated while still engaged at '+port)
        const d=gap(guest,host,m)
        assert(d>.001,`${id} ${port} t=${t} clearance=${d} m`)
      }
    }
  }
})
