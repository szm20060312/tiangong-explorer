import * as i18n from './i18n/ui.ts'
import { Matrix4, type Object3D, type PerspectiveCamera } from 'three'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { isCraft, moduleIds, names, preset, snapshots, solve,
  type CraftId,type Frames,type Layout,type ModuleId,type PresetId } from './layout'
import { ease, planTransition, sampleStep, type CraftChange, type Step } from './transition'
import { mechanism, wingRig } from './mechanism'
import { director } from './shots'
import { flightGuideFit, guideFit, setGuideFit } from './docking-guides'
import type { DockingContacts } from './dock-contacts'

type Target = PresetId | CraftChange
const layoutOf=(target:Target)=>typeof target==='string'?preset(target):target.after
const label=(target:Target)=>typeof target==='string'
  ? snapshots[target].title.split(' · ')[target.endsWith('Arrival')?1:0]
  : names[target.craft]+(target.visible?'对接':'撤离')

type Scene = {
  station:Object3D; groups:Record<ModuleId,Object3D>; camera:PerspectiveCamera
  controls:OrbitControls; frames:Frames; canvas:HTMLCanvasElement
  contacts:DockingContacts
  current():Layout
  commit(target:Target):void
  load(id:CraftId):Promise<void>
  lock(locked:boolean,craftPlayback?:boolean):void
  invalidate():void
}

const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T
function say(node:HTMLElement,value:string) {
  if(i18n.source(node)!==value)i18n.text(node, value)
}

export function transitionPlayer(scene:Scene) {
  const {station,groups,frames,canvas,controls}=scene
  const panel=el('playback'),title=el('motion-title'),note=el('motion-note'),route=el('motion-route')
  const progress=el<HTMLProgressElement>('motion-progress')
  const pause=el<HTMLButtonElement>('motion-pause'),auto=el<HTMLButtonElement>('motion-auto')
  const skip=el<HTMLButtonElement>('motion-skip'),clear=el<HTMLButtonElement>('motion-clear')
  const retry=el<HTMLButtonElement>('motion-retry')
  const summary=el<HTMLDetailsElement>('motion-summary')
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  const shots=director(scene.camera,controls)
  let rig:ReturnType<typeof mechanism>|undefined
  const wings=wingRig(groups.Mengtian.getObjectByName('Part_mengtian_arrays')!)
  const identity=new Matrix4()
  const queue:Target[]=[]
  let ticket=0, active:Target|null=null
  let steps:Step[]=[], index=0, elapsed=0, cameraAge=0, total=0, done=0
  let mode:'loading'|'playing'|'fade'|'idle'='idle'
  let paused=false,manual=false,keepView=false,skipping=false
  let trigger:HTMLElement|null=null
  const busy=()=>active!==null
  const automatic=()=>busy()&&!manual&&!keepView
  function destination(){
    const last=queue.at(-1)??active
    return last?layoutOf(last):scene.current()
  }

  function position(poses:Map<ModuleId,Matrix4>) {
    for(const id of moduleIds){
      const g=groups[id],m=poses.get(id)
      g.visible=!!m
      m?.decompose(g.position,g.quaternion,g.scale)
    }
    scene.invalidate()
  }
  function showLayout(layout:Layout){
    position(solve(layout,frames))
    for(const id of layout.present)setGuideFit(groups[id],guideFit(layout,id))
    scene.contacts.settle(layout)
  }
  function resetVisual(){
    rig?.hide()
    wings(identity)
    canvas.style.opacity=''
    showLayout(scene.current())
  }
  function buttons(){
    if(!active)return
    const last=queue.at(-1)??active
    say(route,'目标 '+label(active)+' · 待播 '+queue.length+(queue.length?' · 最后 '+label(last):''))
    clear.disabled=!queue.length
    i18n.attr(skip, 'title', '直接到达'+label(last))
    skip.disabled=skipping&&!queue.length
    pause.disabled=skipping
    say(pause,paused?'继续':'暂停')
    pause.setAttribute('aria-pressed',String(paused))
    auto.disabled=automatic()||skipping
    say(auto,automatic()?'自动镜头':'恢复自动镜头')
    panel.dataset.mode=mode
  }
  function stop(){
    if(automatic())shots.restore()
    resetVisual()
    const refocus=panel.contains(document.activeElement)
    active=null
    mode='idle'
    panel.hidden=true
    scene.lock(false)
    if(refocus)trigger?.focus({preventScroll:true})
  }
  function finish(){
    resetVisual()
    scene.commit(active!)
    const next=queue.shift()
    if(next)void start(next,false)
    else stop()
  }
  function hideNotice(){
    retry.hidden=summary.hidden=true
    summary.open=false
  }
  function showSummary(plan:Step[]|null){
    const list=summary.querySelector('ol')!
    list.replaceChildren()
    for(const step of plan??[]){
      const li=document.createElement('li')
      i18n.text(li, (step.date||'模拟变换')+' · '+step.summary)
      list.append(li)
    }
    if(!plan) {
      const li=document.createElement('li')
      i18n.text(li, '自由拼装未找到可验证的安全路径，直接恢复目标构型。')
      list.append(li)
    }
    summary.hidden=!list.childElementCount
  }
  async function start(target:Target,instant:boolean,preserveView=false){
    const token=++ticket
    if(!busy()){
      scene.lock(true,typeof target!=='string')
      shots.remember()
      paused=false
      keepView=preserveView
    }
    if(typeof target==='string')keepView=false
    active=target
    mode='loading'
    skipping=instant||reduced.matches
    if(skipping)paused=false
    panel.hidden=false
    hideNotice()
    buttons()
    progress.removeAttribute('value')
    say(title,skipping?'正在显示'+label(target):'正在载入来访飞船')
    say(note,typeof target==='string'?'目标日期 '+snapshots[target].date:'单船操作 · 教学示意')
    try{
      if(typeof target==='string'){
        const ships=preset(target).present.filter(isCraft)
        if(ships.length)await Promise.all(ships.map(scene.load))
      }
      if(token!==ticket)return
      const plan=instant&&!reduced.matches?[]:typeof target==='string'
        ? planTransition(scene.current(),target,frames) : target.step?[target.step]:[]
      if(skipping||plan?.length===0){
        if(reduced.matches)showSummary(plan)
        finish()
        return
      }
      index=elapsed=done=cameraAge=0
      if(!plan){
        mode='fade'
        say(note,'模拟变换 · 自由拼装复位')
        say(title,'未找到安全路径，淡切至'+label(target))
      }else{
        mode='playing'
        steps=plan
        total=steps.reduce((sum,s)=>sum+duration(s),0)
        rig??=mechanism(station)
        shots.begin()
      }
      buttons()
      tick(0)
    }catch(error){
      if(token!==ticket)return
      const pending=queue.splice(0),wasSkipping=skipping
      stop()
      say(el('status'),label(target)+'加载失败，已保留原构型')
      retry.hidden=false
      retry.onclick=()=>{
        queue.push(...pending)
        void start(target,wasSkipping)
      }
      console.warn('构型切换失败',error)
    }
  }

  // A short final hold and pull-back keep lock and release visible.
  function duration(step:Step){return step.seconds+1.25}
  function tick(dt:number){
    if(!active||mode==='loading'||document.hidden)return
    const advance=paused?0:Math.min(dt,.12)
    elapsed+=advance
    if(mode==='fade'){
      const t=Math.min(1,elapsed/1.65)
      progress.value=t
      canvas.style.opacity=String(1-ease(t,.34,.6)+ease(t,.6,1))
      if(t>=.6)showLayout(layoutOf(active))
      if(t===1){showSummary(null);finish()}
      return
    }
    const step=steps[index]
    const t=Math.min(1,elapsed/step.seconds)
    const frame=sampleStep(step,t,frames)
    if(!paused||!elapsed){
      position(frame.poses)
      setGuideFit(groups[step.id],flightGuideFit(step,t))
      scene.contacts.update(step,frame)
      wings(frame.wing)
      rig!.update(step,frame,t)
      if(t===1 && step.kind==='depart')groups[step.id].visible=false
      say(title,names[step.id]+' · '+frame.phase)
      say(note,(step.date||'模拟变换')+' · '+(index+1)+' / '+steps.length+' · 教学示意')
      progress.value=Math.min(1,(done+elapsed)/total)
    }
    if(automatic() && !paused){
      cameraAge+=Math.min(dt,.12)
      shots.draw(step,frame,t,cameraAge,(elapsed-step.seconds)/1.25)
      scene.invalidate()
    }
    if(elapsed>=duration(step)){
      done+=duration(step)
      if(++index===steps.length)finish()
      else{
        elapsed=cameraAge=0
        shots.begin()
      }
    }
  }
  function jump(){
    if(!active)return
    const last=queue.at(-1)??active
    queue.length=0
    if(automatic())shots.restore()
    resetVisual()
    void start(last,true)
  }
  function request(target:Target,source:HTMLElement,preserveView=false){
    trigger=source
    if(busy()){
      if(target===(queue.at(-1)??active))return
      queue.push(target)
      buttons()
      if(reduced.matches)jump()
    }else void start(target,false,preserveView)
  }
  pause.onclick=()=>{paused=!paused;buttons()}
  clear.onclick=()=>{queue.length=0;buttons()}
  skip.onclick=jump
  reduced.addEventListener('change',()=>{if(reduced.matches)jump()})
  function takeCamera(){
    if(busy()&&!manual){manual=true;buttons()}
  }
  controls.addEventListener('start',takeCamera)
  auto.onclick=()=>{
    manual=keepView=false
    cameraAge=0
    shots.begin()
    if(paused && mode==='playing'){
      const step=steps[index],t=Math.min(1,elapsed/step.seconds)
      shots.draw(step,sampleStep(step,t,frames),t,1.2,(elapsed-step.seconds)/1.25)
      cameraAge=1.2
      scene.invalidate()
    }
    buttons()
  }
  function action(){
    const step=steps[index]
    // The incoming vehicle can be outside the establishing shot; the
    // port and vehicle together are the subject until the return shot.
    return mode==='playing'&&automatic()&&elapsed<step.seconds ? step.id : null
  }
  return {busy,destination,tick,request,hideNotice,takeCamera,action,automatic}
}
