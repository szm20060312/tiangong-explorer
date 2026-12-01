import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { anchorFrames, connect, detach, owner, preset, solve, type PresetId } from '../src/layout.ts'
import { collides } from '../src/collision.ts'

const base = new URL('../public/tiangong/', import.meta.url)
const binary = readFileSync(new URL('tiangong-t.glb', base))
const model = JSON.parse(binary.toString('utf8',20,20+binary.readUInt32LE(12)))
const recorded = JSON.parse(readFileSync(new URL('presets.json',base),'utf8'))
function anchor(name:string) {
  const node=model.nodes.find((n:{name:string})=>n.name===name)
  return new Matrix4().compose(new Vector3().fromArray(node.translation),
    new Quaternion().fromArray(node.rotation),new Vector3(1,1,1))
}
const frames=anchorFrames({Port_Forward:anchor('Port_Forward'),Port_WentianSide:anchor('Port_WentianSide'),
  Port_MengtianSide:anchor('Port_MengtianSide')})

test('reject incompatible snapshot roots, repeated edges and invalid rotations',()=>{
  const state=preset('tee')
  assert.throws(()=>solve({...state,roots:{...state.roots,Wentian:state.roots.Tianhe}},frames))
  assert.throws(()=>solve({...state,links:[...state.links,state.links[0]]},frames))
  assert.throws(()=>solve({...state,roots:{Tianhe:{translation:[0,0,0],rotation:[0,0,0,0]}}},frames))
})

test('2022-11-29 to 11-30 adds the forward ship at the same station pose',()=>{
  const before=preset('beforeArrival'),after=preset('afterArrival')
  assert.equal(before.present.length,5)
  assert.equal(after.present.length,6)
  const previous=solve(before,frames), current=solve(after,frames)
  for(const [id,m] of previous) assert.deepEqual(m.elements,current.get(id)!.elements)
  assert.deepEqual(after.links.slice(2).map(l=>[l.host,l.guest]),[
    ['Tianhe/nadir','Shenzhou14/dock'],['Tianhe/aft','Tianzhou5/dock'],['Tianhe/forward','Shenzhou15/dock']])
  for(const l of after.links){
    const a=current.get(owner(l.host))!.clone().multiply(frames[l.host])
    const b=current.get(owner(l.guest))!.clone().multiply(frames[l.guest])
    assert(new Vector3().setFromMatrixPosition(a).distanceTo(new Vector3().setFromMatrixPosition(b))<1e-4)
    assert(new Vector3(0,0,1).transformDirection(a).dot(new Vector3(0,0,1).transformDirection(b))<-.9999)
  }
})
for(const id of Object.keys(recorded) as PresetId[]) test(id+' matches original model poses and mating normals',()=>{
  const layout=preset(id), transforms=solve(layout,frames)
  for(const name of ['Wentian','Mengtian'] as const) {
    const expected=recorded[id][name], transform=transforms.get(name)
    assert.equal(Boolean(transform),expected.visible)
    if(!transform) continue
    const p=new Vector3(),q=new Quaternion()
    transform.decompose(p,q,new Vector3())
    assert(p.distanceTo(new Vector3().fromArray(expected.translation))<.0001)
    assert(1-Math.abs(q.dot(new Quaternion().fromArray(expected.rotation)))<1e-6)
    assert.equal(collides(transforms,new Set([name])),false)
  }
  for(const l of layout.links) {
    const axis=(p:typeof l.host)=>new Vector3(0,0,1).transformDirection(transforms.get(owner(p))!.clone().multiply(frames[p]))
    assert(axis(l.host).dot(axis(l.guest))<-.9999)
  }
})
test('detach preserves pose, releases interface, and refuses double booking',()=>{
  const t=preset('tee')
  const free=detach(t,'Wentian/dock',frames)
  const before=solve(t,frames).get('Wentian')!.elements
  assert(solve(free,frames).get('Wentian')!.elements.every((v,i)=>Math.abs(v-before[i])<1e-8))
  assert.throws(()=>connect(free,'Tianhe/mengtianSide','Wentian/dock',0),/占用/)
  const joined=connect(free,'Tianhe/forward','Wentian/dock',-90)
  assert.equal(joined.presetId,null)
  assert.throws(()=>connect(joined,'Tianhe/forward','Wentian/dock',-90))
  assert.throws(()=>connect(free,'Wentian/dock','Wentian/dock',0))
  const overlap=solve(free,frames)
  overlap.set('Wentian',new Matrix4().makeTranslation(6,6,0))
  assert(collides(overlap,new Set(['Wentian'])))
})

test('two free laboratories form one movable component and can split at either end',()=>{
  const noWentian=detach(preset('tee'),'Tianhe/wentianSide',frames)
  const loose=detach(noWentian,'Tianhe/mengtianSide',frames)
  const paired=connect(loose,'Wentian/dock','Mengtian/dock',0)
  assert.deepEqual(Object.keys(paired.roots).sort(),['Tianhe','Wentian'])
  const before=solve(paired,frames)
  const root=paired.roots.Wentian!
  const moved=solve({...paired,roots:{...paired.roots,Wentian:{
    ...root,translation:[root.translation[0]+4,root.translation[1],root.translation[2]],
  }}},frames)
  for(const id of ['Wentian','Mengtian'] as const)
    assert(Math.abs(moved.get(id)!.elements[12]-before.get(id)!.elements[12]-4)<1e-7)
  assert.equal(moved.get('Tianhe')!.elements[12],0)
  assert.equal(Object.keys(detach(paired,'Mengtian/dock',frames).roots).length,3)
})
