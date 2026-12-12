import {writeFile} from 'node:fs/promises'
import {describe,timeline,shipName} from '../src/missions.ts'
import {portNames,type Port} from '../src/layout.ts'

const chapters=timeline()
const rows=chapters.map(({event,layout})=>{
  const when=event.time.slice(0,16).replace('T',' ')
  const occupants=layout.links.map(l=>shipName(l.guest.split('/')[0])+'（'+portNames[l.host as Port]+'）').join('、')
  return {when,event,title:describe(event),occupants:'天和核心舱'+(occupants?'、'+occupants:'')}
})
const summary='本表按北京时间标记。发射以点火时刻为起点，天舟二号绕飞以分离时刻为标记，试验节点记录试验完成后的构型。站内人员与飞船采用各自的任务编号。轨迹、时间比例、通用飞船外观及翼架角度为教学示意。'
const md=['# 空间站建设与来访飞船事件索引','',summary,'',
  '数据来自 [mission-events.json](../web/src/mission-events.json)。修改后在 web 目录运行 `node scripts/history-index.ts` 更新本文和网站资料页。','',
  '| 北京时间 | 记录 | 事件后的整站构型 |','| --- | --- | --- |',
  ...rows.map(({when,event,title,occupants})=>'| '+when+' | ['+title+']('+event.src+') '+(event.note??'')+
    (event.portSource?' [端口依据]('+event.portSource+')':'')+' | '+occupants+' |')]
const html=['<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
  '<title>历史构型依据 · 中国空间站</title>',
  '<style>body{max-width:48rem;margin:auto;padding:1rem;color:#edf3fa;background:#101721;font:1rem/1.65 system-ui,sans-serif}a{color:#a5d7ff;text-underline-offset:.2em}time,p{color:#bdcedb}time{display:block;font-variant-numeric:tabular-nums}article{border-top:1px solid #38516b;padding:1rem 0}p{margin:.3rem 0}nav{display:flex;gap:1rem;flex-wrap:wrap;margin:1.5rem 0}h2{margin-top:2rem}</style>',
  '<a href="../">返回空间站</a> · <a href="./README.txt">模型署名</a>',
  '<h1>历史构型依据</h1><p>'+summary+'</p>',
  '<p>构型预览中的一字、L 字和 T 字只展示主舱段。进入“历史回放”可查看各时间点的在站飞船和端口。点击事件名称查看原始记录。</p>',
  '<nav>'+Array.from(new Set(rows.map(r=>r.when.slice(0,4))),y=>'<a href="#y'+y+'">'+y+' 年</a>').join('')+'</nav>']
for(const [i,{when,event,title,occupants}] of rows.entries()){
  const year=when.slice(0,4)
  if(rows[i-1]?.when.slice(0,4)!==year)html.push('<h2 id="y'+year+'">'+year+' 年</h2>')
  html.push('<article><time>'+when+'</time><a href="'+event.src+'">'+title+'</a>'+
    (event.portSource?' · <a href="'+event.portSource+'">端口依据</a>':'')+
    (event.note?'<p>'+event.note+'</p>':'')+'<p>'+occupants+'</p></article>')
}
html.push('<a href="../">返回空间站</a></html>')
await writeFile(new URL('../../docs/历史事件清单.md',import.meta.url),md.join('\n')+'\n')
await writeFile(new URL('../public/tiangong/history.html',import.meta.url),html.join('\n')+'\n')
