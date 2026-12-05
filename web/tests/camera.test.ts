import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { measureCameraProxies } from '../scripts/camera-proxies.ts'
import { part, readAsset } from '../scripts/asset-geometry.ts'
import data from '../src/camera-proxies.json' with {type:'json'}
import { CameraWorld, constrain, distanceLimit, eyeRadius, shift } from '../src/camera-world.ts'
import { anchorFrames, craftFiles, moduleIds, isCraft, preset, solve } from '../src/layout.ts'
import { mechanism, wingRig } from '../src/mechanism.ts'
import { planTransition, sampleStep } from '../src/transition.ts'

const V=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const camera=new PerspectiveCamera(42,1.4,.1,500)
const radius=eyeRadius(camera)
const file=await readAsset('tiangong-t.glb')
const station=part(file,'Station')
const groups=Object.fromEntries(await Promise.all(moduleIds.map(async id=>{
  const g=isCraft(id)?await readAsset('visitors/'+craftFiles[id]):part(file,id)
  if(isCraft(id))station.add(g)
  return [id,g]
})))
const frames=anchorFrames(Object.fromEntries(['Forward','Aft','Nadir','MengtianSide','WentianSide'].map(
  name=>['Port_'+name,part(file,'Port_'+name).matrix.clone()])))
const wing=wingRig(part(file,'Part_mengtian_arrays'))
const rig=mechanism(station,frames)
const world=new CameraWorld()
function set(poses=solve(preset('tee'),frames),m=new Matrix4(),continuous=false){
  for(const id of moduleIds){
    const g=groups[id],pose=poses.get(id)
    g.visible=!!pose
    pose?.decompose(g.position,g.quaternion,g.scale)
  }
  wing(m)
  world.update(groups,station,radius,continuous)
}

test('镜头碰撞体与 6 个模型的全部三角面一致，包住近裁剪面的四角',async()=>{
  const generated=await measureCameraProxies()
  assert.equal(JSON.stringify(generated),JSON.stringify(data))
  for(const aspect of [.4,1,4]){
    const c=new PerspectiveCamera(42,aspect,.1,500)
    const h=.1*Math.tan(21*Math.PI/180)
    assert(eyeRadius(c)>V(h*aspect,h,.1).length())
  }
})

test('快速拉近不能跨越薄翼或舱壳；能贴翼片沿边移动并退回',()=>{
  set()
  const aim=V(-18,30,0),start={eye:V(-18,30,-70),aim}
  const end=world.sweep(start.eye,V(-18,30,40))
  assert(end.time<1 && end.eye.z < -radius)
  let view=constrain(world,camera,null,start,{eye:V(-18,30,-.05),aim})
  assert(view.eye.z < -radius)
  const oldY=view.eye.y
  for(let i=0;i<40;i++){
    view=constrain(world,camera,null,view,shift(view,V(0,.05,.04)))
    assert(world.clearance(view.eye)>0)
    assert(world.visible(view,camera,null))
  }
  assert(view.eye.y>oldY+.1)
  assert(constrain(world,camera,null,view,shift(view,V(0,0,-2))).eye.z<view.eye.z-1)
  assert(world.sweep(V(0,4,-80),V(0,4,80)).eye.z<-2)
  // An abrupt drag must not orbit to the other side of the same panel.
  const pivot=V(-18,30,0)
  const arc=constrain(world,camera,null,{eye:V(-18,30,-2),aim:pivot},{eye:V(-18,30,2),aim:pivot})
  assert(arc.eye.z<0 && world.clearance(arc.eye)>0)
})

test('各屏幕比例、持续横移和环绕有界，视野不落在翼片之间的空白处',()=>{
  set()
  for(const aspect of [.52,1.9,3.5]){
    const c=new PerspectiveCamera(42,aspect,.1,500)
    let view={aim:V(0,14,0),eye:V(0,14,-65)}
    const center=world.bounds(null).getCenter(V())
    for(let i=0;i<120;i++){
      const dest=i<40?shift(view,V(4,.1,0)):i<80?{eye:view.eye.clone().add(V(0,0,-20)),aim:view.aim}:
        {eye:view.eye.clone().sub(view.aim).applyAxisAngle(V(0,1,0),.23).add(view.aim),aim:view.aim}
      view=constrain(world,c,null,view,dest)
      assert(world.visible(view,c,null))
      assert(view.eye.distanceTo(center)<=distanceLimit(world.bounds(null),c)+1e-6)
      assert(world.clearance(view.eye)>0)
    }
  }
  assert(!world.visible({eye:V(6,30,-2),aim:V(6,30,0)},camera,null))
})

test('分离舱太阳翼跨过静止镜头时，保留原来一侧；被包围时退到安全点',()=>{
  set()
  const eye=V(-18,30,-1)
  const poses=solve(preset('tee'),frames)
  poses.get('Wentian')!.elements[14]-=4
  set(poses,new Matrix4(),true)
  const hit=world.sweep(eye,eye,true)
  assert(hit.time<1 && hit.eye.z < -4)
  assert(world.clearance(world.recover(hit.eye))>0)
  const inside=V(0,14,0)
  assert.equal(world.clearance(inside),0)
  assert(world.clearance(world.recover(inside))>0)
})

test('逐步检查来访飞船、转位臂及倾斜展收中的太阳翼保护范围',()=>{
  for(const step of planTransition(preset('inline'),'afterArrival',frames)!){
    for(const t of [.12,.37,.58,.72,.87]){
      const sample=sampleStep(step,t,frames)
      rig.update(step,sample,t)
      set(sample.poses,sample.wing,true)
      const pose=sample.poses.get(step.id)!
      assert(world.clearance(V().setFromMatrixPosition(pose))===0)
      if(sample.arm && sample.arm.grip===1){
        assert.equal(world.clearance(sample.arm.shoulder.clone().lerp(sample.arm.base,.5)),0)
      }
      if(step.id==='Mengtian'){
        const p=V(15,21,0).applyMatrix4(sample.wing).applyMatrix4(pose)
        assert.equal(world.clearance(p),0)
      }
    }
  }
  rig.hide()
  set()
})
