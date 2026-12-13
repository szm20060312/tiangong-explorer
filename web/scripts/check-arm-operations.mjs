// Run from web after a production build. ARM_PREVIEW_DIR may point to a separate build.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {preview} from 'vite'
import {Euler,Matrix4,Quaternion,Vector3} from 'three'
import {frames} from '../tests/support/simulation.ts'
import {missionLayout} from '../src/physics/tasks.ts'
import {addPart,readSave,resolveLayout,v3File} from '../src/workspace.ts'
import {matrix,pose} from '../src/layout.ts'
import {anchors,handhold} from '../src/arms/hardware.ts'
import {armCollision,forwardArm,rad} from '../src/arms/kinematics.ts'
import {obstacles} from '../src/clearance.ts'

const server=await preview({build:{outDir:process.env.ARM_PREVIEW_DIR||'dist'},
  preview:{host:'127.0.0.1',port:5217,strictPort:true}})
const errors=[],results={}
let browser
const pos=m=>new Vector3().setFromMatrixPosition(m)
const rot=m=>new Quaternion().setFromRotationMatrix(m)
function compare(actual,expected,maxDistance,maxAngle){
  const distance=pos(actual).distanceTo(pos(expected)),angle=rot(actual).angleTo(rot(expected))
  assert.ok(distance<=maxDistance&&angle<=maxAngle,JSON.stringify({distance,angle,maxDistance,maxAngle}))
  return {distance,angle}
}
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH})
  const page=await browser.newPage({viewport:{width:1230,height:935}})
  page.setDefaultTimeout(15000)
  page.on('pageerror',e=>errors.push(e.message))
  // Observe the camera that actually rendered the canvas and the free module's world transform.
  await page.addInitScript(()=>{
    const observer=new EventTarget()
    window.__THREE_DEVTOOLS__=observer
    observer.addEventListener('observe',({detail:scene})=>{
      if(!scene.isScene)return
      const original=scene.onBeforeRender
      scene.onBeforeRender=function(renderer,scene,camera,target){
        original.apply(this,arguments)
        if(renderer.domElement.id!=='view'||target)return
        window.armScene={camera:camera.matrixWorld.toArray()}
        scene.traverseVisible(o=>{
          if(o.userData.id==='Expansion-1')window.armScene.module=o.matrixWorld.toArray()
        })
      }
    })
  })
  const scene=async key=>new Matrix4().fromArray(await page.evaluate(k=>window.armScene[k],key))
  const arm=id=>page.locator('#arm-'+id)
  const click=id=>arm(id).click()
  const select=(id,value)=>arm(id).selectOption(value)
  const idle=()=>page.locator('#arm-panel:not(.moving)').waitFor({timeout:240000})
  async function run(id,expected){
    await click(id)
    await idle()
    assert.match(await arm('status').textContent(),expected)
  }
  async function open(layout){
    const count=await page.locator('#build-files option').count()
    const file=v3File({name:'机械臂验证',id:'sample',updatedAt:new Date().toISOString(),layout})
    await page.locator('#build-file').setInputFiles({name:'arm.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify(file))})
    await page.waitForSelector('#build-files option:nth-child('+(count+1)+')',{state:'attached'})
    await page.click('#build-robot')
    await select('speed','4')
  }
  async function save(){
    await click('close')
    if(!await page.locator('#build-library').evaluate(el=>el.open))await page.click('#build-library summary')
    const download=page.waitForEvent('download')
    await page.click('#build-export')
    const file=JSON.parse(await readFile(await (await download).path(),'utf8'))
    assert.equal(file.version,3)
    return readSave(file,frames).layout
  }
  await page.goto('http://127.0.0.1:5217/?quality=lite')
  await page.click('#build-mode')
  await page.click('#build-dismiss')
  const core=missionLayout(7,frames)
  const bases=anchors(core,resolveLayout(core,frames))
  const joints=arm('joints').locator('input')
  const angles=()=>joints.evaluateAll(rows=>rows.map(row=>row.valueAsNumber))

  // Grip an independent expansion module, test a blocked joint, then translate and rotate its handhold.
  const start=new Matrix4().makeRotationY(-Math.PI/2).setPosition(-6,-8,-6)
  const assembly=addPart(core,'Expansion',pose(start)),part=assembly.instances.at(-1)
  await open(assembly)
  await select('target',part.id)
  await run('grip',/已抓取舱段.*释放/)
  assert.match(await arm('load').textContent(),/扩展舱/)
  assert.ok(await arm('transfer').isDisabled()&&await arm('release').isEnabled())
  const held=await scene('module'),handle=handhold(part)
  const lift=pos(held.clone().multiply(handle)).distanceTo(pos(start.clone().multiply(handle)))
  assert.ok(Math.abs(lift-.52)<.002)
  const before=await angles()
  await joints.nth(4).fill('130')
  await idle()
  const blocked=await arm('status').textContent()
  assert.match(blocked,/连杆 4.*扩展舱.*相交/)
  assert.deepEqual(await angles(),before)
  compare(await scene('module'),held,1e-7,1e-7)
  await page.getByText('末端位姿 · 基座坐标').click()
  await click('fill')
  const fields=arm('pose').locator('input')
  const command=await fields.evaluateAll(values=>values.map(f=>f.valueAsNumber))
  const target=([x,y,z,a,b,c])=>bases[0].frame.clone()
    .multiply(new Matrix4().makeRotationFromEuler(new Euler(a*rad,b*rad,c*rad)).setPosition(x,y,z))
  const initial=target(command)
  command[0]+=.3
  command[5]+=5
  for(const i of [0,5])await fields.nth(i).fill(String(command[i]))
  await run('go',/动作完成/)
  const goal=target(command),moved=await scene('module')
  const tracking=compare(moved,goal.clone().multiply(initial.invert()).multiply(held),.003,.0011)
  await run('release',/已释放.*扩展舱/)
  assert.match(await arm('load').textContent(),/末端空闲/)
  const saved=await save()
  assert.equal(saved.arm.grip,undefined)
  assert.deepEqual(saved.roots.Tianhe,core.roots.Tianhe)
  compare(matrix(saved.roots[part.id]),moved,1e-7,1e-7)
  const frame=forwardArm('large',bases[0].frame,saved.arm.angles)
  const endpoint=compare(frame.tip,goal,.001,.001)
  const world=resolveLayout(saved,frames)
  assert.equal(armCollision('large',frame,saved.instances.flatMap(i=>obstacles(i,world.get(i.id)))),undefined)
  await page.reload()
  await page.click('#build-mode')
  await page.waitForFunction(()=>window.armScene?.module)
  compare(await scene('module'),moved,1e-7,1e-7)
  results.assembly={lift,blocked,tracking,endpoint,restored:saved.roots[part.id]}

  // Save a joint pose, halt a slow motion mid-stroke, restore, and stow.
  await open(core)
  const home=await angles()
  assert.equal(home.length,7)
  await joints.first().fill('6')
  await idle()
  const memorized=await angles()
  assert.deepEqual(memorized,[6,...home.slice(1)])
  await click('save')
  await select('speed','.25')
  await joints.first().fill('36')
  const output=arm('joints').locator('label span').first()
  // Capture both readings on one rendered frame. A second DOM query can
  // otherwise sample a different frame (including the just-updated input).
  const moving=await (await page.waitForFunction(()=>{
    const text=document.querySelector('#arm-joints label span').textContent
    const angle=parseFloat(text),speed=Number(text.match(/· ([\d.]+)°\/s/)?.[1])
    return angle>6.2&&angle<36&&speed>0&&text
  })).jsonValue()
  assert.ok(Number(moving.match(/· ([\d.]+)°\/s/)?.[1])>0)
  await run('stop',/已停止/)
  const stopped=await angles()
  assert.ok(stopped[0]>6&&stopped[0]<36)
  assert.match(await output.textContent(),/· 0\.0°\/s/)
  await select('speed','4')
  await run('restore',/动作完成/)
  assert.deepEqual(await angles(),memorized)
  await run('home',/动作完成/)
  assert.deepEqual(await angles(),home)
  await page.getByText('末端位姿 · 基座坐标').click()
  await fields.first().fill('100')
  await run('go',/不可达/)
  assert.deepEqual(await angles(),home)
  results.manual={moving,stopped:stopped[0],restored:memorized[0],home}

  // The second base must lie in front of the wrist camera at the inspection stand-off.
  await select('target',bases[1].key)
  await run('inspect',/巡检完成.*基座 2/)
  assert.equal(await arm('camera').getAttribute('aria-pressed'),'true')
  const camera=await scene('camera'),relative=pos(bases[1].frame).applyMatrix4(camera.clone().invert())
  assert.ok(Math.abs(relative.z+1.43)<.002&&Math.abs(relative.x)<.37&&Math.abs(relative.y)<.002)
  await click('camera')
  assert.equal(await arm('camera').getAttribute('aria-pressed'),'false')
  await run('step',/新基座锁定/)
  const switched=(await save()).arm
  assert.equal(switched.base,bases[1].key)
  assert.equal(switched.reverse,true)
  results.inspection={camera:pos(camera).toArray(),target:relative.toArray(),newBase:switched.base}

  await open(core)
  await run('exchange',/设备更换完成/)
  const replaced=(await save()).arm
  assert.deepEqual(replaced.stations,{cargo:'airlock',old:'return',spare:'service'})
  assert.equal(replaced.grip,undefined)
  results.exchange=replaced.stations

  // Docking after leaving an active grip must not leave an unreachable handhold in the saved arm state.
  await open(assembly)
  await select('target',part.id)
  await run('grip',/已抓取舱段.*释放/)
  const gripping=await save()
  assert.equal(gripping.arm.grip.id,part.id)
  await page.click('#build-robot')
  assert.match(await arm('load').textContent(),/抓取中.*扩展舱/)
  compare(await scene('module'),matrix(gripping.roots[part.id]),1e-7,1e-7)
  await click('close')
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.selectOption('#build-item',part.id)
  await page.selectOption('#build-own',part.id+'/dock')
  await page.selectOption('#build-target','Tianhe/aft')
  await page.click('#build-join')
  await page.click('#build-accept')
  assert.match(await page.locator('#build-own option:checked').textContent(),/天和核心舱占用/)
  await page.click('#build-robot')
  await arm('panel').waitFor()
  assert.match(await arm('load').textContent(),/末端空闲/)
  assert.equal(await arm('target').locator('option[value="Expansion-1"]').count(),0)
  const docked=await save()
  assert.equal(docked.arm.grip,undefined)
  assert.deepEqual(docked.links,[{host:'Tianhe/aft',guest:part.id+'/dock',twistDeg:0}])
  assert.deepEqual(docked.roots.Tianhe,core.roots.Tianhe)
  results.docked=docked.links

  // A saved grip cannot undo a later independent edit of the free module.
  const edited=structuredClone(gripping)
  edited.roots[part.id].translation[0]-=.25
  await open(edited)
  assert.match(await arm('load').textContent(),/末端空闲/)
  const reopened=await save()
  assert.equal(reopened.arm.grip,undefined)
  assert.deepEqual(reopened.roots[part.id],edited.roots[part.id])
  results.reopened=reopened.roots[part.id].translation
  assert.deepEqual(errors,[])
  console.log(JSON.stringify({browser:browser.version(),...results,errors},null,2))
}finally{
  await browser?.close()
  await server.close()
}
