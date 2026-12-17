import * as i18n from './i18n/ui.ts'
import {Matrix4,Raycaster,Vector2,type Object3D,type PerspectiveCamera} from 'three'
import panel from './timeline-panel.html?raw'
import './timeline.css'
import {drawIcon} from './interface'
import {historySearch} from './history-search'
import {events,describe,shipName,timeline,eventSteps} from './missions'
import {portNames,type Port} from './layout'
import type {ModelId} from './catalog'
import {templates,type LayoutV2} from './workspace'
import {instanceView} from './instance-view'
import {mechanism,wingRig} from './mechanism'
import {sampleStep,type Step} from './transition'
import {instanceStroke,previewClamps} from './dock-contacts'
import {flightGuideFit,setGuideFit} from './docking-guides'
import type {exteriorCamera} from './exterior-camera'
import type {interiorViewer} from './interior'

export {events}

type Setup=Parameters<typeof instanceView>
type Navigation=ReturnType<typeof exteriorCamera>
type Interior=ReturnType<typeof interiorViewer>

export function historyViewer(scene:Setup[0],groups:Setup[1],frames:Setup[2],load:Setup[3],invalidate:Setup[4],
  nav:Navigation,interior:Interior,camera:PerspectiveCamera,back:()=>void,copy:(layout:LayoutV2)=>void){
  i18n.mount(document.querySelector('#viewport')!, panel)
  const el=(name:string)=>document.getElementById('time-'+name)!
  const btn=(name:string)=>el(name) as HTMLButtonElement
  const select=(name:string)=>el(name) as HTMLSelectElement
  const bar=el('bar'),details=el('panel'),phase=el('phase'),item=select('item')
  const year=select('year'),mission=select('mission'),eventMenu=select('event')
  const range=el('range') as HTMLInputElement
  document.querySelector('footer')!.append(bar)
  const view=instanceView(scene,groups,frames,load,invalidate)
  const chapters=timeline()
  const last=chapters.length-1
  range.max=String(last)
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let current=0,target=0,ticket=0,elapsed=0,stepIndex=0
  let active=false,playing=false,paused=false,loading=false
  let steps:Step[]=[]
  let rig:ReturnType<typeof mechanism>|undefined
  let stroke:ReturnType<typeof instanceStroke>|undefined
  let wings:ReturnType<typeof wingRig>|undefined
  const identity=new Matrix4()
  const busy=()=>loading||!!steps.length
  function reflectEvent(index?:number){
    const url=new URL(location.href)
    if(index===undefined)url.searchParams.delete('event')
    else url.searchParams.set('event',String(index))
    if(url.href!==location.href){
      try{window.history.replaceState(window.history.state,'',url)}
      catch{/* Embedded views may disallow changing the address. */}
    }
  }
  const state=()=>chapters[current].layout
  year.add(i18n.option('全部年份', ''))
  mission.add(i18n.option('全部任务', ''))
  for(const y of new Set(events.map(e=>e.time.slice(0,4)))){
    year.add(i18n.option(y+' 年', y))
    const mark=document.createElement('button')
    mark.type='button';i18n.text(mark, y);mark.dataset.year=y
    i18n.attr(mark, 'title', '跳到 '+y+' 年首个事件')
    mark.onclick=()=>{year.value=mission.value='';options();jump(events.findIndex(e=>e.time.startsWith(y)))}
    el('years').append(mark)
  }
  for(const id of new Set(events.map(e=>e.id)))mission.add(i18n.option(shipName(id), id))
  function options(){
    eventMenu.replaceChildren()
    events.forEach((e,i)=>{
      if(e.time.startsWith(year.value)&&(!mission.value||mission.value===e.id))
        eventMenu.add(i18n.option(e.time.slice(0,10)+' · '+describe(e), String(i)))
    })
  }
  function expand(show:boolean){
    details.hidden=!show
    btn('details').setAttribute('aria-expanded',String(show))
    invalidate()
  }
  function sync(){
    btn('prev').disabled=target===0
    btn('next').disabled=target===last
    btn('skip').disabled=!busy()
    const action=paused?'继续':playing||busy()?'暂停':current===last?'重新播放':'连续播放'
    if(i18n.source(btn('play'))!==action||!btn('play').querySelector('i')){
      const icon=document.createElement('i')
      icon.setAttribute('aria-hidden','true')
      drawIcon(icon,action==='暂停'?'pause':action==='重新播放'?'reset':'play')
      btn('play').replaceChildren(icon,i18n.part(action))
    }
    btn('enter').disabled=busy()||!state().instances.some(i=>i.id===item.value&&templates[i.model].interior)
    item.disabled=busy()
    for(const node of el('list').querySelectorAll('button')){
      node.setAttribute('aria-pressed',String(node.value===item.value));node.disabled=busy()
    }
    nav.sync()
  }
  function info(index:number){
    const e=events[index]
    range.value=String(index)
    range.style.setProperty('--elapsed',(index/last*100)+'%')
    i18n.text(el('step'), (index+1)+' / '+events.length)
    for(const marker of el('years').querySelectorAll('button'))marker.setAttribute('aria-current',String(e.time.startsWith(marker.dataset.year!)))
    i18n.attr(range, 'aria-valuetext', e.time.slice(0,10)+' '+describe(e))
    if(!Array.from(eventMenu.options).some(o=>o.value===String(index))){
      year.value=mission.value=''
      options()
    }
    eventMenu.value=String(index)
    ;(el('index') as HTMLAnchorElement).href=i18n.historyLink('#event-'+index)
    i18n.text(el('date'), e.time.slice(0,10)+'  '+e.time.slice(11,16)+' · 北京时间')
    i18n.text(el('title'), describe(e))
    i18n.text(el('note'), e.note??(e.kind==='depart'?'飞船撤离后，原接口恢复空闲。':'完成接合后，飞船与空间站组合飞行。'))
    ;(el('source') as HTMLAnchorElement).href=e.src
    const extra=el('extra') as HTMLAnchorElement
    extra.hidden=!e.portSource
    if(e.portSource)extra.href=e.portSource
  }
  function list(){
    const old=item.value
    item.replaceChildren();el('list').replaceChildren()
    i18n.text(el('count'), state().instances.length+' 个在站舱船')
    for(const part of state().instances){
      const row=document.createElement('li'),slot=document.createElement('span')
      const link=state().links.find(l=>l.guest===part.id+'/dock')
      i18n.text(slot, link?portNames[link.host as Port]:'中心舱段')
      const pick=document.createElement('button')
      pick.type='button';pick.value=part.id
      pick.append(i18n.part(part.name),slot)
      pick.onclick=()=>{item.value=part.id;item.dispatchEvent(new Event('change'))}
      row.append(pick)
      el('list').append(row)
      item.add(i18n.option(part.name, part.id))
    }
    if(state().instances.some(i=>i.id===old))item.value=old
  }
  function clean(){
    stroke?.release();stroke=undefined
    wings?.(identity);wings=undefined
    rig?.hide()
    steps=[];stepIndex=elapsed=0
    loading=false
  }
  function settle(index:number,reset=false){
    clean()
    current=target=index
    reflectEvent(index)
    info(index)
    list()
    view.show(state(),'')
    interior.workspace(state(),true)
    if(current===last){playing=paused=false}
    i18n.text(phase, describe(events[index])+' · '+state().instances.length+' 个在站舱船')
    sync()
    if(reset)requestAnimationFrame(()=>{if(active)nav.frame(null)})
  }
  function beginStep(){
    const step=steps[stepIndex],id=events[target].id
    stroke?.release()
    stroke=instanceStroke(view.objects[id],(step.id+'/dock') as Port)
    if(step.id==='Mengtian'&&!wings)wings=wingRig(view.objects[id].getObjectByName('Part_mengtian_arrays')!)
    if(step.kind==='transfer')rig??=mechanism(view.root)
  }
  async function go(index:number,animate=false,reset=false){
    const nonce=++ticket
    interior.returnOutside()
    clean()
    if(!animate)paused=playing=false
    target=index
    loading=true
    info(index);sync()
    i18n.text(phase, '正在准备 '+describe(events[index]))
    try{
      const next=chapters[index].layout
      await view.prepare(next)
      if(nonce!==ticket||!active)return
      loading=false
      if(!animate||index!==current+1){settle(index,reset);return}
      steps=eventSteps(state(),next,events[index],frames)
      view.show(events[index].kind==='dock'?next:state(),'')
      beginStep()
      sync()
      tick(0)
    }catch(error){
      if(nonce!==ticket)return
      playing=paused=false
      if(Object.keys(view.objects).length)settle(current)
      else {clean();sync()}
      i18n.text(phase, '任务载入失败，请重新选择该事件')
      console.warn(error)
    }
  }
  function tick(dt:number){
    if(!active||loading||paused||document.hidden)return
    if(!steps.length){
      if(playing&&current<last){
        elapsed+=Math.min(.12,dt)*Number(select('speed').value)
        if(elapsed>1.25)void go(current+1,true)
      }
      return
    }
    const step=steps[stepIndex]
    elapsed+=Math.min(.12,dt)*Number(select('speed').value)
    const t=reduced.matches?1:Math.min(1,elapsed/step.seconds)
    const sample=sampleStep(step,t,frames)
    const moving=view.objects[events[target].id]
    const position=sample.poses.get(step.id)!
    position.decompose(moving.position,moving.quaternion,moving.scale)
    const relative=position.clone().multiply(frames[(step.id+'/dock') as Port]).invert().multiply(sample.ring.face)
    stroke!.apply(relative,sample.ring.caught,sample.ring.locked)
    if(step.kind==='transfer'&&sample.port===step.port)
      previewClamps(view.objects.Tianhe,step.before.links[0].host,false)
    previewClamps(view.objects.Tianhe,sample.port,sample.ring.locked>.5)
    setGuideFit(moving,flightGuideFit(step,t))
    wings?.(sample.wing)
    rig?.update(step,sample,t)
    const text=shipName(events[target].id)+' · '+sample.phase
    if(i18n.source(phase)!==text)i18n.text(phase, text)
    invalidate()
    if(t>=1){
      elapsed=0
      if(++stepIndex===steps.length)settle(target)
      else beginStep()
    }
  }
  function jump(index:number){void go(index,false,true)}
  const search=historySearch(jump)
  function filter(){
    options()
    if(!eventMenu.options.length){mission.value='';options()}
    jump(Number(eventMenu.value))
  }
  year.onchange=()=>{mission.value='';filter()}
  mission.onchange=()=>{year.value='';filter()}
  eventMenu.onchange=()=>jump(Number(eventMenu.value))
  range.oninput=()=>jump(range.valueAsNumber)
  btn('details').onclick=()=>expand(!!details.hidden)
  btn('fold').onclick=()=>{expand(false);btn('details').focus()}
  btn('first').onclick=()=>jump(0)
  btn('prev').onclick=()=>jump(Math.max(0,target-1))
  btn('next').onclick=()=>{playing=paused=false;void go(Math.min(last,target+1),true)}
  btn('skip').onclick=()=>jump(target)
  btn('play').onclick=()=>{
    if(busy()||playing){paused=!paused;sync();return}
    if(current===last)settle(0,true)
    playing=true;paused=false
    void go(current+1,true)
  }
  btn('home').onclick=back
  btn('copy').onclick=()=>{if(busy())settle(current);ticket++;playing=paused=false;copy(state())}
  btn('enter').onclick=()=>{playing=paused=false;sync();void interior.enter(item.value)}
  item.onchange=()=>{view.show(state(),item.value);sync()}
  options()
  return {
    enter(index?:number){
      active=true
      document.querySelector('main')!.classList.add('history')
      bar.hidden=false
      nav.use(view.objects,item)
      expand(true)
      jump(index??current)
    },
    leave(){
      if(!active)return
      search.close()
      reflectEvent()
      ticket++
      playing=paused=active=false
      clean();view.clear()
      bar.hidden=details.hidden=true
      document.querySelector('main')!.classList.remove('history')
      nav.use(groups,document.querySelector<HTMLSelectElement>('#module-select')!)
    },
    snapshotIndex(){
      if(playing||busy()){paused=true;sync()}
      return target
    },
    tick,busy,layout:state,objects:view.objects,active:()=>active,source:()=>state().instances.find(i=>i.id===item.value)?.model??null,
    visible:(model:ModelId)=>state().instances.some(p=>p.model===model),
    updateGeometry:view.updateGeometry,
    pick(e:PointerEvent){
      if(!active||busy()||interior.active())return
      const rect=(e.currentTarget as HTMLElement).getBoundingClientRect()
      const ray=new Raycaster()
      ray.setFromCamera(new Vector2((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height),camera)
      let node:Object3D|undefined=ray.intersectObjects(Object.values(view.objects),true)[0]?.object
      while(node&&!node.userData.id)node=node.parent??undefined
      if(node){item.value=node.userData.id;view.show(state(),item.value);sync()}
    }
  }
}
