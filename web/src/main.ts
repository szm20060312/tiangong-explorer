import * as THREE from 'three'
import './station-panel.css'
import './interface.css'
import './timeline.css'
import {annotations,drawIcons,overviewStatus,workspaceUI} from './interface'
import {builder} from './builder'
import {historyViewer} from './history'
import {events} from './missions'
import {fromV1,type SaveFile} from './workspace'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { displayLoader, displayQuality } from './quality'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { bindModuleSelection } from './selection'
import { assemblyEditor } from './assembly'
import { setupBenchmark } from './benchmark'
import { installHatches } from './hatches'
import { interiorViewer } from './interior'
import { anchorFrames, craftFiles, isCraft, moduleIds, names, snapshots, solve, type CraftId, type Layout, type ModuleId, type PresetId } from './layout'
import { transitionPlayer } from './player'
import { planCraftChange, type CraftChange } from './transition'
import { exteriorCamera } from './exterior-camera'
import { correctTianzhouHullLighting } from './visitor-materials'
import { guideFit, installDockGuides, setGuideFit } from './docking-guides'
import { dockingContacts } from './dock-contacts'

const status = document.querySelector<HTMLElement>('#status')!
const canvas = document.querySelector<HTMLCanvasElement>('#view')!
const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-preset]'))
const craftButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-craft]'))
const historyMenu = document.querySelector<HTMLSelectElement>('#history-layout')!

async function start() {
  workspaceUI()
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha:true, reversedDepthBuffer: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.78
  const scene = new THREE.Scene()
  scene.background = null
  const ambient=new THREE.HemisphereLight(0xe6f1ff, 0x666870, 1.1)
  scene.add(ambient)
  const sun = new THREE.DirectionalLight(0xfff4dc, 1.6)
  sun.position.set(-12, 18, 22)
  scene.add(sun)

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 500)
  const controls = new OrbitControls(camera, canvas)
  let exteriorDirty = true
  function invalidateExterior() { exteriorDirty = true }
  controls.addEventListener('change', invalidateExterior)
  controls.target.set(0, 14, 0)
  controls.enableDamping = true
  function resize() {
    const width = Math.max(canvas.clientWidth, 1)
    const height = Math.max(canvas.clientHeight, 1)
    renderer.setSize(width, height, false)
    const previousAspect=camera.aspect
    camera.aspect = width / height
    if(camera.position.distanceTo(controls.target)>45&&!document.querySelector('main')!.classList.contains('playing')){
      const scale=Math.min(1,previousAspect)/Math.min(1,camera.aspect)
      camera.position.sub(controls.target).multiplyScalar(scale).add(controls.target)
    }
    canvas.parentElement!.style.setProperty('--viewer-right',Math.max(0,canvas.parentElement!.clientWidth-canvas.offsetLeft-width)+'px')
    canvas.parentElement!.style.setProperty('--viewer-bottom',Math.max(0,canvas.parentElement!.clientHeight-canvas.offsetTop-height)+'px')
    camera.updateProjectionMatrix()
    invalidateExterior()
  }
  resize()
  const observer=new ResizeObserver(resize)
  observer.observe(canvas);observer.observe(canvas.parentElement!)
  function resetExteriorView() {
    controls.target.set(0, 14, 0)
    camera.position.copy(controls.target).addScaledVector(
      new THREE.Vector3(0.38, 0.35, -1).normalize(), 90 / Math.min(camera.aspect, 1)
    )
    controls.update()
  }
  resetExteriorView()

  const assets = import.meta.env.BASE_URL + 'tiangong/'
  let loading = true
  function reportLoading(message: string) {
    if (loading && status.textContent !== message) status.textContent = message
  }
  async function loadStation() {
    const file = new THREE.FileLoader().setResponseType('arraybuffer')
    const buffer = await file.loadAsync(assets + 'lite/tiangong-t.glb', event => {
      const megabytes = (event.loaded / 1_000_000).toFixed(1)
      reportLoading('正在加载三舱模型… 已读取 ' + megabytes + ' MB')
    })
    reportLoading('正在解析三舱模型…')
    return displayLoader().parseAsync(buffer, assets)
  }
  const [gltf, response] = await Promise.all([
    loadStation(),
    fetch(assets + 'presets.json')
  ]).finally(() => { loading = false })
  if (!response.ok) throw new Error('presets.json 加载失败')
  const basePresets:Partial<Record<PresetId,{date:string}>>=await response.json()
  scene.add(gltf.scene)
  let environment: THREE.WebGLRenderTarget | undefined
  function rebuildEnvironment() {
    const room = new RoomEnvironment()
    const reflections = new THREE.PMREMGenerator(renderer)
    const previous = environment
    environment = reflections.fromScene(room)
    scene.environment = environment.texture
    previous?.dispose()
    reflections.dispose()
    room.dispose()
    invalidateExterior()
  }
  scene.environmentIntensity = 0.8
  rebuildEnvironment()
  canvas.addEventListener('webglcontextrestored', rebuildEnvironment)

  function findGroup(name: string) {
    const group = gltf.scene.getObjectByName(name)
    if (!group) throw new Error('模型缺少分组 ' + name)
    return group
  }
  const groups = {
    Tianhe: findGroup('Tianhe'), Wentian: findGroup('Wentian'), Mengtian: findGroup('Mengtian'),
    Shenzhou14:new THREE.Group(),Shenzhou15:new THREE.Group(),Tianzhou5:new THREE.Group(),
  }
  const loads=new Map<CraftId,Promise<void>>()
  function loadCraft(id:CraftId) {
    if(!loads.has(id)) {
      const task=displayLoader().loadAsync(assets+'lite/visitors/'+craftFiles[id])
        .then(file=>{
          if(id==='Tianzhou5')correctTianzhouHullLighting(file.scene)
          installDockGuides(file.scene,id,frames[`${id}/dock`])
          contacts.install(file.scene,id)
          groups[id].add(file.scene)
        })
        .catch(error=>{loads.delete(id);throw error})
      loads.set(id,task)
    }
    return loads.get(id)!
  }
  for(const id of Object.keys(craftFiles) as CraftId[])findGroup('Station').add(groups[id])
  const localFrame=(name:string)=>{
    const node=findGroup(name)
    node.updateMatrix()
    return node.matrix.clone()
  }
  const frames=anchorFrames({
    Port_Forward:localFrame('Port_Forward'),
    Port_WentianSide:localFrame('Port_WentianSide'),
    Port_MengtianSide:localFrame('Port_MengtianSide'),
    Port_Aft:localFrame('Port_Aft'),
    Port_Nadir:localFrame('Port_Nadir'),
  })
  for(const id of ['Wentian','Mengtian'] as const)installDockGuides(groups[id],id,frames[`${id}/dock`])
  const contacts=dockingContacts(frames)
  for(const id of ['Tianhe','Wentian','Mengtian'] as const)contacts.install(groups[id],id)
  let displayedLayout:Layout
  let locked=false
  const pendingCrafts=new Map<CraftId,symbol>()
  let latestCraft:CraftId|null=null,selectionVersion=0
  let craftError=''
  function syncCraftButtons() {
    for(const button of craftButtons) {
      const craft=button.dataset.craft as CraftId
      button.setAttribute('aria-pressed',String(displayedLayout.present.includes(craft) || pendingCrafts.has(craft)))
      button.setAttribute('aria-busy',String(pendingCrafts.has(craft)))
      button.disabled=locked && !pendingCrafts.has(craft)
    }
  }
  function layoutStatus() {
    if(pendingCrafts.size) return (craftError?craftError+'。':'')+'正在载入来访飞船… '+Array.from(pendingCrafts.keys(), id=>names[id]).join('、')
    if(craftError)return craftError
    const id=displayedLayout.presetId
    if(id) return (basePresets[id]?.date ?? snapshots[id].date)+' · '+snapshots[id].title
    const count=displayedLayout.present.filter(isCraft).length
    return count ? '自由拼装 · '+count+' 艘来访飞船' : '自由拼装'
  }
  function syncHistoryMenu() {
    const displayedPreset=displayedLayout.presetId
    historyMenu.value=!locked && (displayedPreset==='beforeArrival' || displayedPreset==='afterArrival') ? displayedPreset : ''
  }
  function renderLayout(layout:Layout) {
    invalidateExterior()
    if(!locked){
      craftError=''
      player.hideNotice()
    }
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
    syncHistoryMenu()
    syncCraftButtons()
    for(const button of buttons) button.setAttribute('aria-pressed',String(button.dataset.preset===layout.presetId))
    overviewStatus(layoutStatus())
    interior.layout(layout)
    selection.updateConnections(layout.links)
    moduleMenu.disabled=locked
  }
  const editor=assemblyEditor(findGroup('Station'),groups,frames,controls,canvas,renderLayout,invalidateExterior)
  const interior=interiorViewer(canvas,assets,frames,(inside,resetView)=>{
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
  const cancelAutoSelection=()=>{ latestCraft=null;selectionVersion++ }
  enterButton.disabled=false
  enterButton.addEventListener('click',cancelAutoSelection)
  const inspection=installHatches(groups,frames,controls,active=>{
    editor.inspect(active)
    if(active)navigation.inspect()
    else navigation.cut()
  },resetExteriorView)
  const station=findGroup('Station')
  const labels=annotations(camera,canvas,groups,invalidateExterior)
  const selection=bindModuleSelection(canvas,camera,groups,editor.select,()=>station.visible && !locked && !interior.active() && editor.pickingEnabled(),cancelAutoSelection)
  const moduleMenu=document.querySelector<HTMLSelectElement>('#module-select')!
  document.getElementById('enter-selected')!.onclick=()=>{
    const id=moduleMenu.value
    if(!locked&&(id==='Wentian'||id==='Mengtian')){
      cancelAutoSelection();navigation.release();sky?.follow()
      void interior.enter(id)
    }
  }
  const tools=document.querySelector<HTMLButtonElement>('#tools')!
  const historyMode=document.querySelector<HTMLButtonElement>('#history-mode')!
  const buildMode=document.querySelector<HTMLButtonElement>('#build-mode')!
  const panorama=document.querySelector<HTMLButtonElement>('#panorama-mode')!
  const simMode=document.querySelector<HTMLButtonElement>('#sim-mode-open')!
  let simulation:ReturnType<typeof import('./simulation/controller').simulation>|undefined
  const copyLayout=document.querySelector<HTMLButtonElement>('#copy-layout')!
  let savedSelection:ModuleId|null=null
  function commitCraft(change:CraftChange){
    editor.showCraft(change)
    if(latestCraft && change.after.present.includes(latestCraft) && !interior.showing()){
      if(locked)savedSelection=latestCraft
      else selection.select(latestCraft)
      latestCraft=null
    }
  }
  const player=transitionPlayer({
    station:findGroup('Station'),groups,camera,controls,frames,canvas,contacts,
    load:loadCraft,current:()=>displayedLayout,invalidate:invalidateExterior,
    commit(target){
      if(typeof target==='string')editor.show(target)
      else commitCraft(target)
    },
    lock(active,craftPlayback){
      locked=active
      if(active){
        if(!craftPlayback){
          interior.returnOutside()
          inspection.finish()
        }
        savedSelection=moduleMenu.value as ModuleId || null
        if(!craftPlayback)selection.select(null)
        editor.suspend()
      }else{
        selection.select(savedSelection)
        overviewStatus(layoutStatus())
      }
      syncHistoryMenu()
      editor.inside(active)
      for(const button of [tools,enterButton,moduleMenu,panorama,historyMode,buildMode,simMode,copyLayout])button.disabled=active
      syncCraftButtons()
      document.querySelector('main')!.classList.toggle('playing',active)
      navigation.cut()
    },
  })
  const navigation=exteriorCamera({
    camera,controls,station:findGroup('Station'),groups,player,invalidate:invalidateExterior,
    clearInspection:inspection.clear,
  })
  enterButton.addEventListener('click',navigation.release)
  document.querySelector('#motion-auto')!.addEventListener('click',navigation.release)
  editor.show('tee')
  navigation.update(0,true)
  async function toggleCraft(craft:CraftId,button:HTMLButtonElement) {
    player.hideNotice()
    craftError=''
    if(pendingCrafts.delete(craft)) {
      if(latestCraft===craft)latestCraft=null
      syncCraftButtons()
      overviewStatus(layoutStatus())
      return
    }
    const visible=!displayedLayout.present.includes(craft)
    const request=Symbol(craft),selectionAtClick=selectionVersion
    if(visible){
      pendingCrafts.set(craft,request)
      latestCraft=interior.showing()?null:craft
      syncCraftButtons()
      overviewStatus(layoutStatus())
      try { await loadCraft(craft) }
      catch {
        if(pendingCrafts.get(craft)!==request)return
        pendingCrafts.delete(craft)
        craftError=names[craft]+'加载失败，可再点船名重试'
        syncCraftButtons()
        overviewStatus(layoutStatus())
        return
      }
      if(pendingCrafts.get(craft)!==request)return
      pendingCrafts.delete(craft)
    }
    try {
      // Include any other visitor already in flight or queued. Jumping to
      // the last target must leave both ships in their requested states.
      const change=planCraftChange(player.destination(),craft,visible,frames)
      if(interior.showing() || !change.step && !player.busy())commitCraft(change)
      else player.request(change,button,selectionAtClick!==selectionVersion)
    } catch(error) {
      craftError=names[craft]+(visible?'未接入。':'未撤离。')+(error instanceof Error?error.message:'请再点船名重试')
    }
    syncCraftButtons()
    overviewStatus(layoutStatus())
  }
  function requestPreset(id:PresetId,source:HTMLElement){
    pendingCrafts.clear()
    latestCraft=null
    craftError=''
    syncCraftButtons()
    player.request(id,source)
  }
  for (const button of buttons) {
    button.disabled=false
    button.onclick=()=>requestPreset(button.dataset.preset as PresetId,button)
  }
  for(const button of craftButtons) {
    button.disabled=false
    button.onclick=()=>void toggleCraft(button.dataset.craft as CraftId,button)
  }
  historyMenu.disabled=false
  historyMenu.onchange=()=>{
    const id=historyMenu.value.replace('stamp-','') as PresetId
    syncHistoryMenu()
    requestPreset(id,historyMenu)
  }
  const qualityTools=document.querySelector('#quality-tools')!
  const qualityHome=qualityTools.parentElement!
  function setMode(mode:'home'|'build'|'history'|'simulation'){
    document.querySelector('main')!.dataset.mode=mode
    panorama.setAttribute('aria-pressed',String(mode==='home'))
    sky?.close()
    interior.context(mode)
    const row=mode==='home'?qualityHome:document.querySelector(mode==='history'?'#time-bar .time-options':mode==='simulation'?'#sim-bar':'#build-bar')!
    row.append(qualityTools)
    buildMode.setAttribute('aria-pressed',String(mode==='build'))
    historyMode.setAttribute('aria-pressed',String(mode==='history'))
    simMode.setAttribute('aria-pressed',String(mode==='simulation'))
    station.visible=mode==='home'
    invalidateExterior()
  }
  function suspendPreview(){
    pendingCrafts.clear()
    latestCraft=null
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
  const build=builder(scene,groups,frames,loadCraft,invalidateExterior,camera,controls,canvas,navigation,interior,()=>{
    suspendPreview()
    simulation?.leave()
    history.leave()
    setMode('build')
  },renderer,getArm)
  let opening=0
  async function openBuild(copy=false,source=fromV1(displayedLayout)){
    if(locked||build.active())return
    const request=++opening
    try{
      copyLayout.disabled=buildMode.disabled=true
      await build.enter(source,copy,()=>request===opening&&!locked)
    }catch(error){
      const output=history.active()?document.getElementById('time-phase')!:status
      output.textContent='方案载入失败，原构型已保留。'+String(error)
    }
    finally{copyLayout.disabled=buildMode.disabled=locked}
  }
  function back(){
    opening++
    interior.returnOutside()
    simulation?.leave()
    history.leave()
    build.leave()
    setMode('home')
    renderLayout(displayedLayout)
    resetExteriorView()
    navigation.cut()
  }
  const history=historyViewer(scene,groups,frames,loadCraft,invalidateExterior,navigation,interior,camera,back,
    layout=>void openBuild(true,layout))
  drawIcons(document.getElementById('time-panel')!)
  drawIcons(document.getElementById('time-bar')!)
  panorama.disabled=false
  panorama.onclick=()=>{if(station.visible&&!interior.active()){sky?.follow();navigation.frame(null)}else back()}
  for(const key of ['in','out'])document.getElementById('zoom-'+key)!.onclick=()=>{
    if(arm?.camera())return
    player.takeCamera()
    const active=build.active()?build.displayCamera():camera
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
  function showHistory(index?:number){
    opening++
    if(history.active()&&index===undefined){back();return}
    const returnToT=build.active()&&!lastHistory
    suspendPreview()
    simulation?.leave()
    build.leave()
    setMode('history')
    history.enter(index??(returnToT?events.findIndex(e=>e.time.startsWith('2022-11-03')):undefined))
    lastHistory=true
  }
  historyMode.onclick=()=>showHistory()
  let down:THREE.Vector2|undefined
  canvas.addEventListener('pointerdown',e=>{down=e.isPrimary?new THREE.Vector2(e.clientX,e.clientY):undefined})
  canvas.addEventListener('pointerup',e=>{
    if(down&&down.distanceTo(new THREE.Vector2(e.clientX,e.clientY))<6){
      history.pick(e);simulation?.pick(e)
    }
    down=undefined
  })
  buildMode.onclick=()=>{if(build.active())back();else void openBuild(false,history.active()?history.layout():fromV1(displayedLayout))}
  copyLayout.onclick=()=>void openBuild(true)
  historyMode.disabled=buildMode.disabled=copyLayout.disabled=false
  const quality=displayQuality(assets,groups,frames,renderer,camera,resize,invalidateExterior)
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
  async function openSimulation(source?:SaveFile){
    if(locked)return
    if(simulation?.active()&&!source){back();return}
    const request=++opening
    const fromEvent=history.active()?history.snapshotIndex():undefined
    simMode.disabled=true
    try{
      const plugin=await import('./simulation/controller')
      if(locked||opening!==request)return
      simulation??=plugin.simulation({scene,groups,frames,loadCraft,camera,canvas,navigation,interior,
        loadEnvironment,getArm,invalidate:invalidateExterior,plans:build.savedPlans,exit:back,activate(){
          suspendPreview();build.leave();history.leave();setMode('simulation')
        }})
      await simulation.choose(source??(build.active()?build.currentPlan():undefined),false,fromEvent)
    }catch(error){
      const output=build.active()?document.getElementById('build-save-status')!:history.active()?document.getElementById('time-phase')!:status
      output.textContent='无法启动运行模拟。'+String(error)
    }finally{simMode.disabled=locked}
  }
  simMode.onclick=()=>void openSimulation()
  window.addEventListener('station:simulate',e=>void openSimulation((e as CustomEvent<SaveFile>).detail))
  document.getElementById('cabin-window')!.onclick=async()=>{
    try{const env=await loadEnvironment();await env.activate();if(env.active())interior.inspectWindow()}
    catch{document.getElementById('room-status')!.textContent='舷窗环境加载失败，可重试'}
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
    }catch{skyButton.textContent='重试环境'}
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
    build.tick(dt)
    arm?.tick(dt)
    history.tick(dt)
    controls.update()
    navigation.update(dt,exteriorDirty)
    quality.update(now,player.busy()||history.busy()||build.animating(),simulation?.active()?simulation:history.active()?history:build)
    if (exteriorDirty) {
      exteriorDirty = false
      const view=arm?.camera()??(build.active()?build.displayCamera():camera)
      if(!sky?.draw(view))renderer.render(scene,view)
      labels(station.visible&&!locked&&!sky?.far()&&tools.getAttribute('aria-expanded')!=='true')
      quality.sample(now)
    }
  })
  renderer.render(scene,camera)
  performance.mark('station-first-frame')
  setupBenchmark(renderer,controls)
  const event=new URL(location.href).searchParams.get('event')
  if(event!==null&&/^\d{1,4}$/.test(event)&&Number(event)<events.length)showHistory(Number(event))
}
start().catch(error => {
  status.textContent = '加载失败。' + String(error)
  const retry=document.createElement('button')
  retry.textContent='重新加载'
  retry.onclick=()=>location.reload()
  status.after(retry)
})
