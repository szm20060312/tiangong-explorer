import {test,expect} from '@playwright/test'

test('20 轮预设切换及 5 轮进出舱后的资源计数稳定',async({page})=>{
  test.setTimeout(90000)
  await page.goto('./?benchmark=1')
  const visit=async()=>{
    await page.locator('#enter').click()
    await expect(page.locator('#room-walk')).toBeVisible()
    for(const id of ['door-own','door-peer']){
      const door=page.locator('#'+id)
      if(await door.getAttribute('aria-pressed')!=='true')await door.click()
    }
    await page.locator('#cross').click()
    await page.locator('#exit').click()
    await expect(page.locator('#room-panel')).toBeHidden()
  }
  const count=async()=>{
    await page.getByRole('button',{name:'记录资源计数'}).click()
    return JSON.parse(await page.locator('#resource-count').innerText())
  }
  await visit()
  const before=await count()
  for(let i=0;i<20;i++)
    for(const key of ['inline','elbow','tee'])await page.locator('[data-preset][value='+key+']').click()
  for(let i=0;i<5;i++)await visit()
  expect(await count()).toEqual(before)
})
