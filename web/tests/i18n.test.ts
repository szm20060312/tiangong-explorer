import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync, readdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {parseSync} from 'vite'
import {translate, messages} from '../src/i18n/english.ts'
import {preferredLanguage, defaultDesignName} from '../src/i18n/ui.ts'
import {events,describe,shipName} from '../src/missions.ts'
import {observations} from '../src/observations.ts'
import {missions} from '../src/physics/tasks.ts'
import {config,frames} from './support/simulation.ts'
import {Simulation} from '../src/physics/engine.ts'
import {peer} from '../src/workspace.ts'

const han=/[\u3400-\u9fff]/
const english=(value:string)=>{
  const result=translate(value)
  assert.ok(result.trim()&&!han.test(result),value+' → '+result)
  return result
}

test('URL language takes precedence over a saved choice, then falls back to Chinese',()=>{
  assert.equal(preferredLanguage('?lang=en&quality=lite','zh'),'en')
  assert.equal(preferredLanguage('?event=18&lang=zh-CN','en'),'zh')
  assert.equal(preferredLanguage('?lang=EN-us',null),'en')
  assert.equal(preferredLanguage('?lang=unknown','en'),'en')
  assert.equal(preferredLanguage('',null),'zh')
  assert.equal(defaultDesignName('空间站方案 3'),true)
  assert.equal(defaultDesignName('我的天宫方案'),false)
  assert.equal(translate('2026-12-12 09:50:17 UTC · 383.85 km'),'2026-12-12 09:50:17 UTC · 383.85 km')
})

test('English catalog has distinct keys and covers UI templates, labels and program messages',()=>{
  const base=new URL('../src/',import.meta.url)
  const path=new URL('i18n/en/',base),seen=new Set<string>()
  for(const file of readdirSync(path).filter(f=>f.endsWith('.json'))){
    const dict=JSON.parse(readFileSync(new URL(file,path),'utf8'))
    for(const [key,value] of Object.entries(dict)){
      assert.ok(!seen.has(key),'Duplicate message '+key)
      seen.add(key)
      assert.equal(typeof value,'string')
      assert.equal(english(key),value)
    }
  }
  const missing=new Set<string>()
  function check(value:unknown,file:string) {
    if(typeof value!=='string'||!han.test(value))return
    const key=value.trim()
    if(!Object.hasOwn(messages,key)&&key!=='$1日')missing.add(file+' · '+key)
  }
  const files=['../index.html',...readdirSync(base,{recursive:true}).map(f=>String(f).replaceAll('\\','/'))]
  for(const file of files){
    if(file.startsWith('i18n/')||!(/\.(ts|html)$/.test(file)))continue
    const source=readFileSync(new URL(file,base),'utf8')
    if(file.endsWith('.html')){
      for(const match of source.matchAll(/>([^<>]+)<|\b(?:title|aria-(?:label|description)|placeholder|content|label|value)="([^"]+)"/g))
        check(match[1]??match[2],file)
      continue
    }
    const {program,errors}=parseSync(file,source,{lang:'ts'})
    assert.deepEqual(errors,[])
    function walk(node:unknown) {
      if(!node||typeof node!=='object')return
      const record=node as {type?:string;value?:unknown}
      if(record.type==='Literal')check(record.value,file)
      for(const child of Object.values(node))walk(child)
    }
    walk(program)
  }
  assert.deepEqual([...missing],[])
})

test('All historical event names, cabin stops, vehicle numbers and mission instructions are available in English',()=>{
  for(const event of events){
    english(shipName(event.id))
    english(describe(event))
    english(event.time.slice(0,10)+' '+describe(event))
    if(event.note)english(event.note)
  }
  for(const stop of Object.values(observations).flat()){
    english(stop.name)
    english(stop.evidence+' · '+stop.note)
  }
  for (const task of missions) {
    english(task.name)
    english(task.intro+' 时限 01:00:00。')
    english(task.hint)
    task.required.forEach(english)
  }
  assert.equal(english('梦天实验舱转至梦天侧停泊口'),'Mengtian lab moved to the Mengtian side port')
  assert.equal(english('神舟二十四号'),'Shenzhou 24')
  assert.equal(english('第 2 步，共 5 步。添加舱段'),'Step 2 of 5 · Add a module')
  assert.equal(english('已启用 1 项摄动 · 121 个采样点'),'1 perturbation enabled · 121 samples')
  assert.equal(english('1 个舱段  ·  0 处连接'),'1 module · 0 links')
  assert.match(english('已完成 2 个目标 · 模拟用时 15.0 s · 高度 383.5 km · 消耗推进剂 1.25 kg'),/Propellant used 1.25 kg/)
})

test('Rendering an English mission journal does not translate stored states or port identities',()=>{
  const run=new Simulation(config(4),frames)
  run.command({type:'transfer',key:'water',kg:50,from:'Tianzhou-1',to:'Tianhe'})
  const before=structuredClone(run.s)
  assert.equal(run.s.mission.result,'完成')
  assert.equal(english(run.s.mission.result),'Complete')
  english(run.s.mission.summary)
  run.s.log.forEach(event=>english(event.message))
  assert.deepEqual(run.s,before)
  assert.equal(peer(run.s.layout,'Tianhe/aft'),'Tianzhou-1/dock')
})

test('Both history pages match the same event generator',()=>{
  execFileSync(process.execPath,['scripts/history-index.ts','--check','--html-only'],{stdio:'pipe'})
})
