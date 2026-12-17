import {translate} from '../src/i18n/english.ts'
import {readFile,writeFile} from 'node:fs/promises'
import {describe,timeline,shipName} from '../src/missions.ts'
import {portNames,type Port} from '../src/layout.ts'

const chapters=timeline()
const rows=chapters.map(({event,layout})=>{
  const when=event.time.slice(0,16).replace('T',' ')
  const vessels=['天和核心舱',...layout.links.map(l=>shipName(l.guest.split('/')[0])+'（'+portNames[l.host as Port]+'）')]
  return {when,event,title:describe(event),vessels,occupants:vessels.join('、')}
})
const summary='本表按北京时间标记。发射以点火时刻为起点，天舟二号绕飞以分离时刻为标记，试验节点记录试验完成后的构型。站内人员与飞船采用各自的任务编号。轨迹、时间比例、通用飞船外观及翼架角度为教学示意。'
const md=['# 空间站建设与来访飞船事件索引','',summary,'',
  '数据来自 [mission-events.json](../web/src/mission-events.json)。修改后在 web 目录运行 `node scripts/history-index.ts` 更新本文和网站资料页。','',
  '| 北京时间 | 记录 | 事件后的整站构型 |','| --- | --- | --- |',
  ...rows.map(({when,event,title,occupants})=>'| '+when+' | ['+title+']('+event.src+') '+(event.note??'')+
    (event.portSource?' [端口依据]('+event.portSource+')':'')+' | '+occupants+' |')]

const escapeHtml=(value:string)=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const external=(url:string)=>{
  if(new URL(url).protocol!=='https:')throw Error('原始记录须提供 HTTPS 链接')
  return 'href="'+escapeHtml(url)+'" target="_blank" rel="noopener noreferrer"'
}
const years=[...new Set(rows.map(r=>r.when.slice(0,4)))]
const groups=years.map(year=>({year,count:rows.filter(r=>r.when.startsWith(year)).length}))
const actions={launch:'发射 入轨',dock:'交会 对接',depart:'撤离 离站',transfer:'转位',relocate:'换口 绕飞',test:'试验 重接'}
function aliases({when,title,event}:typeof rows[number]){
  const [year,month,date]=when.slice(0,10).split('-')
  const ship=event.id.replace(/^SZ/,'神舟').replace(/^TZ/,'天舟')
  const numbered=title.replace(shipName(event.id),ship+'号')
  return [event.id,ship===event.id?'':numbered,actions[event.kind],year+'年'+Number(month)+'月'+Number(date)+'日',
    year+month+date,new URL(event.src).hostname].join(' ')
}

const icon=(path:string)=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>'
const arrow=icon('M21 12H3m8-8-8 8 8 8')
const source=icon('M6 18 18 6M7 6h11v11')
const play=icon('M7 4.5 19 12 7 19.5Z')
const magnifier=icon('M17 17 21 21M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0')
const up=icon('M12 21V3m-8 8 8-8 8 8')
const wordmark=`<svg class="logo" width="48" height="45" viewBox="0 0 54 46" fill="none" aria-hidden="true">
  <g transform="rotate(-13 27 23)">
    <path d="M9 33C1 32 3 24 14 16C25 8 42 3 48 7C55 12 42 25 29 30C18 35 8 36 5 32" stroke="#67caff" stroke-width="1.7"/>
    <path d="M14 18h24M26 17v14" stroke="#f2f7ff" stroke-width="4.4" stroke-linecap="round"/>
    <path d="M15 11v14m23-14v14" stroke="#85d8ff" stroke-width="3.1" stroke-linecap="round"/>
    <circle cx="43.4" cy="21.6" r="3.2" fill="#7ad3ff"/>
  </g>
</svg>`

const css=`
:root {
  color-scheme:dark;--bg:#050d1b;--panel:#0e1929;--header:#0b1422;--line:#2a3b50;
  --text:#f0f6ff;--muted:#a5b8ce;--sub:#c6d6e9;--blue:#70ccff;
  --gutter:clamp(1rem,3vw,2.875rem);
  scrollbar-color:#40556a transparent;
}
*{box-sizing:border-box}
[hidden]{display:none!important}
body {
  margin:0;background:var(--bg);color:var(--text);
  font:1rem/1.65 "Segoe UI","PingFang SC","Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif;
  font-variant-numeric:tabular-nums;
}
::selection{background:#92d5fb;color:#071725}
a{color:var(--blue);text-decoration:none}
button,input{font:inherit;color:inherit}
button{cursor:pointer;padding:0;background:none;border:0}
button,a,summary{touch-action:manipulation}
button,a{transition:color .16s,background-color .16s,border-color .16s}
:focus-visible{outline:2px solid var(--blue);outline-offset:3px;border-radius:.35rem}
svg:not(.logo){width:1.125rem;height:1.125rem;flex:none;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
header{background:var(--header);border-bottom:1px solid #233046}
.wrap{max-width:75rem;padding-inline:var(--gutter);margin-inline:auto}
header .wrap,.brand,.back,.intro,.counts,footer,.replay,.year,.search,.jump{display:flex;align-items:center}
header .wrap,.intro,.counts,footer,.year{justify-content:space-between}
header .wrap{min-height:68px;gap:1rem}
.archive-language{margin-inline-start:auto;display:inline-flex;align-items:center;min-height:44px;font-size:.9rem}
:lang(en).brand{letter-spacing:0}
@media(max-width:560px){header .wrap{gap:8px}.brand .logo{width:31px}.brand small{display:none}.brand{font-size:.9rem;gap:.35rem}.back{padding-inline:7px}.archive-language{font-size:.83rem}.back svg{display:none}html:lang(en) .brand span{display:none}html:lang(en) .vessel{white-space:normal}html:lang(en) footer{flex-wrap:wrap;gap:.5rem}html:lang(en) #search-tools{flex-wrap:wrap}}
.brand{gap:.65rem;line-height:1.2;color:#f7fbff;font-size:1.17rem;font-weight:650;letter-spacing:.09em}
.brand small{display:block;margin:5px 0 0 2px;font:600 10px/1.1 "Segoe UI",system-ui,sans-serif;letter-spacing:.36em;color:#97b5cf}
.back,.jump,.replay{gap:.43rem;min-height:44px;justify-content:center;font-size:.9rem}
.back,.replay{border:1px solid #324962;border-radius:8px;background:#101f31;padding-inline:.82rem}
.back{color:#d9edff}
.intro{padding-block:2.2rem 1.65rem;gap:.5rem 2rem;flex-wrap:wrap}
h1,h2,h3,p{margin:0}
h1{font-size:clamp(1.6rem,3vw,2.1rem);font-weight:650;line-height:1.3}
.intro p{margin-top:.55rem;color:var(--muted);font-size:.94rem}
details{color:var(--sub)}
summary{cursor:pointer;color:var(--blue);font-size:.92rem;min-height:44px;line-height:44px}
details[open]{width:100%;max-width:48rem}
details[open] p{margin:.2rem 0 .5rem;color:var(--sub)}
.archive{display:grid;grid-template-columns:14.5rem minmax(0,1fr);gap:clamp(1.7rem,4.6vw,4rem);align-items:start}
#filters{position:sticky;top:1.25rem;background:var(--bg);z-index:1;max-height:calc(100dvh - 2.5rem);overflow:auto;padding:4px;margin:-4px;scrollbar-width:thin}
.search{position:relative}
.search svg{position:absolute;left:.85rem;pointer-events:none;color:var(--muted)}
input[type=search]{width:100%;min-width:0;min-height:46px;padding:.55rem .7rem .55rem 2.5rem;font-size:1rem;background:var(--panel);border:1px solid #39516b;border-radius:8px;caret-color:var(--blue)}
input::placeholder{color:#96acc3;font-size:.9rem}
.scope{display:flex;align-items:center;gap:.55rem;min-height:44px;color:var(--sub);font-size:.85rem;cursor:pointer}
input[type=checkbox]{width:1.05rem;height:1.05rem;accent-color:var(--blue);margin:0}
nav{margin:.6rem 0 .95rem}
.year{min-height:46px;padding:0 .88rem;margin:.2rem 0;color:var(--sub);border-radius:8px}
.year .number{font-size:.82rem;color:var(--muted)}
.year[aria-current]{color:#94dcff;background:#173650;font-weight:600}
.year[aria-current] .number{color:inherit}
.counts{min-height:48px;font-size:.86rem;border-top:1px solid var(--line);color:var(--muted);gap:1rem}
.counts button{color:var(--blue);min-height:44px}
#records{min-width:0}
section:not([hidden])~section{margin-top:2rem}
h2,article,#records{scroll-margin-top:1.1rem}
h2{font-size:1.36rem;font-weight:620;display:flex;align-items:baseline;gap:.8rem;padding:.2rem 0 .7rem;border-bottom:1px solid #354a63}
h2 span{font-size:.85rem;color:var(--muted);font-weight:400}
article{display:grid;grid-template-columns:7.2rem minmax(0,1fr) auto;gap:1.55rem;align-items:start;border-bottom:1px solid #213248;padding:1.2rem 0}
article:target{background:#102740;outline:1px solid #5895c2;outline-offset:-1px;border-radius:10px;padding-inline:.9rem;margin-inline:-.9rem}
time{display:block;position:relative;font-size:.94rem;line-height:1.9;color:var(--sub);align-self:stretch}
time span{display:block;color:var(--muted);font-size:.88rem;line-height:1.5}
time::before{content:"";position:absolute;top:-1.2rem;bottom:-1.2rem;right:.3rem;width:1px;background:#2a415a}
article:not(:has(~ article:not([hidden]))) time::before{bottom:auto;height:2.1rem}
time::after{content:"";position:absolute;right:.05rem;top:.63rem;width:.55rem;height:.55rem;background:var(--bg);border:2px solid #63bff1;border-radius:50%;box-sizing:border-box}
article:target time::after{background:#94dcff}
h3{font-size:1.075rem;line-height:1.56;font-weight:600}
.origin{display:inline-flex;gap:.3rem .85rem;align-items:center;flex-wrap:wrap;color:var(--text);padding:.52rem 0;margin:-.52rem 0}
.original,.supplement{display:inline-flex;align-items:center;gap:.1rem;white-space:nowrap;font-size:.83rem;font-weight:500;color:var(--blue)}
.original svg,.supplement svg{width:1rem;height:1rem}
.supplement{margin-left:.5rem}
article p{color:var(--sub);font-size:.91rem;margin:.42rem 0 0}
article .layout{color:var(--muted);font-size:.864rem;line-height:1.77;overflow-wrap:anywhere}
.layout .lead{color:#c2d6e9;margin-right:.7rem;font-weight:550}
.layout .vessel{display:inline-block;max-width:100%}
.replay{font-weight:550;min-width:5.5rem;margin-top:.1rem}
#empty{padding:3rem 0;border-top:1px solid var(--line)}
#empty h2{display:block;font-size:1.18rem;border:0}
#empty p{color:var(--muted)}
footer{color:var(--muted);font-size:.86rem;margin-top:2.4rem;padding:1rem 0 2.3rem;gap:.8rem;flex-wrap:wrap;border-top:1px solid var(--line)}
footer a{display:inline-flex;align-items:center;min-height:44px}
.jump{margin-left:auto}
@media(hover:hover){
 .replay:hover,.back:hover{background:#1d3c54;border-color:#4f84b2;color:#c1eaff}
 .year:hover{color:#eefaff;background:#152c40}
 .origin:hover{color:var(--blue)}
 .original:hover,.supplement:hover,footer a:hover,summary:hover,.counts button:hover{text-decoration:underline;text-underline-offset:.24rem}
}
@media(max-width:950px){
  .archive{grid-template-columns:12.8rem minmax(0,1fr);gap:1.7rem}
  article{grid-template-columns:6.55rem minmax(0,1fr) auto;gap:1rem}
  .replay{min-width:auto;padding-inline:.6rem}
}
@media(max-width:810px){
  .archive{display:block}
  .intro{padding-block:1.45rem .9rem}
  #filters{top:0;max-height:none;padding:.55rem 0 .18rem;margin:0;border-bottom:1px solid var(--line);overflow:visible}
  #search-tools{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:.7rem}
  .scope{justify-content:end}
  nav{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));margin:.35rem 0 0;gap:.14rem}
  .year{padding:0;min-height:44px;justify-content:center;font-size:.93rem;margin:0}
  .number{display:none}
  .counts{min-height:2.6rem;border-top:0}
  #records{padding-top:.85rem}
  article,h2,#records{scroll-margin-top:calc(var(--filter-height,4rem) + .75rem)}
  section:not([hidden])~section{margin-top:1.6rem}
}
@media(max-width:560px){
 .wrap{padding-inline:1rem}
 header .wrap{min-height:60px}
 .brand{font-size:1rem;gap:.43rem}
 .brand small{font-size:9px}
 .brand .logo{width:39px}
 .back{font-size:.86rem;padding-inline:.6rem}
 .intro{padding-block:1.1rem .5rem;gap:0}
 .intro p{font-size:.868rem}
 summary{font-size:.86rem}
 .scope{font-size:.8rem;gap:.35rem;white-space:nowrap}
 .suffix{display:none}
 .year{font-size:.84rem}
 article{grid-template-columns:minmax(0,1fr) auto;gap:.54rem .65rem;padding:1rem 0 1.15rem}
 article:target{padding-inline:.7rem;margin-inline:-.7rem}
 time{align-self:center}
 time span{display:inline;margin-left:.2rem}
 time::before,time::after{display:none}
 h2{font-size:1.23rem;padding:0 0 .55rem}
 h3{font-size:1.025rem}
 article div{grid-column:1/-1}
 article p{font-size:.9rem}
 .replay{grid-area:1/2;min-height:44px;margin:-.32rem 0;font-size:.86rem}
 footer{font-size:.82rem;padding-bottom:max(1rem,env(safe-area-inset-bottom))}
}
@media(max-height:515px){
 #filters{position:static;max-height:none;overflow:visible}
 h2,article,#records{scroll-margin-top:.75rem}
 header .wrap{min-height:50px}
 .brand .logo{height:38px}
 .intro{padding:.6rem 0}
 .intro p{margin-top:.12rem;font-size:.84rem}
 h1{font-size:1.4rem}
}
@media(max-height:515px) and (min-width:575px) and (max-width:810px){
 #filters{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.2rem .85rem}
 nav{order:1;grid-column:1/-1;margin:0}
 #filters:not(:has(#filter-state:not([hidden]))) #search-tools{grid-column:1/-1}
}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{transition:none!important}}
@media print{
 :root{color-scheme:light}
 header,footer,#filters,summary,.replay,.original{display:none!important}
 body,.intro p,article .layout,.layout span,article p,time,time span,h2 span,.origin{background:white;color:black}
 .archive{display:block}article{display:block;break-inside:avoid}time span{display:inline}
 .origin::after{content:attr(href);font-size:10pt;font-weight:400;display:block;overflow-wrap:anywhere}
}
`

const filters=String.raw`
(() => {
  const en=document.documentElement.lang==='en'
  const switcher=document.querySelector('.archive-language')
  // Match the viewer's manual choice. A direct visit does not overwrite it.
  switcher.addEventListener('click',event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return
    try{localStorage.setItem('tiangong-language',en?'zh':'en')}catch{}
  })
  function syncLink(){const target=new URL(switcher.href);target.search=location.search;target.hash=location.hash;switcher.href=target.href}
  const byId=id=>document.getElementById(id)
  const bar=byId('filters'),search=byId('search'),include=byId('layout-search')
  const links=Array.from(bar.querySelectorAll('[data-year]'))
  const clean=text=>text.normalize('NFKC').toLowerCase().replace(/(神舟|天舟|shenzhou|tianzhou|sz|tz)[\s-]+(\d+)/g,'$1$2')
    .replace(/(\d{4})[-./年](\d{1,2})[-./月](\d{1,2})日?/g,(_,year,month,date)=>year+'-'+month.padStart(2,'0')+'-'+date.padStart(2,'0'))
  const years=Array.from(document.querySelectorAll('section[data-period]'),section=>({
    section,year:section.dataset.period,
    events:Array.from(section.querySelectorAll('article'),row=>{
      const content=['time','.event-name','.note'].map(selector=>row.querySelector(selector)?.textContent||'')
      const text=clean([...content,row.dataset.alias].join(' '))
      return {row,text,expanded:text+' '+clean(row.querySelector('.layout').textContent+' '+row.dataset.layoutAlias)}
    })
  }))
  let selected=''
  function filter(){
    const terms=clean(search.value).trim().split(/\s+/).filter(Boolean)
    let total=0,available=0
    for(const {section,year,events} of years){
      let matches=0
      const showYear=!selected||year===selected
      for(const {row,text,expanded} of events){
        const corpus=include.checked?expanded:text
        const matchesSearch=terms.every(term=>corpus.includes(term))
        if(matchesSearch)matches++
        row.hidden=!showYear||!matchesSearch
      }
      section.hidden=!showYear||matches===0
      if(showYear)total+=matches
      available+=matches
      section.querySelector('h2 span').textContent=matches+(en?(matches===1?' event':' events'):' 条')
      links.find(a=>a.dataset.year===year).querySelector('.number').textContent=matches
    }
    for(const a of links){
      if(a.dataset.year===selected)a.setAttribute('aria-current','true')
      else a.removeAttribute('aria-current')
    }
    links[0].querySelector('.number').textContent=available
    byId('count').textContent=en?total+(total===1?' result':' results'):'共 '+total+' 条记录'
    syncLink()
    byId('filter-state').hidden=!(selected||terms.length||include.checked)
    byId('empty').hidden=total!==0
  }
  function update(){
    const url=new URL(location.href)
    url.hash=''
    for(const [key,value] of [['year',selected],['q',search.value.trim()],['layout',include.checked?'1':'']]){
      if(value)url.searchParams.set(key,value)
      else url.searchParams.delete(key)
    }
    // Local files may disallow changing the query string. Filtering stays local.
    try{history.replaceState(null,'',url.href)}catch{}
    filter()
    const archive=byId('archive')
    if(archive.getBoundingClientRect().top<0)archive.scrollIntoView()
  }
  function restore(){
    const url=new URL(location.href),key=url.hash.slice(1)
    const target=/^(?:event-\d+|y\d{4})$/.test(key)?byId(key):null
    const requested=target&&key.startsWith('y')?key.slice(1):url.searchParams.get('year')
    selected=!key.startsWith('event-')&&years.some(g=>g.year===requested)?requested:''
    search.value=target?'':url.searchParams.get('q')||''
    include.checked=!target&&url.searchParams.get('layout')==='1'
    filter()
    if(target)requestAnimationFrame(()=>target.scrollIntoView({block:'start'}))
  }
  for(const a of links)a.addEventListener('click',event=>{
    if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button!==0)return
    event.preventDefault()
    selected=a.dataset.year
    update()
  })
  byId('reset').addEventListener('click',()=>{
    selected='';search.value='';include.checked=false
    update()
    search.focus({preventScroll:true})
  })
  search.addEventListener('input',event=>{if(!event.isComposing)update()})
  search.addEventListener('compositionend',update)
  include.addEventListener('change',update)
  window.addEventListener('hashchange',restore)
  window.addEventListener('popstate',restore)
  byId('search-tools').hidden=false
  function measure(){
    document.documentElement.style.setProperty('--filter-height',bar.offsetHeight+'px')
  }
  measure()
  if('ResizeObserver' in window)new ResizeObserver(measure).observe(bar)
  else window.addEventListener('resize',measure)
  restore()
})()
`

function historyPage(en:boolean){
  const copy = (zh:string, english:string)=>en?english:zh
  const title=copy('历史构型依据','Station history')
  const brand=copy('中国空间站','China Space Station')
  // Both archives must override an earlier preference, including without JS.
  const home='../?lang='+copy('zh','en')
  const other=copy('history.en.html','history.html')
  const back=copy('返回空间站','Back to station')
  const recordCount=copy(' 条',' events')
  const yearSuffix=copy(' 年','')
  const headerNote=copy(summary,'All times use Beijing time (UTC+8). Launches use ignition time, the Tianzhou 2 flyaround uses separation time and tests show the configuration on completion. Crews and vehicles retain their own mission numbers. Paths, timing, vehicle models and solar array angles are illustrative.')
  const englishActions={launch:'launch orbit',dock:'rendezvous docking',depart:'departure undock',transfer:'relocation transfer',relocate:'redocking flyaround',test:'test redock'}
  const page=[
    '<!doctype html>',
    '<html lang="'+copy('zh-CN','en')+'">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>'+title+' · '+brand+'</title>',
    '<link rel="icon" href="data:image/svg+xml,'+encodeURIComponent(wordmark)+'">',
    '<style>'+css+'</style></head>',
    '<body id="top">',
    '<header><div class="wrap"><a class="brand" href="'+home+'">'+wordmark+'<span>'+brand+'<small lang="en">TIANGONG</small></span></a>',
    '<a class="archive-language" hreflang="'+copy('en','zh-CN')+'" lang="'+copy('en','zh-CN')+'" href="./'+other+'">'+copy('English','中文')+'</a>',
    '<a class="back" href="'+home+'">'+arrow+back+'</a></div></header>',
    '<main class="wrap">',
    '<div class="intro">',
    '<div><h1>'+title+'</h1><p>'+groups[0].year+'—'+groups.at(-1)!.year+yearSuffix+' · '+rows.length+copy(' 条记录 · 北京时间',' events · Beijing time (UTC+8)')+'</p></div>',
    '<details><summary>'+copy('记录说明','About these records')+'</summary><p>'+headerNote+'</p>',
    '<p>'+copy('构型预览中的一字、L 字和 T 字只展示主舱段。点击事件名称可查看原始记录，选择“回放”可在三维模型中查看该节点的在站飞船和端口。','The in-line, L and T presets show the main modules. Open an event title for the original source, or select Replay to inspect the vehicles and ports in 3D.')+'</p></details>',
    '</div>',
    '<div id="archive" class="archive">',
    '<aside id="filters" aria-label="'+copy('查找记录','Find records')+'">',
    '<div id="search-tools" role="search" hidden>',
    '<label class="search">'+magnifier+'<input id="search" type="search" aria-label="'+copy('搜索历史事件','Search history')+'" placeholder="'+copy('飞船、事件或日期','Vehicle, event or date')+'" autocomplete="off"></label>',
    '<label class="scope"><input id="layout-search" type="checkbox" aria-label="'+copy('同时搜索整站构型','Include the full layout')+'">'+copy('含整站构型','Include layout')+'</label></div>',
    '<nav aria-label="'+copy('按年份查找','Browse by year')+'">',
    '<a class="year" data-year="" href="#records" aria-label="'+copy('全部年份','All years')+'">'+copy('全部','All')+'<span class="number">'+rows.length+'</span></a>',
    ...groups.map(({year,count})=>'<a class="year" data-year="'+year+'" href="#y'+year+'" aria-label="'+year+yearSuffix+'"><span>'+year+'<span class="suffix">'+yearSuffix+'</span></span><span class="number">'+count+'</span></a>'),
    '</nav><div id="filter-state" class="counts" hidden><output id="count" aria-live="polite"></output><button id="reset" type="button">'+copy('清空筛选','Reset filters')+'</button></div>',
    '</aside>',
    '<div id="records"><div id="empty" hidden><h2>'+copy('没有匹配的记录','No matches')+'</h2><p>'+copy('试试其他年份或更短的关键词，也可以勾选“含整站构型”。','Try another year, a shorter keyword or Include layout.')+'</p></div>'
  ]
  for(const [i,row] of rows.entries()){
    const {when,event,vessels}=row,year=when.slice(0,4)
    const eventName=escapeHtml(en?translate(row.title):row.title)
    // Keep active searches useful after changing language. Layout names
    // still participate only when the visitor asks to include the layout.
    const alternate=(value:string)=>en?value:translate(value)
    const terms=[aliases(row),englishActions[event.kind],alternate(row.title),alternate(event.note??'')].join(' ')
    const layoutAlias=vessels.map(alternate).join(' ')
    const configuration=vessels.map((name,k)=>'<span class="vessel">'+escapeHtml(en?translate(name):name)+(k<vessels.length-1?copy('、',', '):'')+'</span>').join('')
    if(rows[i-1]?.when.slice(0,4)!==year){
      if(i)page.push('</section>')
      page.push('<section data-period="'+year+'" aria-labelledby="y'+year+'">',
        '<h2 id="y'+year+'">'+year+yearSuffix+' <span>'+groups.find(g=>g.year===year)!.count+recordCount+'</span></h2>')
    }
    const note=event.note??''
    page.push(
      '<article id="event-'+i+'" data-alias="'+escapeHtml(terms)+'" data-layout-alias="'+escapeHtml(layoutAlias)+'">',
      '<time datetime="'+escapeHtml(event.time)+'">'+when.slice(0,10)+' <span>'+when.slice(11)+'</span></time>',
      '<div><h3><a class="origin" '+external(event.src)+'><span class="event-name">'+eventName+'</span><span class="original" aria-hidden="true">'+copy('原文','Source')+source+'</span></a></h3>',
      (note||event.portSource?'<p class="note">'+escapeHtml(en?translate(note):note)+
        (event.portSource?'<a class="supplement" '+external(event.portSource)+'>'+copy('端口依据','Port source')+source+'</a>':'')+'</p>':''),
      '<p class="layout"><span class="lead">'+copy('事件后构型','After the event')+'</span>'+configuration+'</p></div>',
      '<a class="replay" aria-label="'+copy('回放','Replay ')+eventName+'" href="'+home+'&amp;event='+i+'">'+play+copy('回放','Replay')+'</a></article>')
  }
  page.push('</section></div></div>',
    '<footer><a href="'+home+'">'+back+'</a><a href="./README'+copy('','.en')+'.txt">'+copy('模型署名','Model credits')+'</a><a href="#top" class="jump">'+up+copy('回到顶部','Top')+'</a></footer>',
    '</main><script>'+filters+'</script></body></html>')
  return page.join('\n')+'\n'
}
if(!process.argv.includes('--html-only')&&!process.argv.includes('--check'))await writeFile(new URL('../../docs/历史事件清单.md',import.meta.url),md.join('\n')+'\n')
for (const en of [false,true]) {
  const target=new URL('../public/tiangong/history'+(en?'.en':'')+'.html',import.meta.url)
  const html=historyPage(en)
  if(process.argv.includes('--check')){
    if((await readFile(target,'utf8')).replaceAll('\r\n','\n')!==html)throw Error('Regenerate '+target.pathname)
  }else await writeFile(target,html)
}
