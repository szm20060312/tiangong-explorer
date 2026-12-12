import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4} from 'three'
import {readAsset,part} from '../scripts/asset-geometry.ts'
import {anchorFrames,pose,preset,snapshots,solve,type PresetId} from '../src/layout.ts'
import {addPart,editPort,emptyLayout,fromV1,join,movePart,readSave,removePart,resolveLayout,split,verified} from '../src/workspace.ts'
const station=await readAsset('lite/tiangong-t.glb')
const anchor=(key:string)=>part(station,'Port_'+key).matrix.clone()
const frames=anchorFrames({Port_Forward:anchor('Forward'),Port_Aft:anchor('Aft'),Port_Nadir:anchor('Nadir'),
  Port_WentianSide:anchor('WentianSide'),Port_MengtianSide:anchor('MengtianSide')})
const at=(x=0,y=0,z=0)=>pose(new Matrix4().makeTranslation(x,y,z))

test('五个旧预设迁移到多实例布局，姿态和占口保持一致',()=>{
  for(const id of Object.keys(snapshots) as PresetId[]){
    const input=preset(id),next=verified(fromV1(input),frames)
    const poses=resolveLayout(next,frames)
    for(const [key,matrix] of solve(input,frames))assert.deepEqual(poses.get(key),matrix)
    assert.deepEqual(next.links,input.links)
    next.links.splice(0)
    assert.ok(input.links.length)
  }
})
test('无天和场景中两个问天独立增改接口、接合、整体移动和分离',()=>{
  let state=addPart(addPart(emptyLayout(),'Wentian',at(24)),'Wentian',at())
  const custom={id:'side',name:'侧口',kind:'added' as const,local:at(-6,0,2.65)}
  assert.throws(()=>editPort(state,'Wentian-2','side',{...custom,local:at(-60,0,0)},frames),/贴合/)
  assert.throws(()=>editPort(state,'Wentian-2','side',{...custom,local:at(-16,15,.55)},frames),/太阳翼/)
  state=editPort(state,'Wentian-2','side',custom,frames)
  assert.throws(()=>join(state,'Wentian-2/side','Wentian-1/dock',0,frames),/相交/)
  state=editPort(state,'Wentian-2','side',{...custom,local:at(-3.5,0,2.65)},frames)
  assert.equal(state.instances[0].ports.length,0)
  const a='Wentian-2/side',b='Wentian-1/dock'
  state=join(state,a,b,0,frames)
  assert.deepEqual(Object.keys(state.roots),['Wentian-2'])
  assert.throws(()=>join(state,a,b,0,frames),/占用/)
  assert.throws(()=>editPort(state,'Wentian-2','side',null,frames),/先分离/)
  const before=resolveLayout(state,frames)
  const moved=movePart(state,'Wentian-1',new Matrix4().makeTranslation(0,8,0).multiply(before.get('Wentian-1')!),frames)
  assert.equal(resolveLayout(moved,frames).get('Wentian-2')!.elements[13],8)
  const detached=split(moved,b,frames)
  assert.equal(Object.keys(detached.roots).length,2)
  assert.equal(verified(detached,frames).links.length,0)
  const one=removePart(moved,'Wentian-2',frames)
  assert.equal(one.links.length,0)
  assert.equal(resolveLayout(one,frames).size,1)
})
test('方案反序列化拒绝坏版本、非法姿态、占口、闭环、缺根、未知型号及穿模',()=>{
  const valid={version:2,id:'id',name:'方案',updatedAt:new Date().toISOString(),layout:fromV1(preset('tee'))}
  const check=(patch:object)=>readSave({...valid,layout:{...valid.layout,...patch}},frames)
  assert.deepEqual(check({}).layout,valid.layout)
  assert.throws(()=>check({schemaVersion:3}))
  assert.throws(()=>check({roots:{}}))
  assert.throws(()=>check({roots:{Tianhe:at(Infinity)}}))
  assert.throws(()=>check({roots:{Tianhe:{translation:[0,0,0],rotation:[0,0,0,0]}}}))
  assert.throws(()=>check({links:[...valid.layout.links,valid.layout.links[0]]}),/重复占用/)
  assert.throws(()=>check({links:[...valid.layout.links,{host:'Tianhe/nadir',guest:'Tianhe/forward',twistDeg:0}]}))
  assert.throws(()=>check({instances:valid.layout.instances.map(i=>({...i,model:'Unknown'}))}))
  assert.throws(()=>check({roots:{Tianhe:at(),Wentian:at(),Mengtian:at()},links:[]}),/相交/)
})
