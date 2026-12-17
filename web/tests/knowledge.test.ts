import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {checkDocs} from '../scripts/check-docs.mjs'
import {searchDocs} from '../scripts/search-docs.mjs'
import {parseTopic, searchTopics, suggestedTopic} from '../src/knowledge/library.ts'

const dir = new URL('../knowledge/',import.meta.url)
const topics = readdirSync(dir).filter(file=>file.endsWith('.md')).map(file =>
  parseTopic(file.slice(0,-3),readFileSync(new URL(file,dir),'utf8')))

test('仓库知识库登记全部站内文章，活动文档的本地链接有效', () => {
  const report = checkDocs()
  assert.deepEqual(report.problems,[])
  assert.equal(report.articles,topics.length)
  assert.equal(report.translations,report.entries)
  assert.ok(report.entries >= 25)
})

test('知识库支持中文、多个检索词、大小写和下标，空查询或不匹配返回空列表', () => {
  assert.equal(searchTopics(topics,'天舟 后向口')[0].topic.id,'build')
  assert.ok(searchTopics(topics,'j2').some(hit=>hit.topic.id==='experiment'))
  assert.ok(searchTopics(topics,'ＣＳＶ 采样').length)
  assert.equal(searchTopics(topics,'   ').length,0)
  assert.equal(searchTopics(topics,'<script>alert(1)</script>').length,0)
  assert.throws(()=>parseTopic('bad','# 问题\n## 空白'),/空条目/)
  assert.throws(()=>parseTopic('bad','## 标题\n内容'),/主题标题/)
})

test('从正在使用的工具定位帮助，舱内和机械臂优先于外层模式', () => {
  for(const mode of ['home','history','build','simulation']){
    const topic = suggestedTopic(mode,false,false)
    assert.ok(topics.some(t=>t.id===topic))
    assert.equal(suggestedTopic(mode,true,false),'cabin')
    assert.equal(suggestedTopic(mode,false,true),'cabin')
  }
})

test('本地文档检索可定位实现与专题，返回真实行号，不混入旧版默认结果', () => {
  const current=searchDocs('接口 接入')
  assert.ok(current.some(hit=>hit.path==='web/knowledge/build.md'))
  assert.ok(current.every(hit=>hit.section==='当前'))
  const all=searchDocs('SGP4',true)
  assert.ok(all.some(hit=>hit.path==='docs/v3.0轨道与姿态.md'))
  for(const hit of all){
    const lines=readFileSync(new URL('../../'+hit.path,import.meta.url),'utf8').split(/\r?\n/)
    assert.equal(lines[hit.line-1].replace(/^#+\s+/,''),hit.title)
  }
})
