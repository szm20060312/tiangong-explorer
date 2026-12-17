import {test} from 'node:test'
import assert from 'node:assert/strict'
import {frames} from './support/simulation.ts'
import {detach, preset, type PresetId} from '../src/layout.ts'
import {modelProfile, targetScale} from '../src/observation/metrics.ts'
import {initialChoices, planOrigin, previewOrigin} from '../src/simulation/origin.ts'
import {navigationRequests} from '../src/shell/modes.ts'
import {attachmentOptions, planAttachment} from '../src/construction/attach.ts'
import {fromV1, verified, peer} from '../src/workspace.ts'
import {alongRoute} from '../src/construction.ts'
import {checkClearance} from '../src/clearance.ts'
import {findEvents} from '../src/history-search.ts'
import {initialReadings, startEpoch} from '../src/simulation/initial.ts'
import {sampleOrbit, readGP, type InitialOrbit} from '../src/physics/trajectory.ts'
import {visitorState} from '../src/observation/visitors.ts'

test('全景自由运行保留当前构型，编辑模拟初值不会改写源数据', () => {
  for (const id of ['inline','elbow','tee','beforeArrival','afterArrival'] as PresetId[]) {
    const layout = preset(id)
    const origin = previewOrigin(layout)
    assert.equal(origin.kind,'preview')
    assert.deepEqual(origin.layout, fromV1(layout))
    origin.layout.links.length = 0
    assert.ok(layout.links.length > 0)
    assert.equal(initialChoices(origin,[]).selected,'preview')
  }
  const file = {version:2 as const,id:'test',name:'在建',layout:fromV1(preset('tee')),updatedAt:''}
  const current = planOrigin(file)
  assert.equal(current.kind,'direct')
  current.layout.instances[0].name = '副本'
  assert.equal(file.layout.instances[0].name,'天和核心舱')
  assert.equal(initialChoices({kind:'history',index:0},[file]).selected,'history')
  assert.equal(initialChoices(undefined,[]).selected,'standard')
})

test('只有最后一次切换可以接管工作区，取消后旧请求保持失效', () => {
  const navigation = navigationRequests()
  const first = navigation.begin(), second = navigation.begin()
  assert.equal(first(),false)
  assert.equal(second(),true)
  navigation.cancel()
  assert.equal(second(),false)
  assert.equal(first(),false)
})

test('时间线检索识别年月日、编号与多条件，3 日不会错配 30 日', () => {
  for (const term of ['梦天 转位','2022-11-03','2022年11月3日','2022 年 11 月 3 日','2022/11/3']) assert.deepEqual(findEvents(term),[18])
  assert.deepEqual(findEvents('神舟 15'),findEvents('SZ15'))
  assert.deepEqual(findEvents('ＳＺ１５'),findEvents('神舟十五号'))
  assert.deepEqual(findEvents('没有这样的事件'),[])
})

test('飞船按钮显示可接入的端口、载入、已接合与游离状态', () => {
  const empty = preset('tee'), full = preset('afterArrival')
  assert.equal(visitorState(empty,'Tianzhou5',false).label,'后向端口')
  assert.equal(visitorState(empty,'Tianzhou5',true).label,'取消载入')
  assert.match(visitorState(full,'Tianzhou5',false).title,/已连接天和核心舱的后向端口/)
  const loose=detach(full,'Tianzhou5/dock',frames)
  assert.equal(visitorState(loose,'Tianzhou5',false).label,'游离中')
})

test('设置页和启动采用相同的 GP 历元，过远外推和不成立的轨道均给出提示', () => {
  const data:InitialOrbit={kind:'gp',data:JSON.stringify(sampleOrbit.omm)}
  const epoch=readGP(data.data).utc
  const displayed=Math.trunc(epoch*1000)/1000
  assert.equal(startEpoch(data,displayed),epoch)
  assert.equal(startEpoch(data,displayed+1),displayed+1)
  const result=initialReadings(data,displayed)
  assert.ok(result.period>5400&&result.period<5600)
  assert.ok(result.height>380000&&result.height<400000)
  assert.match(initialReadings(data,epoch+8*86400).warning,/7 天/)
  assert.throws(()=>initialReadings({kind:'elements',values:[6768137,.9,41.5,37,0,0]},epoch),/椭圆轨道/)
})

test('目标面比例尺符合透视投影，选舱和全景统计使用相同接口与质量表', () => {
  for (const z of [.18, 1, 45, 90, 450]) {
    const scale = targetScale(z,42,630)!
    assert.ok(scale.pixels <= 106 && scale.pixels > 41)
    assert.ok(Math.abs(scale.metres / scale.pixels - z * 2 * Math.tan(21*Math.PI/180)/630) < 1e-12)
  }
  assert.equal(targetScale(1,180,0), undefined)
  const tee = preset('tee'), all = modelProfile(tee,frames,null)
  assert.equal(all.kg,66390)
  assert.equal(all.area,686)
  assert.equal(all.free,3)
  assert.equal(all.groups,1)
  assert.equal(all.ports.length,7)
  const wt = modelProfile(tee,frames,'Wentian')
  assert.equal(wt.length?.grade,'A')
  assert.equal(wt.ports[0].connected,'天和核心舱')
  assert.equal(wt.free,0)
  const full = modelProfile(preset('afterArrival'),frames,null)
  assert.equal(full.free,0)
  assert.equal(full.ports.length,10)
})

test('按接口接入仅提供空口，新舱先沿轴线接近，整个过程不改原方案', () => {
  const source = fromV1(preset('tee')), baseline = structuredClone(source)
  const {hosts,guests} = attachmentOptions(source,'Tianzhou5','Wentian')
  assert.equal(hosts.length,3)
  assert.equal(hosts[0].key,'Tianhe/aft')
  const {layout,route,part} = planAttachment(source,frames,'Tianzhou5',hosts[0].key,guests[0].key)
  assert.deepEqual(source,baseline)
  assert.equal(peer(layout,'Tianhe/aft'),part.id+'/dock')
  assert.equal(Object.keys(layout.roots).length,1)
  verified(layout,frames)
  for (let i=0;i<=20;i++) {
    const poses=new Map(route.travel.origin)
    for(const [id,pose] of alongRoute(route.travel,i/20)) poses.set(id,pose)
    checkClearance(layout,poses)
  }
  assert.throws(()=>planAttachment(layout,frames,'Tianzhou5',hosts[0].key,guests[0].key),/新舱/)
  const more = attachmentOptions(layout,'Shenzhou15','Tianhe')
  assert.throws(()=>planAttachment(layout,frames,'Shenzhou15','Tianhe/aft',more.guests[0].key),/占用/)
  assert.equal(attachmentOptions(fromV1(preset('afterArrival')),'Expansion','Tianhe').hosts.length,0)
  assert.equal(attachmentOptions(source,'Expansion','Tianhe').guests.length,6)
})
