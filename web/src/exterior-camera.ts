import * as i18n from './i18n/ui.ts'
import { Vector3, type Object3D, type PerspectiveCamera } from 'three'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { names, type ModuleId } from './layout'
import { CameraWorld, constrain, distanceLimit, eyeRadius, shift, type Subject, type View } from './camera-world'

type Options={
  camera:PerspectiveCamera
  controls:OrbitControls
  station:Object3D
  groups:Record<string,Object3D>
  player:{takeCamera():void;action():ModuleId|null;automatic():boolean}
  invalidate():void
  clearInspection():void
}
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T
const homeDirection=new Vector3(.38,.35,-1).normalize()
const changed=(a:View,b:View)=>a.eye.distanceToSquared(b.eye)+a.aim.distanceToSquared(b.aim)>1e-17
const typing=(node:EventTarget|null)=>node instanceof HTMLElement &&
  (node.isContentEditable||node.matches('input,select,textarea'))

export function exteriorCamera({camera,controls,groups,station,player,invalidate,clearInspection}:Options){
  const world=new CameraWorld()
  const toolbar=el('camera-tools'),pad=el('camera-pad'),toggle=el('camera-move')
  let selected=el<HTMLSelectElement>('module-select')
  const focus=el<HTMLButtonElement>('camera-focus'),info=el('camera-info')
  const keys=new Set<string>(),pointers=new Map<number,string>()
  const directions=Array.from(document.querySelectorAll<HTMLButtonElement>('[data-camera-key]'))
  let subject:string|null=null,inside=false,snap=false,lost=false
  let previous:View,tracked:Vector3|null=null
  controls.minDistance=.18
  const read=():View=>({eye:camera.position.clone(),aim:controls.target.clone()})
  const eligible=()=>!inside && controls.enabled && !controls.autoRotate && !document.hidden
  const subjects=():Subject=>subject?[subject]:null
  function apply(v:View){
    camera.position.copy(v.eye)
    controls.target.copy(v.aim)
    camera.lookAt(v.aim)
    invalidate()
  }
  function input(){
    const down=new Set([...keys,...pointers.values()])
    for(const b of directions)b.classList.toggle('held',down.has(b.dataset.cameraKey!))
    return down
  }
  function release(){
    keys.clear();pointers.clear();input()
  }
  function expanded(show:boolean){
    pad.hidden=!show
    toggle.setAttribute('aria-expanded',String(show))
    if(!show)release()
  }
  function sync(){
    focus.disabled=!selected.value || selected.disabled
    const caption=subject?'跟随 '+(groups[subject]?.userData.label??names[subject as ModuleId]):'WASD 移动 · Q/E 升降'
    if(i18n.source(info)!==caption)i18n.text(info, caption)
    info.classList.toggle('following',!!subject)
  }
  function cut(){
    release()
    controls.maxDistance=camera.far*.86
    // Flush residual OrbitControls damping before restoring a saved view.
    const v=read()
    controls.enableDamping=false
    controls.update()
    controls.enableDamping=true
    apply(v)
    snap=true
    tracked=null
  }
  function overview(id:string|null,initial?:Vector3){
    lost=false
    subject=id
    sync()
    const box=world.bounds(subjects(),!!id)
    if(box.isEmpty())return
    const aim=box.getCenter(new Vector3())
    function fit(direction:Vector3){
      // Fit the projected corners, including the near side of the box.
      const right=camera.up.clone().cross(direction).normalize()
      const up=direction.clone().cross(right),v=new Vector3()
      const tan=.86*Math.tan(camera.getEffectiveFOV()*Math.PI/360)
      let d=4
      for(let i=0;i<8;i++){
        v.set((i&1?box.min:box.max).x,(i&2?box.min:box.max).y,(i&4?box.min:box.max).z).sub(aim)
        d=Math.max(d,v.dot(direction)+Math.max(Math.abs(v.dot(right))/camera.aspect,Math.abs(v.dot(up)))/tan)
      }
      const eye=aim.clone().addScaledVector(direction,Math.min(d,distanceLimit(world.bounds(subjects()),camera)))
      return {eye:world.recover(eye),aim}
    }
    let shot=fit(initial??(id?camera.position.clone().sub(controls.target).normalize():homeDirection))
    if(id&&!world.unobscured(shot.eye,aim,id)){
      // In particular, the radial spacecraft is behind the node when
      // viewed from the default zenith side.
      for(const dir of [homeDirection,new Vector3(.48,1,.45),new Vector3(0,0,1),
        new Vector3(0,0,-1),new Vector3(1,0,0),new Vector3(-1,0,0)]){
        const candidate=fit(dir.clone().normalize())
        if(world.unobscured(candidate.eye,aim,id)){shot=candidate;break}
      }
    }
    apply(shot)
    cut()
  }
  function frame(id:string|null,initial?:Vector3){
    if(!eligible())return
    player.takeCamera()
    clearInspection()
    world.update(groups,station,eyeRadius(camera),false)
    overview(id,initial)
  }
  toggle.onclick=()=>expanded(!!pad.hidden)
  focus.onclick=()=>frame(selected.value)
  el('camera-home').onclick=()=>frame(null)

  window.addEventListener('keydown',e=>{
    if(!eligible()||typing(e.target)||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||document.querySelector('dialog[open]'))return
    if(!/^Key[WASDQE]$/.test(e.code))return
    e.preventDefault()
    if(e.repeat)return
    player.takeCamera()
    keys.add(e.code);input()
  })
  window.addEventListener('keyup',e=>{if(keys.delete(e.code))input()})
  window.addEventListener('blur',release)
  document.addEventListener('visibilitychange',release)
  document.addEventListener('focusin',e=>{if(typing(e.target)||document.querySelector('dialog[open]'))release()})
  for(const b of directions){
    const code=b.dataset.cameraKey!
    b.onpointerdown=e=>{
      if(!eligible()||e.button!==0)return
      e.preventDefault()
      player.takeCamera()
      b.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId,code);input()
    }
    const end=(e:PointerEvent)=>{
      if(pointers.delete(e.pointerId))input()
      if(b.hasPointerCapture(e.pointerId))b.releasePointerCapture(e.pointerId)
    }
    b.onpointerup=b.onpointercancel=b.onlostpointercapture=end
    b.onpointermove=e=>{
      if(!pointers.has(e.pointerId))return
      const box=b.getBoundingClientRect()
      if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)end(e)
    }
    // Keyboard and screen-reader button activation also work without holding.
    b.onclick=e=>{
      if(!e.detail&&eligible()){player.takeCamera();apply(move(read(),new Set([code]),.10))}
    }
  }
  function move(v:View,down:Set<string>,dt:number){
    const count=(positive:string,negative:string)=>Number(down.has('Key'+positive))-Number(down.has('Key'+negative))
    const delta=new Vector3(count('D','A'),count('E','Q'),count('S','W')).normalize()
    const distance=v.eye.distanceTo(v.aim)
    const speed=Math.min(34,Math.max(.75,.52*distance),1+world.clearance(v.eye)*1.5)
    delta.multiplyScalar(speed*dt)
    const depth=delta.z
    delta.z=0
    const next=shift(v,delta.applyQuaternion(camera.quaternion))
    const back=v.eye.clone().sub(v.aim).normalize()
    next.eye.addScaledVector(back,depth)
    // Allow travel past an empty pivot without ever flipping the sightline.
    if(distance+depth<.35 && depth<0)next.aim.addScaledVector(back,distance+depth-.35)
    return next
  }
  function update(dt:number,dirty:boolean){
    if(!eligible()&&(keys.size||pointers.size))release()
    if(!dirty&&!snap&&!keys.size&&!pointers.size)return
    world.update(groups,station,eyeRadius(camera),!snap)
    const automatic=player.automatic()
    if(subject&&!groups[subject]?.visible){
      subject=null
      tracked=null
      lost=true
    }
    if(lost&&!automatic)overview(null)
    sync()
    const action=player.action()
    const target:Subject=action?['Tianhe',action]:automatic?null:subjects()
    const box=world.bounds(target)
    if(box.isEmpty()){snap=false;return}
    const center=box.getCenter(new Vector3())
    const limit=distanceLimit(box,camera)
    // Reserve the full camera range for automatic establishing shots.
    controls.maxDistance=automatic?camera.far*.86:Math.min(camera.far*.84,limit*1.4)
    const original=read()
    let wanted=original
    const anchor=subject&&!automatic?world.bounds(subjects(),true).getCenter(new Vector3()):null
    if(controls.enabled){
      if(tracked&&anchor)wanted=shift(wanted,anchor.clone().sub(tracked))
      tracked=anchor
    }
    if(keys.size||pointers.size)wanted=move(wanted,input(),Math.min(.05,Math.max(0,dt)))
    let final=wanted
    if(previous&&!snap){
      // Resolve model motion first. A distant moving wing must never
      // cause a wheel gesture to bypass a nearer, stationary hull.
      const moving=world.sweep(previous.eye,previous.eye,true)
      let start=previous
      if(moving.time<1){
        const eye=world.recover(moving.eye)
        start=shift(previous,eye.clone().sub(previous.eye))
        if(!changed(previous,wanted))wanted=start
      }else{
        const safe=world.recover(previous.eye)
        if(safe!==previous.eye)start=shift(previous,safe.clone().sub(previous.eye))
      }
      if(automatic){
        // Keep the action in view even if a moving part blocks a dolly.
        const sweep=world.sweep(start.eye,wanted.eye)
        final={eye:sweep.eye,aim:wanted.aim}
      }else{
        final=changed(start,wanted)?constrain(world,camera,target,start,wanted):start
      }
    }
    if(!automatic && final.eye.distanceTo(center)>limit+.001){
      const eye=final.eye.clone().sub(center).setLength(limit*.99).add(center)
      final={eye,aim:center}
    }
    final={eye:world.recover(final.eye),aim:final.aim}
    if(!world.visible(final,camera,target)){
      final.aim=world.nearestMark(final,target)
      if(subject && !automatic && !world.visible(final,camera,target)){
        overview(subject)
        final=read()
      }
    }
    if(changed(original,final))apply(final)
    previous=final
    snap=false
  }

  toolbar.hidden=false
  return {
    sync,update,release,cut,frame,
    use(next:Record<string,Object3D>,menu:HTMLSelectElement){
      groups=next;selected=menu;subject=null;lost=false;cut();sync()
    },
    inspect(){subject=null;sync();cut()},
    inside(active:boolean){
      inside=active;toolbar.hidden=active
      expanded(false)
      if(!active)cut()
    },
  }
}
