import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Vector3 } from 'three'
import { part, readAsset } from '../scripts/asset-geometry.ts'
import { anchorFrames, connect, detach, owner, portNames, preset, setCraftVisible, snapshots, solve, type Port, type PresetId } from '../src/layout.ts'
import { collides } from '../src/collision.ts'
import { planCraftChange, planTransition, sampleStep, point } from '../src/transition.ts'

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

for(const [craft,port,other] of [
  ['Shenzhou14','Tianhe/nadir','Shenzhou15'],
  ['Tianzhou5','Tianhe/aft','Shenzhou15'],['Shenzhou15','Tianhe/forward','Tianzhou5'],
] as const)test(craft+' 单船对接与撤离沿真实端口轴线，其他模型全程不动',()=>{
  let layout=setCraftVisible(preset('tee'),other,true,frames)
  const axis=new Vector3(0,0,1).transformDirection(frames[port])
  for(const visible of [true,false]){
    const original=solve(layout,frames)
    const {step,after}=planCraftChange(layout,craft,visible,frames)
    assert(step)
    assert.equal(step.port,port)
    assert.equal(step.date,'')
    assert.equal(step.kind,visible?'arrive':'depart')
    const dock=`${craft}/dock` as Port
    const fixed=solve(visible?after:layout,frames).get(craft)!
    equal(visible?sampleStep(step,1,frames).poses.get(craft)!:sampleStep(step,0,frames).poses.get(craft)!,fixed)
    const seat=fixed.clone().multiply(frames[dock])
    assert(point(seat).distanceTo(point(frames[port]))<1e-7)
    assert(new Vector3(0,0,1).transformDirection(seat).dot(axis)<-.999999)
    let previous=visible?Infinity:0
    const phases=new Set<string>()
    for(let i=0;i<=480;i++){
      const frame=sampleStep(step,i/480,frames)
      const offset=point(frame.poses.get(craft)!).sub(point(fixed)),distance=offset.dot(axis)
      assert(distance>=-1e-8 && offset.cross(axis).length()<1e-7)
      assert(visible?distance<=previous+1e-8:distance>=previous-1e-8)
      if(i===(visible?0:480))assert(distance>80)
      previous=distance
      phases.add(frame.phase)
      for(const [id,m] of original)if(id!==craft)equal(frame.poses.get(id)!,m)
      assert(!collides(frame.poses,new Set([craft]),frame.wing))
    }
    assert.deepEqual([...phases],visible
      ? ['接近'+portNames[port],'减速对准','对接环接触','对接环捕获','缓冲','收拢','锁紧','对接完成']
      : ['对接环解锁','伸出对接环','释放捕获','沿端口轴线撤离'])
    assert.equal(after.links.some(l=>l.host===port && l.guest===dock),visible)
    assert.deepEqual(after.links.filter(l=>l.guest!==dock),layout.links.filter(l=>l.guest!==dock))
    assert.equal(solve(after,frames).has(craft),visible)
    layout=after
  }
})

test('单船按钮保留端口占用检查，三艘飞船手动分离后均可直接收起',()=>{
  const line=preset('inline'),original=structuredClone(line)
  assert.throws(()=>planCraftChange(line,'Shenzhou15',true,frames),/前向端口已由问天实验舱占用/)
  assert.deepEqual(line,original)
  for(const craft of ['Shenzhou14','Tianzhou5','Shenzhou15'] as const){
    const free=detach(preset('afterArrival'),`${craft}/dock`,frames)
    const change=planCraftChange(free,craft,false,frames)
    assert.equal(change.step,null)
    assert(!change.after.present.includes(craft))
    assert.deepEqual(change.after.links,free.links)
  }
})

test('手工换口的飞船从实际停靠的实验舱撤离，不带动宿主',()=>{
  const free=detach(detach(preset('afterArrival'),'Tianzhou5/dock',frames),'Wentian/dock',frames)
  free.roots.Wentian={translation:[150,90,50],rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2]}
  const layout=connect(free,'Wentian/dock','Tianzhou5/dock',0)
  const {step,after}=planCraftChange(layout,'Tianzhou5',false,frames)
  assert(step)
  assert.equal(step.port,'Wentian/dock')
  const host=solve(layout,frames).get('Wentian')!
  const axis=new Vector3(0,0,1).transformDirection(host.clone().multiply(frames[step.port]))
  assert.equal(sampleStep(step,0,frames).ring.locked,1)
  const last=sampleStep(step,1,frames)
  const offset=point(last.poses.get(step.id)!).sub(point(step.start))
  assert(offset.dot(axis)>80 && offset.cross(axis).length()<1e-7)
  equal(solve(after,frames).get('Wentian')!,host)
})
