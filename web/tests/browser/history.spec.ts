import {test,expect} from '@playwright/test'
import {softwareCI} from '../support/renderer.ts'
import {describe,events,timeline} from '../../src/missions'
import {portNames,type Port} from '../../src/layout'

test('逐站跳转全部历史节点，对照在站舱船及来源，末站可以复制到建造模式',async({page})=>{
  test.setTimeout(process.env.CI?600000:120000)
  const errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto('./')
  await page.locator('#history-mode').click()
  const chapters=timeline()
  for(const [i,{event,layout}] of chapters.entries()){
    await page.locator('#time-event').selectOption(String(i))
    await expect(page.locator('#time-phase')).toContainText(describe(event))
    await expect(page.locator('#time-source')).toHaveAttribute('href',event.src)
    await expect(page.locator('#time-list li')).toHaveText(layout.instances.map(part=>{
      const link=layout.links.find(l=>l.guest===part.id+'/dock')
      return part.name+(link?portNames[link.host as Port]:'中心舱段')
    }))
  }
  await page.locator('#time-copy').click()
  await expect(page.locator('#build-item option')).toHaveCount(6)
  await page.locator('#build-item').selectOption('SZ24')
  await expect(page.locator('#build-own option:checked')).toContainText('天和核心舱占用')
  await page.locator('#history-mode').click()
  await expect(page.locator('#time-title')).toContainText('神舟二十四号')
  expect(errors).toEqual([])
})

test('连续回放经过换口、两舱转位和来访船轮换，支持暂停、倍率、跳过和时间轴',async({page})=>{
  test.setTimeout(softwareCI?65*60_000:150000)
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window),start=performance.now()
    window.requestAnimationFrame=fn=>request(t=>fn(start+18*(t-start)))
  })
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  // The preceding test checks all 52 HD layouts. On software renderers
  // exercise the complete timeline with the Lite meshes.
  await page.goto(softwareCI?'./?quality=lite':'./')
  await page.locator('#history-mode').click()
  await expect(page.locator('#time-title')).toContainText('天和核心舱')
  await page.locator('#time-speed').selectOption('.5')
  const play=page.locator('#time-play')
  await play.click()
  await play.click()
  await expect(play).toHaveText('继续')
  await page.locator('#time-skip').click()
  await expect(page.locator('#time-phase')).toContainText('天舟二号')
  await page.locator('#time-first').click()
  await page.locator('#time-speed').selectOption('4')
  const results=await page.evaluateHandle(()=>{
    const log:string[]=[]
    const output=document.querySelector('#time-phase')!
    new MutationObserver(()=>log.push(output.textContent!)).observe(output,{childList:true})
    return log
  })
  await play.click()
  await expect(play).toHaveText('重新播放',{timeout:softwareCI?60*60_000:120000})
  const values=await results.jsonValue()
  for(const event of events.slice(1))expect(values.some(v=>v.startsWith(describe(event)+' · ')),describe(event)).toBe(true)
  await expect(page.locator('#time-list li')).toHaveCount(6)
  await page.locator('#time-range').press('Home')
  await expect(page.locator('#time-list li')).toHaveCount(1)
  await page.locator('#time-year').selectOption('2025')
  await expect(page.locator('#time-date')).toContainText('2025-04-24')
  await page.locator('#time-mission').selectOption('TZ5')
  await expect(page.locator('#time-event option')).toHaveCount(4)
  expect(errors).toEqual([])
})
