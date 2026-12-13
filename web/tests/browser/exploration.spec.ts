import {test,expect,type Page} from '@playwright/test'
// Count the movement time actually integrated by the viewer. A slow
// software renderer may present fewer frames and discard stalled wall time.
async function movementTime(page:Page,ms:number){
  await page.evaluate(async remaining=>{
    const next=()=>new Promise<number>(resolve=>requestAnimationFrame(resolve))
    let last=await next()
    while(remaining>0){
      const now=await next()
      remaining-=Math.min(150,Math.max(0,now-last))
      last=now
    }
  },ms)
}
async function press(page:Page,key:string,ms:number){
  await page.locator('#view').focus()
  await page.keyboard.down(key)
  try{await movementTime(page,ms)}finally{await page.keyboard.up(key)}
}
test('舱内推离保留惯性，扶手固定和主动制动可用，设备和水瓶能操作',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('./?quality=lite')
  await page.click('#build-mode');await page.click('#build-enter')
  await page.click('#cabin-drive summary')
  await expect(page.locator('#cabin-mode')).toHaveValue('assist')
  await page.locator('#view').focus()
  await page.keyboard.down('KeyD');await page.keyboard.down('KeyE');await movementTime(page,900)
  await page.keyboard.up('KeyD');await page.keyboard.up('KeyE')
  await page.click('#cabin-grip')
  await expect(page.locator('#cabin-grip')).toHaveAttribute('aria-pressed','true')
  await page.click('#cabin-push')
  await expect(page.locator('#cabin-mode')).toHaveValue('inertia')
  await expect(page.locator('#cabin-speed')).toHaveText('0.75 m/s')
  await movementTime(page,180)
  await expect(page.locator('#cabin-speed')).toHaveText('0.75 m/s')
  await press(page,'KeyZ',110)
  await page.click('#cabin-stop');await expect(page.locator('#cabin-speed')).toHaveText('0.00 m/s')
  await press(page,'KeyW',300)
  await expect(page.locator('#cabin-speed')).not.toHaveText('0.00 m/s')
  await press(page,'Space',1000)
  await expect(page.locator('#cabin-speed')).toHaveText('0.00 m/s')
  await page.click('#cabin-tools summary')
  await page.selectOption('#cabin-device','heater')
  await page.click('#cabin-toggle');await expect(page.locator('#cabin-toggle')).toHaveAttribute('aria-pressed','true')
  await page.click('#cabin-find');await page.click('#cabin-take')
  await expect(page.locator('#cabin-object')).toHaveText('已拿起水瓶')
  await page.click('#cabin-drop');await expect(page.locator('#cabin-object')).toHaveText('水瓶漂浮中')
  await page.click('#cabin-fix');await expect(page.locator('#cabin-object')).toHaveText('水瓶已固定')
  await page.click('#exit');await page.click('#build-enter')
  await page.selectOption('#cabin-device','heater')
  await expect(page.locator('#cabin-toggle')).toHaveAttribute('aria-pressed','true')
  await page.click('#cabin-window')
  await expect(page.locator('#room-panel')).toHaveClass(/collapsed/)
  expect(errors).toEqual([])
})
test('大小臂级联完成真实场景中的梦天载荷转移，退出后保存安装位置',async({page})=>{
  test.slow()
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('./?quality=lite')
  await page.click('#build-mode');await page.click('#build-dismiss')
  await page.click('#build-robot');await page.selectOption('#arm-speed','4')
  await page.selectOption('#arm-kind','small');await expect(page.locator('#arm-joints input')).toHaveCount(7)
  await page.selectOption('#arm-kind','pair');await expect(page.locator('#arm-joints input')).toHaveCount(14)
  await page.click('#arm-save');await page.click('#arm-camera');await page.click('#arm-camera')
  await page.selectOption('#arm-target','cargo');await page.click('#arm-grip')
  await expect(page.locator('#arm-status')).toContainText('可选择目标安装座',{timeout:process.env.CI?300000:120000})
  await expect(page.locator('#arm-load')).toContainText('抓取中')
  await page.selectOption('#arm-target','outside');await page.click('#arm-transfer')
  await expect(page.locator('#arm-status')).toContainText('安装完成',{timeout:process.env.CI?300000:120000})
  await expect(page.locator('#arm-load')).toContainText('末端空闲')
  await page.click('#arm-close');await page.click('#build-library summary')
  const download=page.waitForEvent('download')
  await page.click('#build-export')
  const file=await (await download).createReadStream()
  let text=''
  for await(const chunk of file)text+=chunk.toString()
  const arm=JSON.parse(text).layout.arm
  expect(arm.stations.cargo).toBe('outside')
  expect(arm.angles).toHaveLength(14)
  expect(errors).toEqual([])
})
