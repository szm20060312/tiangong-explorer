import * as i18n from './i18n/ui.ts'
import * as THREE from 'three'
import './station-panel.css'
import './interface.css'
import {drawIcons,overviewStatus,workspaceUI} from './interface'
import {annotations} from './observation/annotations'
import {previewControls} from './observation/preview'
import {plans} from './saves'
import {fromV1} from './workspace'
import {workspaceModes,navigationRequests,type WorkspaceMode} from './shell/modes'
import {previewOrigin,planOrigin,type SimulationOrigin} from './simulation/origin'
import {createScene} from './shell/scene'
import {loadStationModels} from './shell/station'
import {observation} from './observation/controller'

import { bindModuleSelection } from './selection'
import { assemblyEditor } from './assembly'
import { setupBenchmark } from './benchmark'
import { installHatches } from './hatches'
import { interiorViewer } from './interior'
import {moduleIds,solve,type Layout,type ModuleId} from './layout'
import { transitionPlayer } from './player'
import { exteriorCamera } from './exterior-camera'

import { guideFit, setGuideFit } from './docking-guides'
import './i18n/layout.css'

const status = document.querySelector<HTMLElement>('#status')!
const canvas = document.querySelector<HTMLCanvasElement>('#view')!

async function start() {
  await i18n.initializeLanguage()
  workspaceUI()
  const display=createScene(canvas)
  const {scene,camera,controls,renderer,ambient,sun,invalidateExterior,resetExteriorView}=display
  const {assets,groups,frames,station,contacts,basePresets,loadCraft,quality}=await loadStationModels(display,status)

  let displayedLayout:Layout
  let locked=false
  function renderLayout(layout:Layout) {
    invalidateExterior()
    const transforms=solve(layout,frames)
    for (const name of moduleIds) {
      const group = groups[name]
      const transform=transforms.get(name)
      group.visible=Boolean(transform)
      transform?.decompose(group.position,group.quaternion,group.scale)
      setGuideFit(group,guideFit(layout,name))
    }
    contacts.settle(layout)
    displayedLayout=layout
    inspection.updateLayout()
    preview.changed()
    interior.layout(layout)
    selection.updateConnections(layout.links)
    moduleMenu.disabled=locked
  }
  const editor=assemblyEditor(station,groups,frames,controls,canvas,renderLayout,invalidateExterior)
  const interior=interiorViewer(canvas,assets,frames,(inside,resetView)=>{
    if(inside)instruments.close()
    document.querySelector('main')!.classList.toggle('inside',inside)
    invalidateExterior()
    renderer.toneMapping = inside ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping
    controls.enabled=!inside
    navigation.inside(inside)
    editor.inside(inside)
    const tools=document.querySelector<HTMLButtonElement>('#tools')!
    if(inside && tools.getAttribute('aria-expanded')==='true')tools.click()
    if(resetView){
      inspection.clear()
      resetExteriorView()
    }
  })
  const enterButton=document.querySelector<HTMLButtonElement>('#enter')!
  const cancelAutoSelection=()=>preview.cancelSelection()
  enterButton.disabled=false
  enterButton.addEventListener('click',cancelAutoSelection)
  const inspection=installHatches(groups,frames,controls,active=>{
    editor.inspect(active)
    if(active)navigation.inspect()
    else navigation.cut()
  },resetExteriorView)
  const selection=bindModuleSelection(canvas,camera,groups,id=>{
    editor.select(id)
    instruments.select(displayedLayout,id)
  },()=>station.visible && !locked && !interior.active() && editor.pickingEnabled(),cancelAutoSelection)
  const moduleMenu=document.querySelector<HTMLSelectElement>('#module-select')!
  document.getElementById('enter-selected')!.onclick=()=>{
    const id=moduleMenu.value
    if(!locked&&(id==='Wentian'||id==='Mengtian')){
      cancelAutoSelection();navigation.release();sky?.follow()
      void interior.enter(id)
    }
  }
  const tools=document.querySelector<HTMLButtonElement>('#tools')!
  const modes=workspaceModes(),requests=navigationRequests()
  const {home:panorama,history:historyMode,build:buildMode,simulation:simMode}=modes.buttons
  let simulation:ReturnType<typeof import('./simulation/controller').simulation>|undefined
  const copyLayout=document.querySelector<HTMLButtonElement>('#copy-layout')!
  let savedSelection:ModuleId|null=null
  const player=transitionPlayer({
    station,groups,camera,controls,frames,canvas,contacts,
    load:loadCraft,current:()=>displayedLayout,invalidate:invalidateExterior,
    commit(target){
      if(typeof target==='string')editor.show(target)
      else preview.commit(target)
    },
    lock(active,craftPlayback){
      locked=active
      if(active){
        requests.cancel()
        instruments.close()
        if(!craftPlayback){
          interior.returnOutside()
          inspection.finish()
        }
        savedSelection=moduleMenu.value as ModuleId || null
        if(!craftPlayback)selection.select(null)
        editor.suspend()
      }else selection.select(savedSelection)
      editor.inside(active)
      for(const button of [tools,enterButton,moduleMenu,panorama,historyMode,buildMode,simMode,copyLayout])button.disabled=active
      preview.sync(!active)
      document.querySelector('main')!.classList.toggle('playing',active)
      navigation.cut()
    },
  })
  const preview=previewControls({player,frames,basePresets,loadCraft,inside:interior.showing,
    current:()=>displayedLayout,locked:()=>locked,apply:editor.showCraft,
    select(id){if(locked)savedSelection=id;else selection.select(id)},
  })
  const navigation=exteriorCamera({
    camera,controls,station,groups,player,invalidate:invalidateExterior,
    clearInspection:inspection.clear,
  })
  const instruments=observation(camera,controls,navigation,frames,display.resize)
  const labels=annotations(camera,canvas,groups,invalidateExterior)
  enterButton.addEventListener('click',navigation.release)
  document.querySelector('#motion-auto')!.addEventListener('click',navigation.release)
  editor.show('tee')
  navigation.update(0,true)
  function setMode(mode:WorkspaceMode){
    instruments.close()
    modes.activate(mode)
    sky?.close()
    interior.context(mode)
    station.visible=mode==='home'
    invalidateExterior()
  }
  function suspendPreview(){
    preview.cancel()
    interior.returnOutside()
    inspection.finish()
    if(tools.getAttribute('aria-expanded')==='true')tools.click()
    editor.suspend()
    selection.select(null)
  }
  let arm:ReturnType<typeof import('./arms/controller').armControls>|undefined
  async function getArm(){
    const {armControls}=await import('./arms/controller')
    sky?.follow()
    return arm??=armControls(scene,frames,canvas,invalidateExterior)
  }
  // Reading saved plans for a simulation does not initialize the editor.
  let repo:ReturnType<typeof plans>|undefined
  const library=()=>repo??=plans(frames)
  let build:ReturnType<typeof import('./builder').builder>|undefined
  let history:ReturnType<typeof import('./history').historyViewer>|undefined
  function showModeError(message:string,error:unknown){
    const text=message+(error instanceof Error?error.message:String(error))
    const target=build?.active()?'build-save-status':history?.active()?'time-phase':simulation?.active()?'sim-status':''
    if(target)i18n.text(document.getElementById(target)!, text)
    else overviewStatus(text)
  }
  async function openBuild(copy=false,source=fromV1(displayedLayout),name?:string){
    if(locked||buildMode.disabled||build?.active()||!editor.ready()||!preview.ready())return
    const current=requests.begin()
    try{
      copyLayout.disabled=buildMode.disabled=true
      const {builder}=await import('./builder')
      if(!current())return
      build??=builder({scene,groups,frames,load:loadCraft,invalidate:invalidateExterior,repo:library(),
        camera,controls,canvas,nav:navigation,interior,renderer,getArm,simulate:()=>void openSimulation(),
        onEnter(){
          suspendPreview()
          simulation?.leave()
          history?.leave()
          setMode('build')
        }})
      await build.enter(source,copy,current,name)
    }catch(error){
      if(!current())return
      showModeError('方案载入失败，原构型已保留。',error)
    }
    finally{copyLayout.disabled=buildMode.disabled=locked}
  }
  function back(){
    requests.cancel()
    interior.returnOutside()
    simulation?.leave()
    history?.leave()
    build?.leave()
    setMode('home')
    renderLayout(displayedLayout)
    resetExteriorView()
    navigation.cut()
  }
  panorama.disabled=false
  panorama.onclick=()=>{
    if(station.visible&&!interior.active()){requests.cancel();sky?.follow();navigation.frame(null)}
    else back()
  }
  for(const key of ['in','out'])document.getElementById('zoom-'+key)!.onclick=()=>{
    if(arm?.camera())return
    player.takeCamera()
    const active=build?.active()?build.displayCamera():camera
    if(active instanceof THREE.OrthographicCamera){
      active.zoom=THREE.MathUtils.clamp(active.zoom*(key==='in'?1.2:1/1.2),.08,80)
      active.updateProjectionMatrix()
    }else{
      if(key==='in')controls.dollyIn(.83);else controls.dollyOut(.83)
      controls.update()
    }
    invalidateExterior()
  }
  let lastHistory=false
  async function showHistory(index?:number){
    if(history?.active()&&index===undefined){back();return}
    // Stop cabin motion and pending room loads immediately, including on
    // the first visit when the archive module still needs to download.
    interior.returnOutside()
    const current=requests.begin()
    historyMode.disabled=true
    try{
      const {historyViewer,events}=await import('./history')
      if(!current()||index!==undefined&&index>=events.length)return
      if(!history){
        history=historyViewer(scene,groups,frames,loadCraft,invalidateExterior,navigation,interior,camera,back,
          layout=>void openBuild(true,layout))
        drawIcons(document.getElementById('time-panel')!)
        drawIcons(document.getElementById('time-bar')!)
      }
      const returnToT=build?.active()&&!lastHistory
      suspendPreview()
      simulation?.leave()
      build?.leave()
      setMode('history')
      history.enter(index??(returnToT?events.findIndex(e=>e.time.startsWith('2022-11-03')):undefined))
      lastHistory=true
    }catch(error){
      if(current())showModeError('历史回放载入失败，请重试。',error)
    }finally{historyMode.disabled=locked}
  }
  historyMode.onclick=()=>void showHistory()
  let down:THREE.Vector2|undefined
  canvas.addEventListener('pointerdown',e=>{down=e.isPrimary?new THREE.Vector2(e.clientX,e.clientY):undefined})
  canvas.addEventListener('pointerup',e=>{
    if(down&&down.distanceTo(new THREE.Vector2(e.clientX,e.clientY))<6){
      history?.pick(e);simulation?.pick(e)
    }
    down=undefined
  })
  buildMode.onclick=()=>{if(build?.active())back();else void openBuild(false,history?.active()?history.layout():fromV1(displayedLayout))}
  copyLayout.onclick=()=>void openBuild(true)
  historyMode.disabled=buildMode.disabled=copyLayout.disabled=false
  let sky:ReturnType<typeof import('./orbit/environment').environment>|undefined
  const skyButton=document.querySelector<HTMLButtonElement>('#orbit-open')!
  async function loadEnvironment(){
    if(!sky){
      const {environment}=await import('./orbit/environment')
      sky??=environment(renderer,scene,sun,ambient,invalidateExterior)
      const panel=document.getElementById('orbit-panel')!
      drawIcons(panel)
      new MutationObserver(()=>skyButton.setAttribute('aria-expanded',String(!panel.hidden))).observe(panel,{attributes:true,attributeFilter:['hidden']})
      interior.setWindow(sky.throughWindow)
    }
    return sky
  }
  skyButton.disabled=false
  simMode.disabled=false
  function simulationSource():SimulationOrigin|undefined{
    if(history?.active())return {kind:'history',index:history.snapshotIndex()}
    if(build?.active()){
      const plan=build.currentPlan()
      return plan?planOrigin(plan):undefined
    }
    if(!editor.ready()||!preview.ready())return
    return previewOrigin(displayedLayout)
  }
  async function openSimulation(){
    if(locked||simMode.disabled)return
    if(simulation?.active()){back();return}
    const source=simulationSource()
    if(!source)return
    const current=requests.begin()
    simMode.disabled=true
    try{
      const plugin=await import('./simulation/controller')
      if(!current())return
      simulation??=plugin.simulation({scene,groups,frames,loadCraft,camera,canvas,navigation,interior,
        copyToBuild:(layout,name)=>void openBuild(true,layout,name),
        loadEnvironment,getArm,invalidate:invalidateExterior,plans:()=>library().list(),exit:back,activate(){
          suspendPreview();build?.leave();history?.leave();setMode('simulation')
        }})
      await simulation.choose(source,false,current)
    }catch(error){
      if(!current())return
      showModeError('无法启动科学模拟，请重试。',error)
    }finally{simMode.disabled=locked}
  }
  simMode.onclick=()=>void openSimulation()
  document.getElementById('cabin-window')!.onclick=async()=>{
    try{const env=await loadEnvironment();await env.activate();if(env.active())interior.inspectWindow()}
    catch{i18n.text(document.getElementById('room-status')!, '舷窗环境加载失败，可重试')}
  }
  skyButton.onclick=async()=>{
    skyButton.disabled=true
    try{
      const first=!sky
      const env=await loadEnvironment()
      env.toggle()
      if(first){
        await env.activate()
        if(station.visible&&!interior.active()&&env.active())env.showGlobe()
      }
    }catch{i18n.text(skyButton, '重试环境')}
    finally{skyButton.disabled=false}
  }
  for(const b of [buildMode,historyMode,enterButton])b.addEventListener('click',()=>sky?.follow())
  let previous=performance.now()
  renderer.setAnimationLoop((now) => {
    const dt=(now-previous)/1000
    previous=now
    simulation?.tick(dt)
    sky?.advance(dt,now)
    if (interior.active()) {if(sky?.far())sky.follow();interior.render(renderer,dt);return}
    player.tick(dt)
    build?.tick(dt)
    arm?.tick(dt)
    history?.tick(dt)
    controls.update()
    // Keep the projection fixed until the captured pointer has released.
    if(!build?.dragging())navigation.update(dt,display.dirty())
    quality.update(now,player.busy()||!!history?.busy()||!!build?.animating(),simulation?.active()?simulation:history?.active()?history:build)
    if (display.beginDraw()) {
      const view=arm?.camera()??(build?.active()?build.displayCamera():camera)
      if(!sky?.draw(view))renderer.render(scene,view)
      instruments.draw()
      labels(station.visible&&!locked&&!sky?.far()&&tools.getAttribute('aria-expanded')!=='true')
      quality.sample(now)
    }
  })
  quality.update(performance.now(),false)
  renderer.render(scene,camera)
  document.querySelector('main')!.classList.remove('starting')
  performance.mark('station-first-frame')
  setupBenchmark(renderer,controls)
  const params=new URL(location.href).searchParams
  const event=params.get('event')
  if(event!==null&&/^\d{1,4}$/.test(event))void showHistory(Number(event))
  else if(params.get('mode')==='build')void openBuild()
}
start().catch(error => {
  document.getElementById('startup-controls')!.hidden=true
  const reason=String(error)
  i18n.text(status, '加载失败。' + (/WebGL/i.test(reason)?'三维画面需要 WebGL 2，请检查浏览器硬件加速。知识库仍可阅读。':reason))
  const retry=document.createElement('button')
  i18n.text(retry, '重新加载')
  retry.onclick=()=>location.reload()
  status.parentElement!.after(retry)
})
