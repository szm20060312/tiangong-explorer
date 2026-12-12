import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Mesh, Raycaster, Vector3, type Object3D } from 'three'
import { part, auditAsset as readAsset } from '../scripts/asset-geometry.ts'
import { anchorFrames, connect, craftFiles, detach, owner, preset, solve, type ModuleId, type Port } from '../src/layout.ts'
import { dockingContacts } from '../src/dock-contacts.ts'
import { flightGuideFit, guideFit, installDockGuides, setGuideFit } from '../src/docking-guides.ts'
import { planCraftChange, planTransition, sampleStep } from '../src/transition.ts'
import { crossing, triangles, type Tree } from './support/mesh-intersection.ts'

const station=part(await readAsset('tiangong-t.glb'),'Station'),core=part(station,'Tianhe')
const anchor=(s:string)=>part(core,'Port_'+s).matrix.clone()
const frames=anchorFrames({Port_Forward:anchor('Forward'),Port_Aft:anchor('Aft'),Port_Nadir:anchor('Nadir'),
  Port_WentianSide:anchor('WentianSide'),Port_MengtianSide:anchor('MengtianSide')})
const modules:Record<ModuleId,Object3D>={Tianhe:core,Wentian:part(station,'Wentian'),Mengtian:part(station,'Mengtian'),
  Shenzhou14:await readAsset('visitors/'+craftFiles.Shenzhou14),Shenzhou15:await readAsset('visitors/'+craftFiles.Shenzhou15),
  Tianzhou5:await readAsset('visitors/'+craftFiles.Tianzhou5)}
const contacts=dockingContacts(frames),ports=Object.keys(frames) as Port[]
for(const id of Object.keys(modules) as ModuleId[]){
  if(id!=='Tianhe')installDockGuides(modules[id],id,frames[`${id}/dock`])
  contacts.install(modules[id],id)
}
const socket=(p:Port)=>part(modules[owner(p)],'DockSocket:'+p)
function hardware(mesh:Mesh){
  for(let n:Object3D|null=mesh;n;n=n.parent)if(n.name.startsWith('DockSocket:'))return true
  return false
}
const patch=(p:Port,include:(m:Mesh)=>boolean)=>triangles(modules[owner(p)],frames[p],include)
const parts=['SocketBase','CaptureFace','BufferRods','CaptureClaws','LockDogs']
const identity=new Matrix4()
function clear(a:Tree,b:Tree,m:Matrix4,label:string){
  const hit=crossing(a,b,m)
  assert(!hit,label+' '+hit)
}

test('十个端口逐个检查原环与安装座贴合，锁紧面落在真实端口平面',()=>{
  for(const p of ports){
    const id=owner(p),module=modules[id],sock=socket(p)
    const k=p.split('/')[1],suffix=k==='dock' && (id==='Wentian'||id==='Mengtian')?id+'Dock':k[0].toUpperCase()+k.slice(1)
    const rim=part(module,'Rim_'+suffix),base=part(sock,'SocketBase'),face=part(sock,'CaptureFace')
    module.updateWorldMatrix(true,true)
    const world=sock.matrixWorld,axis=new Vector3(0,0,1).transformDirection(world)
    for(let i=0;i<12;i++){
      const a=(i+.29)*Math.PI/6
      const position=(r:number,z:number)=>new Vector3(r*Math.cos(a),r*Math.sin(a),z).applyMatrix4(world)
      const ray=new Raycaster(position(.73,.35),axis.clone().negate(),0,1)
      assert(Math.abs(ray.intersectObject(face)[0].distance-.35)<1e-5,p+' face')
      // Find the middle of the actual (model-specific) bearing band along this ray.
      let landed=false
      for(let r=.63;r<.76;r+=.002){
        const from=position(r,0),under=position(r,-.212)
        const native=new Raycaster(from,axis.clone().negate(),0,.2).intersectObject(rim)[0]
        // The underside is back-facing from the cavity; shoot outwards at it.
        const foot=new Raycaster(under,axis,0,.2).intersectObject(base)[0]
        if(!native||!foot)continue
        if(Math.abs(native.distance-.112)<1e-5 && Math.abs(foot.distance-.10)<1e-5){landed=true;break}
      }
      assert(landed,p+' disconnected base at '+i)
    }
  }
})

test('35 对可配接口，两种主客顺序及四档滚转角，检查完整接口三角面',()=>{
  let free=preset('afterArrival')
  for(const edge of free.links)free=detach(free,edge.guest,frames)
  const cache=new Map<string,Tree>()
  let count=0
  for(const host of ports)for(const guest of ports){
    const a=owner(host),b=owner(guest)
    if(a===b)continue
    for(const twist of [0,90,180,-90]){
      const joined=connect(free,host,guest,twist)
      contacts.settle(joined)
      function seated(p:Port){
        const fit=guideFit(joined,owner(p)),k=p+JSON.stringify(fit)
        setGuideFit(modules[owner(p)],fit)
        if(!cache.has(k))cache.set(k,patch(p,()=>true))
        return cache.get(k)!
      }
      const poses=solve(joined,frames)
      const m=poses.get(a)!.clone().multiply(frames[host]).invert().multiply(poses.get(b)!).multiply(frames[guest])
      clear(seated(guest),seated(host),m,guest+' → '+host+' '+twist+'°')
      assert(new Vector3().setFromMatrixPosition(m).length()<1e-8)
      assert(m.elements[10]<-.999999)
      count++
    }
  }
  assert.equal(count,280)
})

test('径向口负对照：旧安装深度会让两种实验舱的导向瓣侧壁穿入天和',()=>{
  const peer='Tianhe/nadir',coreMesh=patch(peer,m=>!hardware(m))
  let free=preset('tee')
  for(const edge of free.links)free=detach(free,edge.guest,frames)
  for(const id of ['Wentian','Mengtian'] as const){
    const self:Port=`${id}/dock`,l=connect(free,peer,self,0),fit=guideFit(l,id)!
    const m=frames[peer].clone().invert().multiply(solve(l,frames).get(id)!).multiply(frames[self])
    setGuideFit(modules[id],{...fit,inset:.025})
    assert(crossing(patch(self,m=>!hardware(m)),coreMesh,m),id+' failed to reproduce original flank intersection')
    setGuideFit(modules[id],fit)
    clear(patch(self,m=>!hardware(m)),coreMesh,m,id)
  }
})

test('十种对侧端口的对接、转位或撤离，检查两侧机构、导向瓣和套筒之间的穿透',()=>{
  const forward=planTransition(preset('inline'),'afterArrival',frames)!
  const reverse=planTransition(preset('afterArrival'),'inline',frames)!
  const free=detach(preset('tee'),'Mengtian/dock',frames)
  free.roots.Mengtian!.translation[0]+=4
  const custom=([
    ['Shenzhou14','Wentian'],['Shenzhou15','Mengtian'],['Tianzhou5','Shenzhou14'],
    ['Shenzhou14','Shenzhou15'],['Shenzhou15','Tianzhou5'],
  ] as const).map(([ship,peer],i)=>{
    let pair=preset('afterArrival')
    for(const edge of pair.links)pair=detach(pair,edge.guest,frames)
    // Isolate the hand-built pair from the core and rotate its root. Cover
    // departure both when the disappearing vehicle is the host and the guest.
    for(const id of [ship,peer])pair.roots[id]={translation:[150,80,50],rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2]}
    const a:Port=`${ship}/dock`,b:Port=`${peer}/dock`
    return planCraftChange(connect(pair,i%2?a:b,i%2?b:a,90),ship,false,frames).step!
  })
  const cache=new Map<string,Tree>()
  function shell(p:Port,k:string,stable=true){
    const key=p+k
    if(!stable)return patch(p,m=>!hardware(m))
    if(!cache.has(key))cache.set(key,patch(p,m=>!hardware(m)))
    return cache.get(key)!
  }
  const checked=new Set<Port>()
  for(const step of [...forward,...reverse,...planTransition(free,'tee',frames)!,...custom]){
    const self:Port=`${step.id}/dock` as Port
    const peers=new Set([step.port])
    if(step.kind==='transfer')peers.add(step.before.links.find(e=>e.guest===self)!.host)
    for(const id of Object.keys(modules) as ModuleId[])setGuideFit(modules[id],guideFit(step.before,id))
    let last=''
    // Set DOCK_AUDIT_HZ=60 to run the slower full-mesh sweep at display rate.
    const n=step.seconds*Number(process.env.DOCK_AUDIT_HZ??8)
    for(let i=0;i<=n;i++){
      const t=i/n,f=sampleStep(step,t,frames)
      const fit=flightGuideFit(step,t)
      setGuideFit(modules[step.id],fit)
      contacts.update(step,f)
      const dock=f.poses.get(step.id)!.clone().multiply(frames[self])
      const key=[f.port,...dock.elements,...f.ring.face.elements,f.ring.caught,f.ring.locked,fit?.roll].join(',')
      if(key===last)continue
      last=key
      const l=step.summary+' '+t.toFixed(4),body=shell(self,JSON.stringify(fit),!(t>.44 && t<.48 && step.kind==='transfer'))
      const moving=patch(self,hardware)
      clear(moving,body,identity,l+' moving socket against its shell')
      const items=parts.map(name=>patch(self,mesh=>mesh.name===name))
      for(let j=0;j<items.length;j++)for(let k=0;k<j;k++)clear(items[j],items[k],identity,l+' actuator against actuator')
      for(const peer of peers){
        const m=f.poses.get(owner(peer))!.clone().multiply(frames[peer]).invert().multiply(dock)
        if(new Vector3().setFromMatrixPosition(m).length()>2.4)continue
        checked.add(peer)
        const receiver=shell(peer,JSON.stringify(guideFit(step.before,owner(peer)))),other=patch(peer,hardware)
        clear(moving,receiver,m,l);clear(body,other,m,l);clear(moving,other,m,l)
        clear(other,receiver,identity,l+' receiver socket against its shell')
      }
    }
  }
  assert.deepEqual(checked,new Set(ports))
})
