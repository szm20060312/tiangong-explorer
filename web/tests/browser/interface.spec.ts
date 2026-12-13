import {test,expect,type Page} from '@playwright/test'
async function frame(page:Page){
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
}
test.beforeEach(async({page})=>{
  page.on('pageerror',e=>{throw e})
  await page.goto('./?quality=lite')
  await expect(page.locator('#enter')).toBeEnabled()
})
test('舱段标注可开关、选择和直接入舱，装配面板内也能更换操作对象',async({page})=>{
  await expect(page.locator('#module-names button:visible')).toHaveCount(3)
  await page.click('#label-toggle')
  await expect(page.locator('#module-names')).toBeHidden()
  await page.click('#label-toggle')
  await page.getByRole('button',{name:'选择问天实验舱'}).click()
  await expect(page.locator('#module-select')).toHaveValue('Wentian')
  await page.click('#enter-selected')
  await expect(page.locator('#room-name')).toContainText('问天实验舱')
  await page.click('#exit')
  await page.click('#tools')
  await page.selectOption('#assembly-item','Mengtian')
  await expect(page.locator('#module-select')).toHaveValue('Mengtian')
  await expect(page.locator('#assembly-title')).toContainText('梦天')
  await page.click('#assembly-close')
  await expect(page.locator('#tools')).toHaveAttribute('aria-expanded','false')
})
test('键盘打开帮助和退出，历史年份与舱船列表控制同一个选择状态',async({page})=>{
  await page.keyboard.press('?')
  await expect(page.locator('#help-panel')).toBeVisible()
  await expect(page.locator('#help-close')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('#help-panel')).toBeHidden()
  await page.click('#history-mode')
  await page.locator('#time-years button').filter({hasText:'2025'}).click()
  await expect(page.locator('#time-date')).toContainText('2025-04-24')
  await page.locator('#time-list button[value="Wentian"]').click()
  await expect(page.locator('#time-item')).toHaveValue('Wentian')
  await page.click('#panorama-mode')
  await expect(page.locator('#panorama-mode')).toHaveAttribute('aria-pressed','true')
})
test('环境入口显示地球和站点轨迹，收起后可以直接返回近景',async({page})=>{
  await page.click('#orbit-open')
  await expect(page.locator('#sky-camera')).toHaveValue('globe')
  await expect(page.locator('#viewport')).toHaveClass(/orbital-view/)
  await page.click('#sky-close')
  await page.click('#camera-home')
  await expect(page.locator('#viewport')).not.toHaveClass(/orbital-view/)
  await page.click('#orbit-open');await page.uncheck('#sky-enabled')
  await page.uncheck('#sky-backdrop')
  await expect(page.locator('#view')).toHaveCSS('background-image','none')
  await page.check('#sky-backdrop');await page.click('#sky-close')
  await expect(page.locator('#view')).not.toHaveCSS('background-image','none')
})
test('历史资料中的事件链接可直达对应构型并以当前节点开始模拟',async({page})=>{
  await page.goto('./?quality=lite&event=51')
  await expect(page.locator('#time-list li')).toHaveCount(6)
  await expect(page.locator('#time-index')).toHaveAttribute('href',/history\.html#event-51$/)
  await page.click('#sim-mode-open')
  await expect(page.locator('#sim-origin')).toHaveValue('history')
  await expect(page.locator('#sim-history')).toHaveValue('51')
  await expect(page.locator('#sim-structure')).toContainText('舱船 6')
  await page.click('#sim-create')
  await expect(page.locator('#sim-module option')).toHaveCount(6)
  await page.click('#panorama-mode')
  expect(new URL(page.url()).searchParams.has('event')).toBe(false)
  expect(new URL(page.url()).searchParams.get('quality')).toBe('lite')
  await page.goto('./?event=999')
  await expect(page.locator('#panorama-mode')).toHaveAttribute('aria-pressed','true')
})
test('放大字号和不同视口下的主导航、底部工具和镜头按钮仍可点击',async({page})=>{
  for(const [width,height,font] of [[320,660,16],[375,812,32],[640,320,16],[768,960,16],[1080,775,16],[1366,800,16]]){
    await page.setViewportSize({width,height})
    await page.evaluate(size=>document.documentElement.style.fontSize=size+'px',font)
    await frame(page)
    const checks=await page.evaluate(()=>{
      const controls=document.querySelectorAll<HTMLElement>('#app-header button,#camera-tools button,.scene-dock button,#module-select,#enter')
      const problems:string[]=[]
      for(const b of controls){
        if(b.offsetWidth===0||b.matches(':disabled'))continue
        const {x,y,width,height}=b.getBoundingClientRect()
        if(!b.contains(document.elementFromPoint(x+width/2,y+height/2)))problems.push(b.id||b.textContent||'button')
      }
      return {problems,width:document.body.scrollWidth}
    })
    expect(checks,{message:width+'×'+height+' @ '+font}).toEqual({problems:[],width})
  }
})
