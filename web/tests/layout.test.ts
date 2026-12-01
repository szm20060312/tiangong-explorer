import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Box3, Matrix4, Quaternion, Vector3 } from 'three'
import { forEachVertex, part, readAsset } from '../scripts/asset-geometry.ts'
import { anchorFrames, connect, detach, owner, preset, setCraftVisible, solve, type CraftId, type PresetId } from '../src/layout.ts'
import { collides } from '../src/collision.ts'

const base = new URL('../public/tiangong/', import.meta.url)
const model = await readAsset('tiangong-t.glb')
const recorded = JSON.parse(readFileSync(new URL('presets.json',base),'utf8'))
const core = part(model, 'Tianhe')
function anchor(name: string) {
  return core.matrixWorld.clone().invert().multiply(part(core, name).matrixWorld)
}
const frames = anchorFrames({
  Port_Forward:anchor('Port_Forward'), Port_WentianSide:anchor('Port_WentianSide'),
  Port_MengtianSide:anchor('Port_MengtianSide'),
  Port_Aft:anchor('Port_Aft'), Port_Nadir:anchor('Port_Nadir'),
})

test('任意飞船组合独立增减，保留其他物体的连接和姿态',()=>{
  const ships:CraftId[]=['Shenzhou14','Tianzhou5','Shenzhou15']
  const full=preset('afterArrival')
  const baseline=solve(full,frames)
  for(let mask=0;mask<8;mask++) {
    let layout=preset('tee')
    for(const [i,id] of ships.entries()) if(mask & (1<<i)) layout=setCraftVisible(layout,id,true,frames)
    for(const id of ships) {
      const removing=layout.present.includes(id)
      const next=setCraftVisible(layout,id,!removing,frames)
      const after=solve(next,frames)
      for(const body of [...layout.present,id]){
        if(body===id && removing){assert(!after.has(id));continue}
        assert.deepEqual(after.get(body)!.elements,baseline.get(body)!.elements)
      }
      assert.equal(next.links.length,layout.links.length+(removing?-1:1))
    }
  }
  const inline=preset('inline')
  assert.throws(()=>setCraftVisible(inline,'Shenzhou15',true,frames),/问天实验舱占用/)
  const detached=detach(full,'Shenzhou14/dock',frames)
  assert(!setCraftVisible(detached,'Shenzhou14',false,frames).roots.Shenzhou14)
})

// Check the actual annular meshes. Capture guides protrude beyond the mating
// plane and the two opposing shells can have different outer diameters.
test('五对真实对接环在对接面上同心相接，径向船分离再接回保持对准', async () => {
  const rimNames = {
    'Tianhe/forward':'Rim_Forward', 'Tianhe/wentianSide':'Rim_WentianSide',
    'Tianhe/mengtianSide':'Rim_MengtianSide', 'Tianhe/aft':'Rim_Aft', 'Tianhe/nadir':'Rim_Nadir',
    'Wentian/dock':'Rim_WentianDock', 'Mengtian/dock':'Rim_MengtianDock',
    'Shenzhou14/dock':'Rim_Dock', 'Shenzhou15/dock':'Rim_Dock', 'Tianzhou5/dock':'Rim_Dock',
  }
  const modules = {
    Tianhe:core, Wentian:part(model,'Wentian'), Mengtian:part(model,'Mengtian'),
    Shenzhou14:await readAsset('visitors/tiangong-shenzhou-nadir.glb'),
    Shenzhou15:await readAsset('visitors/tiangong-shenzhou-forward.glb'),
    Tianzhou5:await readAsset('visitors/tiangong-tianzhou.glb'),
  }
  const centres = new Map<keyof typeof rimNames,Vector3>()
  for (const port of Object.keys(rimNames) as Array<keyof typeof rimNames>) {
    const group = modules[owner(port)]
    const ring = part(group, rimNames[port])
    const local = frames[port].clone().invert().multiply(group.matrixWorld.clone().invert())
    const contact = new Box3()
    forEachVertex(ring, local, point => { if (Math.abs(point.z) <= .005) contact.expandByPoint(point) })
    assert(contact.min.x < -.4 && contact.min.y < -.4 && contact.max.x > .4 && contact.max.y > .4,
      port + ' ring must surround the opening at the mating plane')
    const centre = contact.getCenter(new Vector3())
    assert(centre.length() < .015, port + ' mesh contact centre must align with its anchor')
    centres.set(port, centre)
  }
  const full = preset('afterArrival')
  const redocked = connect(detach(full,'Shenzhou14/dock',frames),'Tianhe/nadir','Shenzhou14/dock',0)
  for (const state of [full, redocked]) {
    const positions = solve(state,frames)
    for (const {host,guest} of state.links) {
      const a = positions.get(owner(host))!.clone().multiply(frames[host])
      const b = positions.get(owner(guest))!.clone().multiply(frames[guest])
      assert(centres.get(host)!.clone().applyMatrix4(a).distanceTo(centres.get(guest)!.clone().applyMatrix4(b)) < .02)
      assert(!collides(positions,new Set([owner(guest)])), guest + ' collision volume must clear its host')
    }
    const inward = new Vector3(0,0,-1).transformDirection(frames['Tianhe/nadir']).multiplyScalar(2)
    positions.get('Shenzhou14')!.premultiply(new Matrix4().makeTranslation(inward))
    assert(collides(positions,new Set(['Shenzhou14'])), 'an overlapping hull must be rejected')
  }
})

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
  assert(collides(solve(joined,frames),new Set(['Wentian'])), 'the two deployed lab wings overlap at this roll')
  const clear = connect(free,'Tianhe/forward','Wentian/dock',0)
  assert(!collides(solve(clear,frames),new Set(['Wentian'])), 'rolling the lab must clear the other wing')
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
