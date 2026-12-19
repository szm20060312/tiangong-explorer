import assert from 'node:assert/strict'
import test from 'node:test'
import {Matrix4,Quaternion,Vector3} from 'three'
import {frames} from './support/simulation.ts'
import {extraCamera,hasWings,modelIds,isExtra,extraIds,catalog} from '../src/catalog.ts'
import {addPart,join,split,portList,emptyLayout,resolveLayout,editPort,fromV1,verified} from '../src/workspace.ts'
import {pose,preset} from '../src/layout.ts'
import {portsInSpace,position,forward,candidates,nearestSnap,selectedGroup,moved,safeMove} from '../src/construction.ts'
import {Interference,obstacles} from '../src/clearance.ts'
import {readAsset,part} from '../scripts/asset-geometry.ts'
import {extensionDetail,prepareExtensionParts,surfaces} from '../src/quality.ts'
import {assemblyStats} from '../src/physics/properties.ts'
import {wingMatrix,wingName} from '../src/physics/wings.ts'

const at=(x=0,y=0,z=0)=>pose(new Matrix4().makeTranslation(x,y,z))
test('新增型号 2736 个有向对接姿态，逐个检查配准、反向和分离连续性',()=>{
  let tried=0,blocked=0
  const ok=new Set<string>()
  for(const a of modelIds)for(const b of modelIds){
    if(!isExtra(a)&&!isExtra(b))continue
    const scene=addPart(addPart(emptyLayout(),a,at()),b,at(100))
    const [left,right]=scene.instances
    for(const h of portList(left))for(const g of portList(right))for(const angle of [0,90,180,-90]){
      tried++
      try{
        const next=join(scene,h.key,g.key,angle,frames)
        const ports=portsInSpace(next,frames),host=ports.get(h.key)!,guest=ports.get(g.key)!
        assert.ok(position(host).distanceTo(position(guest))<1e-8)
        assert.ok(forward(host).dot(forward(guest))<-.99999999)
        const transform=resolveLayout(next,frames).get(right.id)!
        const released=split(next,g.key,frames)
        assert.ok(resolveLayout(released,frames).get(right.id)!.elements.every((n,i)=>Math.abs(n-transform.elements[i])<1e-8))
        ok.add(h.source);ok.add(g.source)
      }catch(e){
        if(!(e instanceof Interference))throw e
        assert.equal(e.regions.length,2)
        assert.ok(e.regions[0].box.intersectsOBB(e.regions[1].box,1e-9))
        blocked++
      }
    }
  }
  assert.equal(tried,2736);assert.equal(blocked,172)
  for(const id of extraIds)for(const p of catalog[id].ports)assert.ok(ok.has(id+'/'+p.id))
})
test('扩展舱串接、同型号双船与供能补给独立实例均可计算尺寸',()=>{
  let state=fromV1(preset('tee'))
  function put(model:'Expansion'|'PowerLab'|'Logistics'|'Mengzhou',host:string,twist=0){
    const proposed=addPart(state,model,at(100))
    state=join(proposed,host,proposed.instances.at(-1)!.id+'/dock',twist,frames)
  }
  put('Expansion','Tianhe/forward');put('Expansion','Expansion-1/end')
  assert.throws(()=>put('PowerLab','Expansion-2/end'),/太阳翼/)
  put('PowerLab','Expansion-2/end',90);put('Logistics','Tianhe/aft')
  const profiles=[0,90,180,-90]
  for(const key of ['Expansion-2/top','Expansion-2/bottom']){
    const old=state
    for(const roll of profiles){
      try{put('Mengzhou',key,roll);break}catch(e){if(!(e instanceof Interference))throw e;state=old}
    }
    assert.equal(state.instances.length,old.instances.length+1)
  }
  const stats=assemblyStats(state,resolveLayout(state,frames))
  assert.ok(stats.dimensions.length()>60&&stats.mass>100000&&stats.free>0)
  assert.equal(selectedGroup(state,['Tianhe']).size,9)
})
test('拖动检测越过途中障碍，2 米和方向边界内才产生吸附',()=>{
  const input=addPart(addPart(emptyLayout(),'Tianhe',at()),'Logistics',at(80))
  const docked=join(input,'Tianhe-1/forward','Logistics-1/dock',0,frames)
  const free=split(docked,'Tianhe-1/forward',frames),id='Logistics-1',group=new Set([id])
  const offset=forward(portsInSpace(free,frames).get('Tianhe-1/forward')!)
  const start=resolveLayout(free,frames).get(id)!
  function shift(d:number,deg=0){
    const m=start.clone().multiply(new Matrix4().makeRotationX(deg*Math.PI/180))
    m.setPosition(position(start).addScaledVector(offset,d))
    return moved(free,frames,group,id,m)
  }
  assert.equal(nearestSnap(shift(1.99),frames,group)?.pair.host,'Tianhe-1/forward')
  assert.equal(candidates(shift(2.01),frames,group).length,0)
  assert.equal(candidates(shift(1.99,31),frames,group).length,0)
  const start1=shift(10),end=verified(shift(-60),frames)
  assert.throws(()=>safeMove(start1,end,frames,group,id),/移动路径/)
  const core=addPart(emptyLayout(),'Tianhe',at())
  const wing=obstacles(core.instances[0],new Matrix4()).find(v=>v.part==='太阳翼 A')!
  assert.throws(()=>editPort(core,'Tianhe-1','manual',{id:'manual',kind:'added',name:'自定义',
    local:{translation:wing.box.center.toArray(),rotation:new Quaternion().toArray()}},frames),/太阳翼/)
})
test('新型号两档外观与内景可读取，有翼型号可跟踪，节点舱没有虚构的太阳翼',async()=>{
  for(const id of extraIds){
    for(const suffix of ['','-lite']){
      const asset=await readAsset('extensions/'+id+suffix+'.glb')
      if(!hasWings(id)){
        assert.equal(id,'Node')
        assert.ok(part(asset,'Hull').children.length)
        assert.equal(asset.getObjectByName(wingName(id)),undefined)
        const volumes=obstacles({id,model:id,name:id,ports:[]},new Matrix4())
        assert.equal(extraCamera[id].body.boxes.length,volumes.length)
        assert.equal(extraCamera[id].wing.boxes.length,0)
        asset.updateMatrixWorld(true)
        const point=new Vector3()
        for(const mesh of surfaces(asset)){
          const vertices=mesh.geometry.attributes.position
          for(let i=0;i<vertices.count;i++){
            point.fromBufferAttribute(vertices,i).applyMatrix4(mesh.matrixWorld)
            assert.ok(volumes.some(v=>v.box.containsPoint(point)),mesh.name)
          }
        }
        continue
      }
      const wing=part(asset,wingName(id))
      assert.ok(wing.children.length>0)
    }
    const m=wingMatrix({id,name:id,model:id,ports:[]},Math.PI/2)
    if(!hasWings(id))assert.deepEqual(m,new Matrix4())
    const hinge=new Vector3(0,catalog[id].hinge,0)
    assert.ok(hinge.clone().applyMatrix4(m).distanceTo(hinge)<1e-6)
    if(catalog[id].roomLength)assert.ok((await readAsset('interior/'+id+'.glb')).children.length)
  }
})

test('扩展型号切到高清时保留独有的翼片细线、覆层及其原始材质',async()=>{
  for(const id of extraIds){
    const template=await readAsset('extensions/'+id+'-lite.glb')
    const high=await readAsset('extensions/'+id+'.glb')
    prepareExtensionParts(template)
    const meshes=surfaces(template)
    const clone=surfaces(template.clone())
    const detail=extensionDetail(meshes,high)
    assert.equal(detail.length,surfaces(high).length,id)
    for(const [i,mesh] of clone.entries()){
      const original=surfaces(high).find(m=>m.name===mesh.name)!
      assert.equal(mesh.parent!.name,original.parent!.name)
      assert.equal(detail[i],original.geometry)
      assert.equal(mesh.material.name,original.material.name)
      assert.ok(mesh.material.color.equals(original.material.color))
    }
  }
})
