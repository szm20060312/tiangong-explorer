// Inspect the production scene through the same Three.js observer used by
// the cabin checks. All changes to the clock and camera use visible controls.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {writeFile,mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'
import {preview} from 'vite'
const revision=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()
const server=await preview({preview:{host:'127.0.0.1',port:5219,strictPort:true}})
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH})
try{
  const page=await browser.newPage({viewport:{width:1366,height:850}})
  const errors=[],files=new Set()
  page.on('request',r=>{
    const p=new URL(r.url()).pathname
    if(p.startsWith('/orbit/'))files.add(p.split('/').pop())
  })
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(()=>{
    const devtools=new EventTarget(),scenes=[]
    devtools.addEventListener('observe',e=>{
      if(!e.detail.isScene)return
      const scene=e.detail
      scenes.push(scene)
      const prior=scene.onAfterRender
      scene.onAfterRender=function(renderer,_,camera){
        prior.apply(this,arguments)
        if(!scene.children.some(c=>c.isDirectionalLight))window.lastCamera=camera.quaternion.toArray()
        else if(scene.children.some(c=>c.isHemisphereLight))window.shadows=renderer.shadowMap.enabled
      }
    })
    window.__THREE_DEVTOOLS__=devtools
    window.skySnapshot=()=>{
      const reading={shadows:window.shadows,camera:window.lastCamera}
      for(const s of scenes)s.traverse(node=>{
        if(node.isPoints&&node.geometry.attributes.tint){
          reading.stars=node.geometry.attributes.position.count
          reading.starLayer=node.parent.visible
        }
        if(node.parent===s&&s.getObjectByName('Station')){
          if(node.isDirectionalLight)reading.direct=node.intensity
          if(node.isHemisphereLight)reading.ambient=node.intensity
        }
        if(node.isLine&&node.geometry.attributes.color)reading.samples=node.geometry.attributes.position.count
        const u=node.material?.uniforms
        if(u?.albedo&&u?.city&&node.scale.y<1){
          reading.earth=node.parent.visible
          reading.air=u.air.value
          reading.axes=node.parent.quaternion.toArray()
          reading.polarRatio=node.scale.y
          reading.texture=u.albedo.value.image.width
          reading.night=u.city.value.image.width
          reading.clouds=u.clouds.value.image.width
        }
      })
      return reading
    }
  })
  const capture=async()=>page.evaluate(async()=>{
    for(let i=0;i<4;i++)await new Promise(requestAnimationFrame)
    return window.skySnapshot()
  })
  const select=camera=>page.selectOption('#sky-camera',camera)
  const check=(id,on)=>page.locator('#sky-'+id).setChecked(on)
  const epoch=async time=>{
    await page.fill('#sky-epoch','2026-11-25T'+time)
    await page.locator('#sky-epoch').press('Tab')
    await page.waitForFunction(s=>document.querySelector('#sky-time').textContent.includes(s),time)
    return capture()
  }
  await page.goto('http://127.0.0.1:5219/?quality=lite')
  await page.waitForSelector('#enter:enabled')
  const firstFiles=[...files]
  assert.ok(firstFiles.every(f=>f==='overview.webp'))
  await page.click('#orbit-open')
  await page.waitForFunction(()=>window.skySnapshot().stars===6681&&window.skySnapshot().samples===301)
  const globe=await capture()
  assert.ok(globe.earth&&globe.air===1&&globe.starLayer)
  assert.ok(Math.abs(globe.polarRatio-(1-1/298.257223563))<1e-12)
  assert.equal(globe.texture,2048);assert.equal(globe.night,2048);assert.equal(globe.clouds,2048)
  await select('plane')
  const plane=await capture()
  assert.notDeepEqual(plane.camera,globe.camera)
  await check('past',false)
  await page.waitForFunction(()=>window.skySnapshot().samples===151)
  const upcoming=await capture()
  await check('future',false);await check('past',true)
  await page.waitForFunction(()=>window.skySnapshot().samples===151)
  const previous=await capture()
  await check('air',false);await check('stars',false);await check('earth',false)
  const hidden=await capture()
  assert.equal(hidden.earth,false);assert.equal(hidden.air,0);assert.equal(hidden.starLayer,false)
  for(const id of ['air','stars','earth','future'])await check(id,true)
  await select('station')
  const eclipse=await epoch('04:21:50')
  const partial=await epoch('04:22:00')
  const full=await epoch('04:22:10')
  assert.ok(eclipse.direct===0&&partial.direct>0&&partial.direct<full.direct)
  assert.ok(full.ambient>eclipse.ambient&&full.shadows&&!eclipse.shadows)
  assert.notDeepEqual(full.axes,eclipse.axes)
  await page.click('#sky-step')
  await page.waitForFunction(()=>document.querySelector('#sky-time').textContent.includes('04:22:11'))
  await check('shadow',false)
  assert.equal((await capture()).shadows,false)
  await page.click('#sky-close')
  await page.selectOption('#quality','high')
  await page.waitForFunction(()=>window.skySnapshot().texture===8192)
  const detail=await capture()
  assert.equal(detail.night,8192)
  await page.click('#orbit-open')
  await select('globe')
  await page.waitForFunction(()=>window.skySnapshot().texture===2048)
  assert.deepEqual(errors,[])
  await mkdir('../docs/qa/v3.0',{recursive:true})
  const report={revision,browser:browser.version(),date:new Date().toISOString(),firstFiles,files:[...files],globe,
    plane:plane.camera,previous:previous.samples,upcoming:upcoming.samples,hidden,eclipse,partial,full,detail,errors}
  await writeFile('../docs/qa/v3.0/sky-'+revision+'.json',JSON.stringify(report,null,2)+'\n')
  console.log('stars',globe.stars,'track',globe.samples,'direct light',eclipse.direct,partial.direct,full.direct,'detail',detail.texture)
}finally{await browser.close();await server.close()}
