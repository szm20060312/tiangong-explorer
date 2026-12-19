import {test,expect,type Page} from '@playwright/test'
import {Matrix4,Vector3} from 'three'

const click=(page:Page,id:string)=>page.locator('#build-'+id).click()
const ok=async(page:Page,key:string)=>{
  await click(page,key)
  await click(page,'accept')
}
async function project(page:Page){
  const canvas=page.locator('#view')
  const {view,projection}=await canvas.evaluate(async c=>{
    for(let i=0;i<5;i++)await new Promise(requestAnimationFrame)
    const gl=(c as HTMLCanvasElement).getContext('webgl2')!
    const p=gl.getParameter(gl.CURRENT_PROGRAM)
    const m=(key:string)=>Array.from(gl.getUniform(p,gl.getUniformLocation(p,key)!) as Float32Array)
    return {view:m('viewMatrix'),projection:m('projectionMatrix')}
  })
  const box=(await canvas.boundingBox())!
  const matrix=new Matrix4().fromArray(projection).multiply(new Matrix4().fromArray(view))
  const eye=new Vector3().setFromMatrixPosition(new Matrix4().fromArray(view).invert())
  const screen=(x:number,y:number,z:number)=>{
    const ndc=new Vector3(x,y,z).applyMatrix4(matrix)
    return {x:box.x+box.width*(1+ndc.x)/2,y:box.y+box.height*(1-ndc.y)/2}
  }
  return {box,eye,screen}
}
test('点选问天舱壁识别外法线，移动、旋转、删除和恢复对接口',async({page})=>{
  await page.goto('./?quality=lite')
  await page.click('#build-mode')
  await click(page,'new')
  await page.selectOption('#build-kind','Wentian')
  await ok(page,'add')
  await page.locator('#build-ports summary').click()
  await click(page,'place')
  const {screen}=await project(page)
  const point=screen(-3.4,0,-2.08)
  await page.mouse.click(point.x,point.y)
  await expect(page.locator('#build-port-note')).toContainText('新接口')
  const position=page.locator('#build-local input')
  expect(Number(await position.nth(2).inputValue())).toBeLessThan(-2)
  const rotation=await position.evaluateAll(fields=>fields.slice(3).map(f=>(f as HTMLInputElement).valueAsNumber))
  expect(rotation.some(n=>Math.abs(n)>90)).toBe(true)
  await ok(page,'apply')
  await page.selectOption('#build-own','Wentian-1/custom1')
  await position.nth(0).fill('-3.2')
  await position.nth(5).fill('15')
  await ok(page,'apply')
  await expect(position.nth(0)).toHaveValue('-3.2')
  await expect(position.nth(5)).toHaveValue('15')
  await ok(page,'reset')
  await expect(page.locator('#build-own option')).toHaveCount(1)
  await position.nth(0).fill('0.2')
  await ok(page,'apply')
  await expect(page.locator('#build-port-note')).toContainText('舱外接口')
  await ok(page,'reset')
  await expect(position.nth(0)).toHaveValue('0')
  await expect(page.locator('#build-port-note')).toContainText('原有通道')
})
test('拖动自由方案的移动轴松开后预览，确认仅保存一次，撤销返回起点',async({page})=>{
  await page.goto('./?quality=lite')
  await page.click('#build-mode')
  await page.locator('#build-drag').waitFor()
  const {eye,screen}=await project(page)
  await click(page,'drag')
  const size=eye.length()*1.9*Math.tan(21*Math.PI/180)*.75/4
  const p=screen(size*.47,0,0)
  await page.mouse.move(p.x,p.y)
  await page.mouse.down()
  await page.mouse.move(p.x+52,p.y,{steps:8})
  await page.mouse.up()
  const x=page.locator('#build-pose input').first()
  await expect(x).not.toHaveValue('0')
  const preview=await x.inputValue()
  await expect(page.locator('#build-undo')).toBeDisabled()
  await expect(page.locator('#build-accept')).toBeVisible()
  await click(page,'accept')
  await expect(x).toHaveValue(preview)
  await expect(page.locator('#build-free')).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('#build-save-status')).toHaveText('已保存到本机')
  await click(page,'undo')
  await expect(x).toHaveValue('0')
  await expect(page.locator('#build-undo')).toBeDisabled()
})
