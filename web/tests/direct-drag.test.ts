import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Matrix4,OrthographicCamera,PerspectiveCamera,Vector2,Vector3} from 'three'
import {config,frames} from './support/simulation.ts'
import {catalog,modelIds} from '../src/catalog.ts'
import {Interference,obstacles} from '../src/clearance.ts'
import {alongRoute,planApproach,position,portsInSpace} from '../src/construction.ts'
import {dragPlan,stagePart} from '../src/construction/drag.ts'
import {magnetAt,projectPorts} from '../src/construction/magnets.ts'
import {attachmentOptions,planAttachment} from '../src/construction/attach.ts'
import {pose,preset} from '../src/layout.ts'
import {Simulation} from '../src/physics/engine.ts'
import {checkpoint,restore} from '../src/physics/records.ts'
import {assemblyStats} from '../src/physics/properties.ts'
import {
  addPart,checkClearance,emptyLayout,fromV1,instance,peer,portList,readSave,resolveLayout,
  v3File,verified,
} from '../src/workspace.ts'

const tee=()=>fromV1(preset('tee'))
const zero=new Vector3()
const group=(id:string)=>new Set([id])
const blank=()=>addPart(emptyLayout(),'Node',pose(new Matrix4()))

test('直接拖动按空闲口求解深度和朝向，不接受组合内部、已占用和多组目标',()=>{
  const base=tee()
  for(const model of modelIds)verified(stagePart(base,frames,model),frames)
  const free=stagePart(base,frames,'Tianzhou5')
  const original=structuredClone(free)
  const plan=dragPlan(free,frames,'Tianzhou-1',group('Tianzhou-1'))
  assert.deepEqual(plan.hosts.map(p=>p.key),['Tianhe/forward','Tianhe/aft','Tianhe/nadir'])
  for(const host of plan.hosts){
    // The unsnapped pointer is inside Tianhe and the port can face away.
    const hit=plan.place(position(plan.start).negate(),{host:host.key})
    assert.ifError(hit.error)
    assert.equal(peer(hit.layout,host.key),'Tianzhou-1/dock')
    assert.deepEqual(hit.layout.roots,base.roots)
  }
  assert.match(plan.place(zero,{host:'Tianhe/wentianSide'}).error!.message,/占用/)
  assert.match(plan.place(zero,{host:'Tianzhou-1/dock'}).error!.message,/同一组合/)
  assert.deepEqual(free,original)
  const assembled=dragPlan(base,frames,'Wentian',group('Wentian'))
  assert.equal(assembled.mobile.size,3)
  assert.equal(assembled.hosts.length,0)
  const two=stagePart(free,frames,'Node')
  const multi=dragPlan(two,frames,'Tianzhou-1',new Set(['Node-1','Tianzhou-1']))
  assert.equal(multi.hosts.length,0)
  const moved=multi.place(new Vector3(3,0,1))
  assert.ifError(moved.error)
  for(const key of multi.mobile)assert.equal(moved.layout.roots[key].translation[0],two.roots[key].translation[0]+3)
})

test('换口只改变飞船的连接，旧方案与占用保持不变，绕行每一段都有净空',()=>{
  const docked=planAttachment(tee(),frames,'Tianzhou5','Tianhe/aft','Tianzhou-1/dock').layout
  const original=structuredClone(docked)
  const plan=dragPlan(docked,frames,'Tianzhou-1',group('Tianzhou-1'))
  assert.equal(plan.mobile.size,1)
  assert.equal(plan.place(zero,{host:'Tianhe/aft'}).layout,docked)
  const offset=plan.place(new Vector3(0,-6,0))
  assert.ifError(offset.error)
  assert.equal(offset.layout.links.length,2)
  assert.equal(peer(offset.layout,'Tianhe/aft'),undefined)
  const next=plan.place(zero,{host:'Tianhe/forward'})
  assert.ifError(next.error)
  assert.equal(peer(next.layout,'Tianhe/aft'),undefined)
  assert.equal(peer(next.layout,'Tianhe/forward'),'Tianzhou-1/dock')
  assert.deepEqual(next.layout.roots,docked.roots)
  assert.deepEqual(docked,original)
  const {travel}=planApproach(plan.base,next.layout,frames,'Tianhe/forward','Tianzhou-1/dock')
  assert.ok(travel.waypoints.length>4)
  for(let i=0;i<=80;i++){
    const poses=new Map(travel.origin)
    for(const [id,m] of alongRoute(travel,i/80))poses.set(id,m)
    checkClearance(next.layout,poses)
  }
})

test('游离舱不能越过障碍，可分段绕开。库中拖入的舱在重叠时也不能提交',()=>{
  const saved=blank()
  const added=addPart(saved,'Node',pose(new Matrix4().makeTranslation(-12,0,0)))
  const plan=dragPlan(added,frames,'Node-2',group('Node-2'))
  const conflict=plan.place(new Vector3(24,0,0))
  assert.ok(conflict.error instanceof Interference)
  assert.ok(conflict.error.fraction!>0)
  for(const p of [[0,0,12],[24,0,12],[24,0,0]])assert.ifError(plan.place(new Vector3(...p)).error)
  const fromShelf=dragPlan(saved,frames,'Node-2',group('Node-2'),added)
  assert.ok(fromShelf.place(new Vector3(12,0,0)).error instanceof Interference)
  const snap=fromShelf.place(new Vector3(12,0,0),{host:'Node-1/end',guest:'Node-2/right'})
  assert.ifError(snap.error)
  assert.equal(peer(snap.layout,'Node-1/end'),'Node-2/right')
  assert.equal(saved.instances.length,1)
})

test('透视与正交视图的六向口不重叠，按屏幕距离吸附，可移出或切换目标',()=>{
  const source=stagePart(blank(),frames,'Shenzhou15')
  const {guests,hosts}=dragPlan(source,frames,'Shenzhou-1',group('Shenzhou-1'))
  for(const camera of [new PerspectiveCamera(42,1,.1,500),new OrthographicCamera(-30,30,30,-30,.1,500)]){
    camera.position.set(0,3,-90)
    camera.lookAt(0,3,0)
    camera.updateMatrixWorld()
    const screen={camera,width:340,height:340}
    for(const touch of [false,true]){
      const markers=projectPorts(hosts,screen,touch)
      assert.equal(markers.length,6)
      let previous
      for(const m of markers){
        for(const other of markers)if(m!==other)assert.ok(m.center.distanceTo(other.center)>=(touch?44:34))
        const selected=magnetAt(markers,m.center,guests,zero,screen,touch,previous)
        assert.equal(selected?.host,m.port.key)
        assert.equal(magnetAt(markers,new Vector2(0,0),guests,zero,screen,touch,selected),undefined)
        previous=selected
      }
      const remote=markers.find(m=>m.port.key==='Node-1/end')!
      const shift=remote.port.point.clone().sub(guests[0].point)
      const viaNose=magnetAt(markers,new Vector2(10,20),guests,shift,screen,touch)
      assert.equal(viaNose?.guest,guests[0].key)
      assert.equal(viaNose.host,remote.port.key)
    }
  }
})

test('节点舱六向接满后可保存、恢复和运行，只有相邻可通行的接口连通',()=>{
  let state=planAttachment(tee(),frames,'Node','Tianhe/forward','Node-1/dock').layout
  const node=instance(state,'Node-1')
  assert.equal(portList(node).filter(p=>p.walkable).length,6)
  const before=resolveLayout(state,frames)
  const stats=assemblyStats(state,before)
  assert.equal(stats.free,7)
  assert.equal(stats.mass-assemblyStats(tee(),resolveLayout(tee(),frames)).mass,catalog.Node.parameters.dryMass)
  assert.ok(obstacles(node,before.get(node.id)!).every(b=>!b.part.includes('太阳翼')))
  const ports=portsInSpace(state,frames,before)
  const center=position(ports.get('Node-1/dock')!).lerp(position(ports.get('Node-1/end')!),.5)
  for(const p of portList(node)){
    const axial=p.key.endsWith('/dock')||p.key.endsWith('/end')
    assert.ok(Math.abs(position(ports.get(p.key)!).distanceTo(center)-(axial?3:2.5))<1e-8)
    if(peer(state,p.key))continue
    const guest=attachmentOptions(state,'Shenzhou15',node.id).guests[0]
    state=planAttachment(state,frames,'Shenzhou15',p.key,guest.key).layout
  }
  assert.equal(state.instances.length,9)
  assert.equal(state.links.length,8)
  assert.equal(attachmentOptions(state,'Node',node.id).hosts.filter(p=>p.key.startsWith('Node-1/')).length,0)
  const file=v3File({version:2,name:'六向',layout:state,id:'v3',updatedAt:new Date().toISOString()})
  assert.deepEqual(readSave(file,frames).layout,{...state,equipment:{}})
  const run=new Simulation({...config(),layout:state},frames)
  run.command({type:'step'})
  assert.ok(run.s.doors.includes('Node-1/dock'))
  assert.ok(!run.s.doors.includes('Node-1/left'))
  assert.equal(run.s.stores[node.id].generation,0)
  assert.equal(run.s.stores[node.id].devices.tracker,undefined)
  assert.throws(()=>run.command({type:'wing',deployed:true,id:node.id}),/没有太阳翼/)
  const restored=restore(checkpoint(run.s,[],[],'六向节点舱'),frames)
  assert.deepEqual(restored.state.layout.links,state.links)
  new Simulation(restored.state.config,frames,restored.state).command({type:'step'})
})

test('天和前向节点的五个分支均可再接节点舱，侧向舱领避开两座实验舱',()=>{
  let layout=planAttachment(tee(),frames,'Node','Tianhe/forward','Node-1/dock').layout
  for(const [index,port] of ['right','left','top','bottom','end'].entries()){
    const host='Node-1/'+port,guest='Node-'+(index+2)+'/dock'
    layout=planAttachment(layout,frames,'Node',host,guest).layout
    assert.equal(peer(layout,host),guest)
  }
  assert.equal(assemblyStats(layout,resolveLayout(layout,frames)).free,27)
  const incoming=stagePart(layout,frames,'Shenzhou15')
  const plan=dragPlan(layout,frames,'Shenzhou-1',group('Shenzhou-1'),incoming)
  for(const [width,height] of [[320,239],[390,335],[342,217]]){
    const camera=new PerspectiveCamera(42,width/height,.1,500)
    camera.position.set(32,42,-84)
    camera.lookAt(0,14,0)
    camera.updateMatrixWorld()
    const screen={camera,width,height}
    const tools={left:width-209,right:width-10,top:10,bottom:52}
    const markers=projectPorts(plan.hosts,screen,true,[tools])
    assert.equal(markers.length,27)
    for(const marker of markers){
      const {x,y}=marker.center
      assert.ok(x<tools.left-15||y>tools.bottom+15)
      assert.equal(magnetAt(markers,marker.center,plan.guests,zero,screen,true)?.host,marker.port.key)
      for(const m of markers)if(m!==marker)assert.ok(m.center.distanceTo(marker.center)>30)
    }
  }
})
