import {test,expect} from '@playwright/test'
import {describe,events,shipName,timeline} from '../../src/missions.ts'
import {portNames,type Port} from '../../src/layout.ts'

const path='tiangong/history.html'
test('无脚本的历史资料保留逐站时间、原文、端口依据、构型和回放入口',async({browser,baseURL})=>{
  const context=await browser.newContext({javaScriptEnabled:false})
  try{
    const page=await context.newPage()
    const url=new URL(path,baseURL!)
    await page.goto(url.href)
    await expect(page.locator('#search')).toBeHidden()
    await expect(page.locator('header .back')).toHaveAttribute('href','../?lang=zh')
    await expect(page.locator('footer a[href="./README.txt"]')).toBeVisible()
    const records=await page.locator('article').evaluateAll(nodes=>nodes.map(row=>({
      id:row.id,time:row.querySelector('time')!.dateTime,displayed:row.querySelector('time')!.textContent,
      title:row.querySelector('.event-name')!.textContent,source:row.querySelector('.origin')!.getAttribute('href'),
      note:row.querySelector('.note')?.firstChild?.textContent??null,
      port:row.querySelector('.supplement')?.getAttribute('href')??null,
      layout:[...row.querySelectorAll('.vessel')].map(node=>node.textContent).join(''),
      replay:row.querySelector('.replay')!.getAttribute('href')
    })))
    expect(records).toEqual(timeline().map(({event,layout},i)=>({
      id:'event-'+i,time:event.time,displayed:event.time.slice(0,16).replace('T',' '),title:describe(event),source:event.src,
      note:event.note??null,port:event.portSource??null,
      layout:['天和核心舱',...layout.links.map(l=>shipName(l.guest.split('/')[0])+'（'+portNames[l.host as Port]+'）')].join('、'),
      replay:'../?lang=zh&event='+i
    })))
    await page.locator('nav a[href="#y2024"]').click()
    await expect(page).toHaveURL(url.href+'#y2024')
    await expect(page.locator('#y2024')).toBeInViewport()
  }finally{await context.close()}
})

test('历史资料可定位事件，年份和搜索可组合，清空后恢复全部，不发出外部请求',async({page})=>{
  const errors:string[]=[],external:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',request=>{
    if(request.resourceType()!=='document'&&!request.url().startsWith('data:'))external.push(request.url())
  })
  await page.setViewportSize({width:360,height:740})
  await page.goto('./'+path+'#event-29')
  const records=page.locator('article:visible'),query=page.getByRole('searchbox',{name:'搜索历史事件'})
  await expect(page.locator('#event-29')).toBeInViewport({ratio:.95})
  const target=await page.locator('#event-29').boundingBox(),bar=await page.locator('#filters').boundingBox()
  expect(target!.y).toBeGreaterThanOrEqual(bar!.y+bar!.height)
  expect(await page.evaluate(()=>document.body.scrollWidth)).toBeLessThanOrEqual(360)
  await page.locator('[data-year="2022"]').click()
  await expect(records).toHaveCount(events.filter(e=>e.time.startsWith('2022-')).length)
  await query.fill('2022/11/3')
  await expect(records).toHaveCount(1)
  await expect(records.locator('.event-name')).toHaveText('梦天实验舱转至梦天侧停泊口')
  await query.fill('转位')
  await expect(records).toHaveCount(events.filter(e=>e.time.startsWith('2022-')&&(e.kind==='transfer'||e.note?.includes('转位'))).length)
  await query.fill('神舟 24号')
  await expect(page.locator('#empty')).toBeVisible()
  await page.locator('[data-year="2026"]').click()
  await expect(records).toHaveCount(1)
  await expect(records.locator('.replay')).toHaveAttribute('href','../?lang=zh&event=51')
  await query.fill('梦天')
  await expect(records).toHaveCount(0)
  await page.check('#layout-search')
  await expect(records).toHaveCount(events.filter(e=>e.time.startsWith('2026-')).length)
  await page.reload()
  await expect(query).toHaveValue('梦天')
  await expect(page.locator('#layout-search')).toBeChecked()
  await expect(page.locator('[data-year="2026"]')).toHaveAttribute('aria-current','true')
  await page.click('#reset')
  await expect(records).toHaveCount(events.length)
  await query.fill('sz-24')
  await expect(records).toHaveCount(1)
  await expect(records.locator('.event-name')).toContainText('神舟二十四号')
  expect(errors).toEqual([])
  expect(external).toEqual([])
})
