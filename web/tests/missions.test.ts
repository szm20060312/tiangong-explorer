import {test} from 'node:test'
import assert from 'node:assert/strict'
import {anchorFrames} from '../src/layout.ts'
import {readAsset,part} from '../scripts/asset-geometry.ts'
import {applyEvent,eventSteps,events,timeline} from '../src/missions.ts'
import {emptyLayout,resolveLayout,verified} from '../src/workspace.ts'
import {sampleStep} from '../src/transition.ts'
const station=await readAsset('lite/tiangong-t.glb')
const anchor=(key:string)=>part(station,'Port_'+key).matrix.clone()
const frames=anchorFrames({Port_Forward:anchor('Forward'),Port_Aft:anchor('Aft'),Port_Nadir:anchor('Nadir'),
  Port_WentianSide:anchor('WentianSide'),Port_MengtianSide:anchor('MengtianSide')})
const chapters=timeline()
test('从天和发射起按时间顺序逐站核对整站、来源、连接、净空与末帧',()=>{
  let previous=emptyLayout(),time=0
  for(const [i,{event,layout}] of chapters.entries()){
    assert.ok(Date.parse(event.time)>time)
    time=Date.parse(event.time)
    assert.ok(new URL(event.src).protocol==='https:')
    const applied=applyEvent(previous,event)
    assert.deepEqual(applied,layout)
    assert.equal(layout.links.length,layout.instances.length-1)
    try{verified(layout,frames)}catch(e){throw Error(event.time+String(e))}
    if(i){
      const steps=eventSteps(previous,layout,event,frames)
      for(const step of steps){
        const sample=sampleStep(step,1,frames)
        if(step.kind==='depart')continue
        const target=resolveLayout(layout,frames).get(event.id)!
        assert.ok(target.elements.every((v,k)=>Math.abs(v-sample.poses.get(step.id)!.elements[k])<1e-6))
      }
    }
    previous=applied
  }
  assert.equal(events.at(-1)!.time,'2026-11-25T11:56:00+08:00')
  assert.deepEqual(Object.fromEntries(previous.links.map(l=>[l.host,l.guest])),{
    'Tianhe/forward':'SZ24/dock','Tianhe/nadir':'SZ23/dock','Tianhe/aft':'TZ10/dock',
    'Tianhe/wentianSide':'Wentian/dock','Tianhe/mengtianSide':'Mengtian/dock'})
})
test('建设节点包含在站飞船，特殊任务保留实际飞船身份',()=>{
  const at=(day:string)=>chapters.find(c=>c.event.time.startsWith(day))!.layout.instances.map(i=>i.id).sort()
  assert.deepEqual(at('2021-10-16'),['SZ13','TZ2','TZ3','Tianhe'])
  assert.deepEqual(at('2022-07-25'),['SZ14','TZ4','Tianhe','Wentian'])
  assert.deepEqual(at('2022-11-03'),['Mengtian','SZ14','TZ4','Tianhe','Wentian'])
  assert.deepEqual(at('2023-06-06'),['Mengtian','SZ16','TZ5','TZ6','Tianhe','Wentian'])
  assert.deepEqual(at('2025-11-14'),['Mengtian','SZ20','TZ9','Tianhe','Wentian'])
})
