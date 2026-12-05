import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Vector3 } from 'three'
import { part, readAsset } from '../scripts/asset-geometry.ts'
import { anchorFrames, detach, owner, preset, snapshots, solve, type PresetId } from '../src/layout.ts'
import { collides } from '../src/collision.ts'
import { planTransition, sampleStep, point } from '../src/transition.ts'

const model=await readAsset('tiangong-t.glb')
const anchor=(id:string)=>part(model,'Tianhe').matrixWorld.clone().invert().multiply(part(model,'Port_'+id).matrixWorld)
const frames=anchorFrames({
  Port_Forward:anchor('Forward'),Port_WentianSide:anchor('WentianSide'),Port_MengtianSide:anchor('MengtianSide'),
  Port_Aft:anchor('Aft'),Port_Nadir:anchor('Nadir'),
})
const ids=Object.keys(snapshots) as PresetId[]
function equal(a:Matrix4,b:Matrix4){
  assert(a.elements.every((v,i)=>Math.abs(v-b.elements[i])<1e-7))
}

test('20 种切换每秒采样 60 次，检查净空、转位臂连续抓接、端口和跳过结果',()=>{
  for(const a of ids)for(const b of ids){
    const steps=planTransition(preset(a),b,frames)!
    if(a===b){assert.equal(steps.length,0);continue}
    assert(steps.length)
    let previous=solve(preset(a),frames),wing=new Matrix4()
    for(const step of steps){
      const begin=sampleStep(step,0,frames)
      for(const [id,m] of previous)equal(begin.poses.get(id)!,m)
      if(previous.has('Mengtian'))equal(wing,begin.wing)
      const moving=new Set([step.id])
      const count=step.seconds*60
      if(step.kind!=='depart'){
        assert(!step.before.links.some(l=>l.host===step.port && owner(l.guest)!==step.id))
      }
      for(let i=0;i<=count;i++){
        const t=i/count
        const frame=sampleStep(step,t,frames)
        assert(!collides(frame.poses,moving,frame.wing),[a,b,step.id,t].join(' '))
        if(frame.arm){
          const {grip,base,shoulder}=frame.arm
          if(t>=.22 && t<=.91)assert.equal(grip,1)
          const local=new Vector3(step.id==='Mengtian'?1.36:-1.36,0,-2.39)
          assert(local.applyMatrix4(frame.poses.get(step.id)!).distanceTo(shoulder)<1e-6)
          assert(base.distanceTo(begin.arm!.base)<1e-8)
          assert(Math.abs(shoulder.distanceTo(base)-begin.arm!.shoulder.distanceTo(base))<.00001)
        }
        if(step.kind==='arrive' || step.kind==='depart'){
          const axis=new Vector3(0,0,1).transformDirection(frames[step.port])
          const offset=point(frame.poses.get(step.id)!).sub(point(step.end))
          assert(offset.dot(axis)>=-1e-8)
          assert(offset.cross(axis).length()<1e-7)
        }
      }
      const finish=sampleStep(step,1,frames)
      previous=solve(step.after,frames) // also validates occupancy and component roots
      for(const [id,m] of previous)equal(finish.poses.get(id)!,m)
      wing=previous.has('Mengtian')?finish.wing:new Matrix4()
    }
    const skipped=solve(preset(b),frames)
    assert.equal(previous.size,skipped.size)
    for(const [id,m] of skipped)equal(previous.get(id)!,m)
    equal(wing,new Matrix4())
  }
})

test('建造顺序和任务日期，梦天前向对接后才完全展开翼架；逆向操作明确为模拟',()=>{
  const steps=planTransition(preset('inline'),'afterArrival',frames)!
  assert.deepEqual(steps.map(s=>[s.id,s.kind,s.date]),[
    ['Wentian','transfer','2022-09-30'],['Mengtian','arrive','2022-11-01'],
    ['Mengtian','transfer','2022-11-03'],['Shenzhou14','arrive',''],
    ['Tianzhou5','arrive',''],['Shenzhou15','arrive','2022-11-30'],
  ])
  assert.equal(steps[1].port,'Tianhe/forward')
  assert(sampleStep(steps[1],.75,frames).wing.determinant()<.3)
  assert(sampleStep(steps[1],1,frames).wing.determinant()>.999)
  const back=planTransition(preset('afterArrival'),'inline',frames)!
  assert.deepEqual(back.map(s=>s.id),steps.map(s=>s.id).reverse())
  assert(back.every(s=>s.reverse && !s.date))
})

test('安全游离舱可复位，穿舱路径和非标准连接改用淡切',()=>{
  const free=detach(preset('tee'),'Mengtian/dock',frames)
  free.roots.Mengtian!.translation[0]+=4
  const path=planTransition(free,'tee',frames)!
  assert.deepEqual(path.map(s=>s.kind),['align'])
  assert.equal(path[0].date,'')
  free.roots.Mengtian!.translation[0]-=50
  assert.equal(planTransition(free,'tee',frames),null)
  assert.equal(planTransition(detach(preset('afterArrival'),'Shenzhou15/dock',frames),'tee',frames),null)
})
