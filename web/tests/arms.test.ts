import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4,Quaternion,Vector3} from 'three'
import {frames} from './support/simulation.ts'
import {missionLayout} from '../src/physics/tasks.ts'
import {resolveLayout,editPort} from '../src/workspace.ts'
import {pose} from '../src/layout.ts'
import {armCollision,forwardArm,faceFixture,homeAngles,planArm,inverseArm,chain,interpolated,type ArmState,type ArmKind} from '../src/arms/kinematics.ts'
import {anchors} from '../src/arms/hardware.ts'
import {obstacles} from '../src/clearance.ts'
import {position} from '../src/construction.ts'

function laboratory(kind:ArmKind){
  const layout=missionLayout(kind==='large'?7:0,frames),world=resolveLayout(layout,frames)
  const bases=anchors(layout,world)
  const base=bases.find(b=>b.key===(kind==='small'?'Wentian/arm0':kind==='pair'?'Tianhe/arm2':'Tianhe/arm0'))!
  const origin=kind==='small'?bases.find(b=>b.key==='Wentian/arm0')!:bases[0]
  const fixed=layout.instances.flatMap(i=>obstacles(i,world.get(i.id)!))
  const state:ArmState={kind,angles:homeAngles(kind),reverse:false,base:base.key,loads:{},stations:{}}
  const frame=(q:number[])=>forwardArm(kind,base.frame,q,state.reverse)
  const inspect=(q:number[])=>armCollision(kind,frame(q),fixed)
  const scale=kind==='small' ? .74:1
  const local=(x:number,y:number,z:number)=>origin.frame.clone().multiply(new Matrix4().makeTranslation(x*scale,y*scale,z))
  const cargo=kind==='pair'?world.get('Mengtian')!.clone().multiply(new Matrix4().makeRotationX(Math.PI).setPosition(10.6,0,-4.08)):
    kind==='large'?local(2.6,1.2,1.1):local(-2.85,-1.6,1.1)
  let samples=0
  function visit(goal:Matrix4){
    const limits=chain(kind)
    for(const next of planArm(state,base.frame,goal,inspect)){
      const span=Math.max(.02,...next.map((v,i)=>1.5*Math.abs(v-state.angles[i])/limits[i].speed))
      const steps=Math.ceil(span*60)
      for(let k=1;k<=steps;k++){
        const t=k/steps,q=interpolated(state.angles,next,t*t*(3-2*t))
        assert.equal(inspect(q),undefined)
        assert.ok(q.every((v,i)=>Math.abs(v)<=limits[i].limit+1e-8))
        samples++
      }
      state.angles=next
    }
    const result=frame(state.angles)
    assert.ok(position(result.tip).distanceTo(position(goal))<.001)
    const angle=new Quaternion().setFromRotationMatrix(result.tip).angleTo(new Quaternion().setFromRotationMatrix(goal))
    assert.ok(angle<.001)
  }
  return {visit,cargo,layout,base,state,bases,frame,inspect,local,samples:()=>samples}
}
for(const kind of ['large','small','pair'] as const)test('60 Hz 逐段检查 '+kind+' 的接近、抓接、移载与撤离',t=>{
  const rig=laboratory(kind),target=rig.local(3.6,-1.7,1.1)
  assert.equal(rig.inspect(rig.state.angles),undefined)
  for(const d of [.36,0,.52])rig.visit(faceFixture(rig.cargo,d))
  for(const d of [.55,0,.5])rig.visit(faceFixture(target,d))
  assert.equal(inverseArm(rig.state,rig.base.frame,new Matrix4().makeTranslation(100,100,100)),undefined)
  t.diagnostic('运动样本 '+rig.samples())
})
test('当前与记忆关节角都须符合本关节限位，级联后半段也要校验',()=>{
  for(const kind of ['large','small','pair'] as const){
    const {layout,state}=laboratory(kind)
    const valid={...layout,arm:state}
    assert.doesNotThrow(()=>resolveLayout(valid,frames))
    for(const [i,part] of chain(kind).entries()){
      const q=state.angles.slice()
      q[i]=part.limit
      assert.doesNotThrow(()=>resolveLayout({...layout,arm:{...state,saved:q}},frames))
      q[i]+=Math.PI/180
      assert.throws(()=>resolveLayout({...layout,arm:{...state,saved:q}},frames),/机械臂存档/)
      q[i]*=-1
      assert.throws(()=>resolveLayout({...layout,arm:{...state,angles:q}},frames),/机械臂存档/)
    }
  }
})
test('大臂反向运动学在基座交接前后保持关节世界位置',()=>{
  const r=laboratory('large'),destination=r.bases[1].frame
  r.visit(faceFixture(destination,.4));r.visit(faceFixture(destination))
  const initial=r.frame(r.state.angles),after=forwardArm('large',destination,r.state.angles,true)
  initial.starts.forEach((pos,i)=>assert.ok(pos.distanceTo(after.starts[i])<.012))
  assert.ok(position(after.tip).distanceTo(position(r.base.frame))<.012)
})
test('舱外自定义接口体积能挡住机械臂，不可穿过基座上的结构',()=>{
  const r=laboratory('large')
  const transform=new Matrix4().makeRotationX(Math.PI).setPosition(0,3,-2.9)
  const l=editPort(r.layout,'Tianhe','addon',{id:'addon',kind:'added',local:pose(transform),name:'试验座'},frames)
  const boxes=obstacles(l.instances[0],new Matrix4())
  assert.ok(boxes.some(b=>b.port))
  assert.match(armCollision('large',r.frame(r.state.angles),boxes)??'',/试验座/)
  assert.ok(new Vector3(0,0,-1).dot(new Vector3(0,0,1).transformDirection(transform))>.99)
})
