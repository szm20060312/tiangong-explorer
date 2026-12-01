import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { anchorFrames, connect, detach, owner, preset, setCraftVisible, solve, type CraftId, type PresetId } from '../src/layout.ts'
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

// Read the shipped position stream including its stride, quantization and node
// transform. Matching two abstract port matrices alone misses shell penetration.
function shellVertices(file:string,nodeName:string):Vector3[] {
  const bytes=readFileSync(new URL(file,base))
  const length=bytes.readUInt32LE(12)
  const gltf=JSON.parse(bytes.toString('utf8',20,20+length))
  const node=gltf.nodes.find((n:{name:string})=>n.name===nodeName)
  const primitive=gltf.meshes[node.mesh].primitives[0]
  const a=gltf.accessors[primitive.attributes.POSITION],view=gltf.bufferViews[a.bufferView]
  assert.equal(a.type,'VEC3')
  assert.equal(a.componentType,5122)
  assert.equal(a.normalized,true)
  const transform=new Matrix4().compose(new Vector3().fromArray(node.translation),
    new Quaternion().fromArray(node.rotation??[0,0,0,1]),new Vector3().fromArray(node.scale))
  return Array.from({length:a.count},(_,i)=>{
    const offset=28+length+(view.byteOffset??0)+(a.byteOffset??0)+i*(view.byteStride??6)
    const xyz=[0,2,4].map(k=>Math.max(-1,bytes.readInt16LE(offset+k)/32767))
    return new Vector3().fromArray(xyz).applyMatrix4(transform)
  })
}
test('径向接口与神舟十四号真实网格端面同心相接，分离再接回也不穿模',()=>{
  const hub=shellVertices('tiangong-t.glb','Part_hub')
  const nose=shellVertices('visitors/tiangong-shenzhou-nadir.glb','shenzhou-nadir')
  const hostFace=Math.max(...hub.map(p=>p.z))
  function centre(points:Vector3[],face:number) {
    const rim=points.filter(p=>Math.abs(p.z-face)<.012)
    const x=rim.map(p=>p.x),y=rim.map(p=>p.y)
    return new Vector3((Math.min(...x)+Math.max(...x))/2,(Math.min(...y)+Math.max(...y))/2,0)
  }
  const loose=detach(preset('afterArrival'),'Shenzhou14/dock',frames)
  const redocked=connect(loose,'Tianhe/nadir','Shenzhou14/dock',0)
  for(const state of [preset('beforeArrival'),preset('afterArrival'),redocked]){
    const positions=solve(state,frames)
    const ship=nose.map(p=>p.clone().applyMatrix4(positions.get('Shenzhou14')!))
    const shipFace=Math.min(...ship.map(p=>p.z))
    assert(shipFace-hostFace>=-.001 && shipFace-hostFace<=.003,'mesh rims must meet')
    assert(centre(ship,shipFace).distanceTo(centre(hub,hostFace))<.004,'rim centres must align')
    assert(!collides(positions,new Set(['Shenzhou14'])))
    positions.set('Shenzhou14',new Matrix4().makeTranslation(0,14.4,1.66))
    assert(collides(positions,new Set(['Shenzhou14'])),'old penetrating pose must be rejected')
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
