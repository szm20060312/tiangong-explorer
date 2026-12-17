import * as i18n from './i18n/ui.ts'
import * as THREE from 'three'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { collides } from './collision'
import { component, connect, detach, matrix, names, owner, portNames, pose, preset, solve,
  type Frames, type Layout, type ModuleId, type Port, type PresetId } from './layout'
import type { CraftChange } from './transition'
import { currentGuideFit, guideFit, setGuideFit } from './docking-guides'
import { previewClamps } from './dock-contacts'

export function assemblyEditor(station:THREE.Object3D, groups:Record<ModuleId,THREE.Object3D>,
  frames:Frames, orbit:OrbitControls, canvas:HTMLCanvasElement, render:(state:Layout)=>void,
  invalidate:()=>void) {
  const el = <T extends HTMLElement>(id:string) => document.getElementById(id) as T
  const btn = (id:string) => el<HTMLButtonElement>(id)
  const menu = (id:string) => el<HTMLSelectElement>(id)
  const panel=el('assembly'), message=el<HTMLOutputElement>('operation')
  const own=menu('own-port'), target=menu('target-port')
  const ports=Object.keys(frames) as Port[]
  const ghost=new THREE.Group()
  const tint=new THREE.MeshBasicMaterial({color:0x65e8ff,transparent:true,opacity:.38,depthWrite:false})
  const previewModels = new Map<ModuleId, THREE.Object3D>()
  const handle=new THREE.Group()
  const gizmo=new TransformControls(orbit.object,canvas)
  gizmo.addEventListener('change',invalidate)
  gizmo.setSize(.65)
  station.add(ghost,handle,gizmo.getHelper())
  let state=preset('tee'), selected:ModuleId|null=null
  let draft:Layout|null=null
  let restorePeer:(()=>void)|undefined
  let inspecting=false
  function cancel() {
    restorePeer?.()
    restorePeer=undefined
    invalidate()
    ghost.clear()
    draft=null
    btn('confirm').disabled=btn('cancel').disabled=true
  }
  function movableRoot() {
    if (!selected) return
    const members=component(state,selected)
    if (!members.has('Tianhe')) return [...members].find(id=>state.roots[id])
  }
  function refresh() {
    invalidate()
    i18n.text(el('assembly-title'), selected?names[selected]+' · 选择接口后调整连接':'请从画面或舱段列表中选择要操作的舱段')
    const current=own.value, dest=target.value
    own.replaceChildren(); target.replaceChildren()
    for (const p of ports.filter(p=>state.present.includes(owner(p)))) {
      const edge=state.links.find(l=>l.host===p || l.guest===p)
      const occupant=edge && owner(edge.host===p?edge.guest:edge.host)
      const option=i18n.option(names[owner(p)]+' · '+portNames[p]+(occupant?'（'+names[occupant]+'占用）':''), p)
      if (owner(p)===selected) own.add(option)
      else target.add(option)
    }
    if ([...own.options].some(o=>o.value===current)) own.value=current
    if ([...target.options].some(o=>o.value===dest)) target.value=dest
    btn('detach').disabled=!state.links.some(l=>l.host===own.value || l.guest===own.value)
    btn('preview').disabled=!own.value || !target.value
    btn('take-out').hidden=state.present.includes('Mengtian')
    const root=movableRoot()
    for (const id of ['minus','plus','rotate']) btn(id).disabled=!root
    if (!gizmo.dragging) {
      gizmo.detach()
      if (!panel.hidden && root && !inspecting) {
        matrix(state.roots[root]!).decompose(handle.position,handle.quaternion,handle.scale)
        gizmo.attach(handle)
      }
    }
  }
  function commit(next:Layout,notice:string) {
    cancel()
    state=next
    render(state)
    refresh()
    i18n.text(message, notice)
  }
  function run(action:()=>void) {
    try { action() } catch(error) { cancel(); i18n.text(message, error instanceof Error?error.message:String(error)) }
  }
  function step(direction:number,rotate:boolean) {
    const root=movableRoot()
    if (!root) return
    const transform=matrix(state.roots[root]!)
    const axis=new THREE.Vector3()
    axis.setComponent(['X','Y','Z'].indexOf(menu('axis').value),1)
    const p=new THREE.Vector3(), q=new THREE.Quaternion(), scale=new THREE.Vector3()
    transform.decompose(p,q,scale)
    if (rotate) q.premultiply(new THREE.Quaternion().setFromAxisAngle(axis,Math.PI/12))
    else p.addScaledVector(axis,2*direction)
    commit({...state,presetId:null,roots:{...state.roots,[root]:pose(transform.compose(p,q,scale))}},'已移动或转动游离组合')
  }
  btn('minus').onclick=()=>step(-1,false)
  btn('plus').onclick=()=>step(1,false)
  btn('rotate').onclick=()=>step(1,true)
  gizmo.addEventListener('dragging-changed', event=>{
    orbit.enabled=!event.value
    if (!event.value) refresh()
  })
  gizmo.addEventListener('objectChange',()=>{
    const root=movableRoot()
    if (!root) return
    handle.updateMatrix()
    commit({...state,presetId:null,roots:{...state.roots,[root]:pose(handle.matrix)}},'已移动游离组合')
  })
  btn('detach').onclick=()=>run(()=>commit(detach(state,own.value as Port,frames),'端口已释放，可移动游离组合'))
  btn('take-out').onclick=()=>{
    if (state.present.includes('Mengtian')) return
    commit({...state,presetId:null,present:[...state.present,'Mengtian'],
      roots:{...state.roots,Mengtian:{translation:[20,14,10],rotation:[0,0,0,1]}}},'已取出梦天')
  }
  function propose() {
    const host=target.value as Port, guest=own.value as Port
    const roll=menu('roll').value
    const twist=roll==='auto' && [host,guest].includes('Tianhe/forward')
      ? ([host,guest].includes('Wentian/dock')?-90:90) : roll==='auto'?0:Number(roll)
    const moving=component(state,owner(guest))
    const mobile=moving.has('Tianhe')?component(state,owner(host)):moving
    for (const offset of roll==='auto' ? [0,90,-90,180] : [0]) {
      const next=connect(state,host,guest,twist+offset)
      const positions=solve(next,frames)
      if (!collides(positions,mobile)) return {next,mobile,positions}
    }
    throw new Error('舱体或太阳翼相交，请更换接口或滚转角度')
  }
  btn('preview').onclick=()=>run(()=>{
    cancel()
    const {next,mobile,positions}=propose()
    const link=next.links.at(-1)!
    const [movingPort,peerPort]=mobile.has(owner(link.guest))?[link.guest,link.host]:[link.host,link.guest]
    const peerId=owner(peerPort),peer=groups[peerId],prior=currentGuideFit(peer)
    setGuideFit(peer,guideFit(next,peerId))
    previewClamps(peer,peerPort,true)
    restorePeer=()=>{setGuideFit(peer,prior);previewClamps(peer,peerPort,false)}
    for (const id of mobile) {
      let copy = previewModels.get(id)
      if (!copy) {
        copy = groups[id].clone()
        copy.traverse(object => {
          if (object instanceof THREE.Mesh) object.material = tint
          if (object.name.startsWith('Surface_')) object.visible = false
        })
        previewModels.set(id, copy)
      }
      positions.get(id)!.decompose(copy.position,copy.quaternion,copy.scale)
      setGuideFit(copy,guideFit(next,id))
      if(id===owner(movingPort))previewClamps(copy,movingPort,true)
      ghost.add(copy)
    }
    draft=next
    btn('confirm').disabled=btn('cancel').disabled=false
    i18n.text(message, '青色模型显示接合后的姿态')
  })
  btn('confirm').onclick=()=>run(()=>{ if (draft) commit(propose().next,'已接合，端口占用已更新') })
  function cancelFeedback() { cancel();i18n.text(message, '选择接口后可预览') }
  btn('cancel').onclick=cancelFeedback
  for (const control of [own,target,menu('roll')]) control.onchange=()=>{cancelFeedback();refresh()}
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape' && draft && !document.querySelector('dialog[open]')) cancelFeedback()
  })
  btn('tools').disabled=false
  btn('tools').onclick=()=>{
    panel.hidden=!panel.hidden
    btn('tools').setAttribute('aria-expanded',String(!panel.hidden))
    cancel();refresh()
  }
  return {
    ready(){
      if(!draft)return true
      i18n.text(message, '请先确认或取消对接预览')
      btn('confirm').focus()
      return false
    },
    suspend() {cancel();gizmo.detach()},
    inside(active:boolean) { gizmo.enabled=!active },
    select(id:ModuleId|null) {
      if (selected!==id) {cancelFeedback();selected=id}
      refresh()
    },
    show(id:PresetId) {commit(preset(id),'已载入历史构型')},
    showCraft({craft,visible,after}:CraftChange) {
      commit(after,names[craft]+(visible?'已停靠':'已撤下'))
    },
    inspect(active:boolean) { inspecting=active;refresh() },
    pickingEnabled:()=>!gizmo.dragging && (!gizmo.enabled || !gizmo.object || !gizmo.axis),
  }
}
