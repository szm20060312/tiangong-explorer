import test from 'node:test'
import assert from 'node:assert/strict'
import { DoubleSide, Matrix4, Mesh, Raycaster, Vector3, type Object3D } from 'three'
import { forEachVertex, part, auditAsset as readAsset } from '../scripts/asset-geometry.ts'
import { anchorFrames, craftFiles, detach, preset, type ModuleId } from '../src/layout.ts'
import { dockingContacts } from '../src/dock-contacts.ts'
import { installDockGuides, setGuideFit, flightGuideFit } from '../src/docking-guides.ts'
import { mechanism } from '../src/mechanism.ts'
import { dockingWindow, planTransition, point, sampleStep, type Step } from '../src/transition.ts'

const station=part(await readAsset('tiangong-t.glb'),'Station')
const core=part(station,'Tianhe')
const anchor=(key:string)=>part(core,'Port_'+key).matrix.clone()
const frames=anchorFrames({
  Port_Forward:anchor('Forward'),Port_WentianSide:anchor('WentianSide'),Port_MengtianSide:anchor('MengtianSide'),
  Port_Nadir:anchor('Nadir'),Port_Aft:anchor('Aft'),
})
const modules:Partial<Record<ModuleId,Object3D>>={Tianhe:core,Wentian:part(station,'Wentian'),Mengtian:part(station,'Mengtian')}
for(const [id,file] of Object.entries(craftFiles)){
  const vehicle=await readAsset('visitors/'+file)
  station.add(vehicle);modules[id as ModuleId]=vehicle
}
const contacts=dockingContacts(frames)
for(const id of Object.keys(modules) as ModuleId[]){
  if(id!=='Tianhe')installDockGuides(modules[id]!,id,frames[`${id}/dock`])
  contacts.install(modules[id]!,id)
}
const rig=mechanism(station)
station.traverse(node=>{if(node instanceof Mesh)node.material.side=DoubleSide})

const build=planTransition(preset('inline'),'afterArrival',frames)!
const back=planTransition(preset('afterArrival'),'inline',frames)!
const free=detach(preset('tee'),'Mengtian/dock',frames)
free.roots.Mengtian!.translation[0]+=4
const reset=planTransition(free,'tee',frames)!
const tolerance=.00001 // metres, 0.01 mm in the model
function draw(step:Step,t:number){
  const frame=sampleStep(step,t,frames)
  for(const [id,pose] of frame.poses){
    const node=modules[id]!
    pose.decompose(node.position,node.quaternion,node.scale)
  }
  setGuideFit(modules[step.id]!,flightGuideFit(step,t))
  contacts.update(step,frame)
  rig.update(step,frame,t)
  station.updateWorldMatrix(true,true)
  return frame
}

for(const id of ['Wentian','Mengtian']){
  test(id+' 转位底座中心、内圈和外缘贴合节点舱，正反转位中均固定',()=>{
    const step=build.find(s=>s.id===id&&s.kind==='transfer')!
    draw(step,.5)
    const post=part(station,id+'Mount')
    const sole=part(post,'MountPad')
    const fixed=post.matrixWorld.clone()
    const axis=new Vector3(0,0,1).transformDirection(fixed)
    // Independent double-sided rays compare the last foot surface and
    // first *actual* hull surface. Check both gaps and buried hardware.
    for(const radius of [0,.09,.155,.189])for(let i=0;i<(radius?48:1);i++){
      const angle=2*Math.PI*(i+.35)/48
      const origin=new Vector3(radius*Math.cos(angle),radius*Math.sin(angle),0).applyMatrix4(fixed)
      const ray=new Raycaster(origin,axis,0,2.2)
      const wall=ray.intersectObject(core)[0]
      const hits=ray.intersectObject(sole)
      assert(wall && hits.length>=2,'missing plate or wall')
      const gap=wall.distance-hits.at(-1)!.distance
      assert(Math.abs(gap)<tolerance,'signed gap '+gap+' at radius '+radius)
    }
    for(const direction of [step,back.find(s=>s.id===id&&s.kind==='transfer')!]){
      for(const t of [.15,.3,.5,.7,.85,.96]){
        draw(direction,t)
        assert(post.visible && post.matrixWorld.equals(fixed))
      }
    }
  })
}

const stages=['对接环接触','对接环捕获','缓冲','收拢','锁紧']
test('五个真实端口、反向转位及自由复位都先接触，再捕获、缓冲、收拢、锁紧',()=>{
  const steps=[...build,...back.filter(s=>s.kind==='transfer'),...reset]
  assert.equal(new Set(steps.map(s=>s.port)).size,5)
  for(const step of steps){
    const host=frames[step.port],inv=host.clone().invert()
    const rim=part(part(core,'DockSocket:'+step.port),'CaptureFace')
    // Shoot through the interior of the machined face, away from its bevel.
    const crest=new Vector3(.71,.12,0)
    const axis=new Vector3(0,0,1).transformDirection(host)
    const origin=crest.clone().applyMatrix4(host).addScaledVector(axis,-.1)
    const ray=new Raycaster(origin,axis,0,1)
    const plate=part(modules[step.id]!,'CaptureFace')
    const {touch,seated}=dockingWindow(step.kind)
    const before=draw(step,touch-.012)
    const passive=new Raycaster(origin.clone().addScaledVector(axis,.2),axis.clone().negate(),0,.2).intersectObject(rim)[0]
    assert(passive && Math.abs(passive.distance-.1)<tolerance)
    assert(!stages.includes(before.phase))
    assert.equal(before.ring.caught,0)
    const approaching=ray.intersectObject(plate)[0]
    assert(approaching && approaching.distance>.1+tolerance,step.summary+' capture approach')
    const seen=new Set<string>()
    const stroke=new Map<string,number>()
    let last=Infinity
    for(let i=0;i<=60;i++){
      const t=touch+(seated-touch)*i/60
      const frame=draw(step,t)
      if(stages.includes(frame.phase))seen.add(frame.phase)
      // A ray through the high point of the passive rim must hit the
      // rendered metal face there. Matching two anchor origins alone
      // would miss an axial gap, or a ring of the wrong radius.
      const hit=ray.intersectObject(plate)[0]
      assert(hit && Math.abs(hit.distance-.1)<tolerance,step.summary+' '+frame.phase)
      let low=Infinity
      forEachVertex(plate,inv,v=>{low=Math.min(low,v.z)})
      assert(Math.abs(low-crest.z)<tolerance,'face tilt or penetration')
      const travel=point(frame.poses.get(step.id)!).distanceTo(point(step.end))
      assert(travel<=last+tolerance)
      last=travel
      stroke.set(frame.phase,travel)
      if(frame.phase===stages[0])assert.equal(frame.ring.caught,0)
      if(frame.phase===stages[2]||frame.phase===stages[3]){
        assert.equal(frame.ring.caught,1)
        assert.equal(frame.ring.locked,0)
      }
      if(frame.phase===stages[4])assert(travel<tolerance)
    }
    assert.deepEqual([...seen],stages)
    assert(stroke.get(stages[1])!>stroke.get(stages[2])!+.01)
    assert(stroke.get(stages[2])!>stroke.get(stages[3])!+.05)
    assert.equal(draw(step,seated).ring.locked,1)
  }
})

test('离位时不误报捕获，撤离时解锁且不倒播捕获字幕',()=>{
  const step=build.find(s=>s.kind==='arrive')!
  const miss={...step,end:step.end.clone().premultiply(new Matrix4().makeTranslation(0,.012,0))}
  for(const t of [.5,.61,.69,.76]){
    const frame=sampleStep(miss,t,frames)
    assert(!stages.includes(frame.phase))
    assert.equal(frame.ring.caught,0)
    assert.equal(frame.ring.locked,0)
  }
  for(const step of back.filter(s=>s.kind==='depart')){
    assert.equal(draw(step,0).ring.locked,1)
    for(let i=1;i<=20;i++)assert(!stages.includes(draw(step,i/20).phase))
    assert.equal(draw(step,1).ring.caught,0)
  }
})
