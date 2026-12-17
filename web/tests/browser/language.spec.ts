import {expect,test,type Page} from '@playwright/test'
import {readFile} from 'node:fs/promises'
import {events} from '../../src/missions.ts'

async function open(page:Page,params='lang=en') {
  await page.goto('./?quality=lite&'+params)
  await expect(page.locator('#enter')).toBeEnabled()
}

async function assertEnglish(page:Page) {
  await expect(page.locator('html')).toHaveAttribute('lang','en')
  const leftovers=await page.evaluate(()=>{
    const found:string[]=[],han=/[\u3400-\u9fff]/
    for(const el of document.querySelectorAll('body *')){
      if(el.closest('[data-language-switch],script,style,template'))continue
      const check=(label:string,value:string|null)=>{
        if(value&&han.test(value))found.push([el.id||el.tagName,label,value].join(' '))
      }
      for(const node of el.childNodes)if(node.nodeType===Node.TEXT_NODE)check('text',node.textContent)
      for(const key of ['title','aria-label','aria-valuetext','aria-description','placeholder','label','data-port'])check(key,el.getAttribute(key))
    }
    return [...new Set(found)].slice(0,12)
  })
  expect(leftovers).toEqual([])
}

test.beforeEach(({page})=>{page.on('pageerror',e=>{throw e})})

test('language switch keeps the same 3D canvas and selection, persists locally and obeys explicit URL choices',async({page})=>{
  await open(page,'')
  await expect(page.locator('html')).toHaveAttribute('lang','zh-CN')
  await page.selectOption('#module-select','Wentian')
  await page.click('#data-open')
  const canvas=await page.locator('#view').elementHandle()
  const loads:string[]=[]
  page.on('request',r=>{if(r.url().includes('.glb'))loads.push(r.url())})
  await page.getByRole('button',{name:'Switch to English'}).click()
  await expect(page.locator('#profile-title')).toHaveText('Station data')
  await expect(page.locator('#module-select')).toHaveValue('Wentian')
  await expect(page.locator('#data-module option:checked')).toHaveText('Wentian lab')
  await expect(page.locator('#data-figures')).toContainText('Published length')
  expect(await canvas!.evaluate(node=>node===document.querySelector('#view'))).toBe(true)
  expect(loads).toEqual([])
  expect(new URL(page.url()).searchParams.get('quality')).toBe('lite')
  await expect(page).toHaveTitle(/Tiangong/)
  await assertEnglish(page)
  await open(page,'')
  await expect(page.locator('#enter')).toHaveText('Enter Tianhe')
  await open(page,'lang=zh')
  await expect(page.locator('#enter')).toContainText('进入天和')
  await page.click('#language-switch')
  await page.click('#language-switch')
  await expect(page.locator('html')).toHaveAttribute('lang','zh-CN')
  await expect(page.locator('#module-select option[value=Wentian]')).toHaveText('问天实验舱')
})

test('language choice works with restricted storage and provides English model-loading errors',async({page})=>{
  await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Unavailable','SecurityError')}}))
  await page.route('**/lite/tiangong-t.glb',r=>r.abort(),{times:1})
  await page.goto('./?lang=en&quality=lite')
  await expect(page.locator('#status')).toContainText('Loading failed.')
  await page.getByRole('button',{name:'Reload',exact:true}).click()
  await expect(page.locator('#enter')).toBeEnabled()
  await page.click('#language-switch')
  await expect(page.locator('#panorama-mode')).toHaveText('模型观察')
  await page.click('#language-switch')
  await expect(page.locator('#panorama-mode')).toHaveText('Explore')
  await assertEnglish(page)
})

test('both guides share topic IDs, support English search and switch in place',async({page})=>{
  await open(page,'lang=en&guide=experiment')
  await expect(page.locator('#guide-count')).toContainText('Orbit comparison')
  await expect(page.locator('#guide-topics button')).toHaveCount(8)
  await page.click('#guide-language')
  await expect(page.locator('#guide-count')).toContainText('轨道对照实验')
  await page.click('#guide-language')
  await page.fill('#guide-search','orbit epoch')
  await expect(page.locator('#guide-entries')).toContainText('GCRF')
  await page.fill('#guide-search','<script>unknown</script>')
  await expect(page.locator('#guide-entries')).toContainText('No matches')
  await page.click('#guide-clear')
  for(const topic of await page.locator('#guide-topics button').all()){
    await topic.click()
    await expect(page.locator('#guide-entries section').first()).toBeVisible()
    await assertEnglish(page)
  }
  await expect(page.locator('[data-history-link]').first()).toHaveAttribute('href',/history\.en\.html/)
  await expect(page.locator('#help-panel nav a[href$="README.en.txt"]')).toHaveCount(2)
  await page.click('#help-close')
  // HTMLDialogElement dispatches its close event on a later task.
  await expect.poll(()=>new URL(page.url()).searchParams.has('guide')).toBe(false)
  expect(new URL(page.url()).searchParams.get('lang')).toBe('en')
})

test('event search, English source links and language changes keep the selected event',async({page})=>{
  await open(page,'event=18&lang=en')
  await expect(page.locator('#time-title')).toContainText('Mengtian lab moved')
  await expect(page.locator('#time-list li')).toHaveCount(5)
  await expect(page.locator('#time-index')).toHaveAttribute('href',/history\.en\.html#event-18$/)
  await page.click('#language-switch')
  await expect(page.locator('#time-index')).toHaveAttribute('href',/history\.html#event-18$/)
  await expect(page.locator('#time-title')).toContainText('梦天')
  expect(new URL(page.url()).searchParams.get('event')).toBe('18')
  await page.click('#language-switch')
  await page.click('#time-find')
  await page.fill('#time-search','Shenzhou 15')
  await expect(page.locator('#time-results li')).toHaveCount(2)
  await page.fill('#time-search','Mengtian relocation')
  await expect(page.locator('#time-results li')).toHaveCount(1)
  await page.press('#time-search','Enter')
  await assertEnglish(page)
  await page.click('#sim-mode-open')
  await expect(page.locator('#sim-origin')).toHaveValue('history')
  await expect(page.locator('#sim-history')).toHaveValue('18')
  await assertEnglish(page)
})

test('English history works without JavaScript and links each event back to the English viewer',async({browser,baseURL})=>{
  const page=await browser.newPage({javaScriptEnabled:false,viewport:{width:360,height:740}})
  try{
    await page.goto(new URL('tiangong/history.en.html',baseURL).href)
    await expect(page.locator('article')).toHaveCount(events.length)
    await expect(page.locator('#search')).toBeHidden()
    const records=await page.locator('article').evaluateAll(nodes=>nodes.map(node=>({
      time:node.querySelector('time')!.dateTime, source:node.querySelector('.origin')!.getAttribute('href'),
      replay:node.querySelector('.replay')!.getAttribute('href'),
    })))
    expect(records).toEqual(events.map((e,i)=>({time:e.time,source:e.src,replay:'../?lang=en&event='+i})))
    expect(await page.locator('main').innerText()).not.toMatch(/[\u3400-\u9fff]/)
    expect(await page.evaluate(()=>document.body.scrollWidth)).toBe(360)
  }finally{await page.close()}
})

test('English archive supports date, year and vehicle searches',async({page})=>{
  await page.goto('./tiangong/history.en.html#event-18')
  const query=page.getByRole('searchbox',{name:'Search history'})
  await query.fill('Mengtian relocation')
  await expect(page.locator('article:visible')).toHaveCount(1)
  await query.fill('Shenzhou 24')
  await expect(page.locator('article:visible .event-name')).toContainText('Shenzhou 24')
  await page.click('[data-year="2022"]')
  await expect(page.locator('#empty')).toBeVisible()
  await page.click('#reset')
  await page.fill('#search','2022-11-03')
  await page.click('article:visible .replay')
  await expect(page.locator('#time-event')).toHaveValue('18')
  await expect(page.locator('#time-title')).toContainText('Mengtian')
})

test('archive language follows a replay in either direction and preserves the current search',async({page})=>{
  await open(page,'lang=zh')
  await page.click('#language-switch')
  await expect(page.locator('html')).toHaveAttribute('lang','en')
  await page.goto('./tiangong/history.en.html#event-18')
  await page.click('.archive-language')
  await expect(page).toHaveURL(/history\.html#event-18$/)
  await expect(page.locator('#event-18')).toBeInViewport()
  expect(await page.evaluate(()=>localStorage.getItem('tiangong-language'))).toBe('zh')
  await page.click('#event-18 .replay')
  await expect(page.locator('html')).toHaveAttribute('lang','zh-CN')
  await expect(page.locator('#time-title')).toContainText('梦天')
  await page.goto('./tiangong/history.html')
  await page.fill('#search','梦天 转位')
  const visible=page.locator('article:visible')
  await expect(visible).toHaveCount(1)
  await page.click('.archive-language')
  await expect(page.locator('html')).toHaveAttribute('lang','en')
  await expect(page.locator('#search')).toHaveValue('梦天 转位')
  await expect(visible).toHaveCount(1)
  await expect(visible).toHaveAttribute('id','event-18')
  await page.fill('#search','Mengtian relocation')
  await page.click('.archive-language')
  await expect(page.locator('html')).toHaveAttribute('lang','zh-CN')
  await expect(visible).toHaveCount(1)
  await page.click('.archive-language')
  await expect(page.locator('html')).toHaveAttribute('lang','en')
  await page.click('article:visible .replay')
  await expect(page.locator('#time-title')).toContainText('Mengtian')
  await expect(page.locator('#time-event')).toHaveValue('18')
  expect(await page.evaluate(()=>localStorage.getItem('tiangong-language'))).toBe('en')
  // Older event-only bookmarks still follow the browser preference.
  await page.goto('./?event=18&quality=lite')
  await expect(page.locator('#time-title')).toContainText('Mengtian')
})

test('English UI preserves a live docking preview and custom design names across language changes',async({page})=>{
  await open(page)
  await page.click('#build-mode')
  await page.click('#build-dismiss')
  await page.selectOption('#build-kind','Tianzhou5')
  await page.click('#build-attach summary')
  await page.click('#build-attach-preview')
  await expect(page.locator('#build-status')).toContainText('Aft port')
  await assertEnglish(page)
  await page.click('#language-switch')
  await expect(page.locator('#build-accept')).toHaveText('确认添加')
  await page.click('#language-switch')
  await page.click('#build-accept')
  await expect(page.locator('#build-item option')).toHaveCount(4)
  await expect(page.locator('#build-free-count')).toContainText('2 free ports')
  await page.click('#build-undo')
  await expect(page.locator('#build-item option')).toHaveCount(3)
  await page.click('#build-redo')
  await page.click('#build-library summary')
  const userName='我的方案 / 2026 <b>Tiangong</b>'
  await page.fill('#build-name',userName)
  await page.click('#language-switch')
  await expect(page.locator('#build-name')).toHaveValue(userName)
  await page.click('#build-rename')
  await page.click('#language-switch')
  await expect(page.locator('#build-files option:checked')).toHaveText(userName)
  await expect(page.locator('#build-files b')).toHaveCount(0)
  const download=page.waitForEvent('download')
  await page.click('#build-export')
  const file=JSON.parse(await readFile(await (await download).path(),'utf8'))
  expect(file.name).toBe(userName)
  expect(file.layout.links.at(-1).host).toBe('Tianhe/aft')
  expect(file.kind).toBe('construction')
})

test('English cabins, equipment, assembly tools and robotic arm show localized labels',async({page})=>{
  await open(page)
  await page.click('#tools')
  await page.selectOption('#assembly-item','Wentian')
  await assertEnglish(page)
  await page.click('#assembly-close')
  await page.click('#enter-selected')
  await expect(page.locator('#room-name')).toContainText('Wentian lab')
  await page.selectOption('#observation',{label:'Science glovebox'})
  await expect(page.locator('#room-status')).toContainText('glove ports')
  await page.click('#cabin-tools summary')
  await page.selectOption('#cabin-device','glove')
  await page.click('#cabin-toggle')
  await assertEnglish(page)
  await page.click('#language-switch')
  await expect(page.locator('#cabin-device option:checked')).toHaveText('手套箱')
  await page.click('#language-switch')
  await page.click('#exit')
  await page.click('#build-mode')
  await page.click('#build-dismiss')
  await page.click('#build-robot')
  await page.selectOption('#arm-kind','pair')
  await expect(page.locator('#arm-joints input')).toHaveCount(14)
  await assertEnglish(page)
})

test('English simulator covers every mission, data panel, parameter filter and the experiment',async({page})=>{
  await open(page)
  await page.click('#sim-mode-open')
  for(let i=1;i<=10;i++){
    await page.selectOption('#sim-task',String(i))
    await assertEnglish(page)
    await expect(page.locator('#sim-name')).not.toHaveValue(/[\u3400-\u9fff]/)
  }
  await page.selectOption('#sim-task','0')
  await page.selectOption('#sim-kind','elements')
  await page.fill('#sim-elements1','0.99')
  await expect(page.locator('#sim-initial-note')).toContainText('elliptical orbit')
  await page.selectOption('#sim-kind','sample')
  await page.click('#sim-create')
  await expect(page.locator('#sim-mission')).toHaveText('Free flight')
  await page.click('#sim-step')
  await expect(page.locator('#sim-elapsed')).toContainText('00:00:01')
  const tabs=page.locator('#sim-sections button')
  for(const tab of await tabs.all()){
    await tab.click()
    await expect(tab).toHaveAttribute('aria-pressed','true')
    await assertEnglish(page)
  }
  await tabs.filter({hasText:'Layout'}).click()
  await page.click('#sim-find-parameter')
  await page.fill('#sim-param-search','solar array area')
  await expect(page.locator('#sim-key')).toHaveValue('solarArea')
  await page.fill('#sim-custom','132')
  await page.click('#sim-apply')
  await expect(page.locator('#sim-current-value')).toHaveText('132 m²')
  await tabs.filter({hasText:'Log'}).click()
  await page.fill('#sim-log-search','solar array')
  await expect(page.locator('#sim-events li')).toHaveCount(1)
  await page.click('#sim-events button')
  await expect(page.locator('#sim-custom')).toHaveValue('132')
  await page.click('#language-switch')
  await expect(tabs.filter({hasText:'构型'})).toHaveAttribute('aria-pressed','true')
  await page.click('#language-switch')
  await expect(page.locator('#sim-current-value')).toHaveText('132 m²')
  await tabs.filter({hasText:'Overview'}).click()
  await page.click('#sim-lab')
  await expect(page.locator('#lab-status')).toContainText('121 samples')
  await page.click('#lab-none')
  await page.click('#lab-run')
  await expect(page.locator('#lab-status')).toContainText('Numerical agreement')
  await assertEnglish(page)
  await page.click('#lab-close')
  await expect(page.locator('#sim-elapsed')).toHaveText('T+00:00:01')
})

test('English checkpoints restore in Chinese with the same mission state and time',async({browser,page,baseURL})=>{
  await open(page)
  await page.click('#sim-mode-open')
  await page.selectOption('#sim-task','5')
  await page.click('#sim-create')
  await page.click('#sim-step')
  await expect(page.locator('#sim-elapsed')).toHaveText('T+00:00:01')
  await page.locator('#sim-sections button').filter({hasText:'Log'}).click()
  const download=page.waitForEvent('download')
  await page.click('#sim-json')
  const file=await (await download).path()
  const data=JSON.parse(await readFile(file,'utf8'))
  expect(data.state.mission).toMatchObject({index:5,result:'进行中'})
  const zh=await browser.newPage({reducedMotion:'reduce'})
  try{
    await zh.goto(new URL('?quality=lite&lang=zh',baseURL).href)
    await zh.click('#sim-mode-open')
    await zh.locator('#sim-import-file').setInputFiles(file)
    await expect(zh.locator('#sim-mission')).toHaveText('能源管理')
    await expect(zh.locator('#sim-elapsed')).toHaveText('T+00:00:01')
    await expect(zh.locator('#sim-play-label')).toHaveText('运行')
  } finally { await zh.close() }
})

test('English touch layout keeps navigation and flight controls reachable in both orientations',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await open(page)
  async function reachable(selector:string) {
    await expect.poll(()=>page.evaluate(sel=>{
      const hidden:string[]=[]
      for(const button of document.querySelectorAll<HTMLElement>(sel)){
        if(!button.offsetWidth||getComputedStyle(button).visibility==='hidden'||button.matches(':disabled'))continue
        const r=button.getBoundingClientRect()
        if(!button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))hidden.push(button.id||button.textContent!)
      }
      if(document.body.scrollWidth>innerWidth)hidden.push('horizontal overflow '+document.body.scrollWidth+' > '+innerWidth+' at '+innerWidth+'×'+innerHeight)
      return hidden
    },selector)).toEqual([])
  }
  for(const [width,height] of [[320,660],[375,812],[568,320],[768,1024],[1080,775]]){
    await page.setViewportSize({width,height})
    await reachable('#app-header button,#enter,#quality,#module-select,#angle-open,#data-open,.scene-dock button')
  }
  // Wider platform fonts used to push the two rightmost tools off screen.
  await page.setViewportSize({width:320,height:660})
  const wide=await page.addStyleTag({content:'.craft-group button span{letter-spacing:1px;font-family:monospace}'})
  await reachable('.scene-dock button')
  await wide.evaluate(node=>node.remove())
  await page.click('#sim-mode-open')
  await page.click('#sim-create')
  await expect(page.locator('#sim-panel')).toBeVisible()
  for(const [width,height] of [[320,660],[390,844],[568,320],[844,390]]){
    await page.setViewportSize({width,height})
    await reachable('#app-header button,#sim-sections button,#sim-play,#sim-show,#sim-rate,#sim-step,#sim-back')
  }
})
