import * as i18n from './i18n/ui.ts'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { cabinPorts, names, portNames, solve, type Frames, type Layout, type CabinId, type CabinPort } from './layout'
import { parentId as owner, localId, resolveLayout, type LayoutV2, type Connection } from './workspace'
type ModuleId=string
type Port=string
import { observations } from './observations'
import {catalog,extraFrame,extraIds,isExtra,type ExtensionId} from './catalog'
import type {DeviceBridge} from './cabin/devices'
import type {cabinEquipment} from './cabin/equipment'
import './cabin/panel.css'

type RoomModel=CabinId|ExtensionId
const roomBasis:Record<string,T.Matrix4> = {
  ...Object.fromEntries(extraIds.map(id=>[id,new T.Matrix4().makeRotationX(Math.PI/2)])),
  Tianhe:new T.Matrix4().makeRotationX(Math.PI/2),
  Wentian:new T.Matrix4().makeRotationY(Math.PI/2),
  Mengtian:new T.Matrix4().makeRotationY(-Math.PI/2),
}
function dispose(room:T.Object3D) {
  const materials=new Set<T.Material>(), geometries=new Set<T.BufferGeometry>()
  room.traverse(o=>{if(o instanceof T.Mesh){
    if(o instanceof T.InstancedMesh)o.dispose()
    geometries.add(o.geometry)
    for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m)
  }})
  geometries.forEach(g=>g.dispose())
  materials.forEach(m=>{
    if(m instanceof T.MeshStandardMaterial&&m.map){
      m.map.dispose()
      if(typeof ImageBitmap!=='undefined'&&m.map.image instanceof ImageBitmap)m.map.image.close()
    }
    m.dispose()
  })
  room.removeFromParent()
}

export function interiorViewer(canvas:HTMLCanvasElement, assets:string, frames:Frames,
  onMode:(inside:boolean,resetView?:boolean)=>void) {
  const el=<E extends HTMLElement>(id:string)=>document.getElementById(id) as E
  const button=(id:string)=>el<HTMLButtonElement>(id)
  const panel=el('room-panel'), note=el<HTMLOutputElement>('room-status')
  el('viewport').append(panel)
  const scroll=panel.querySelector<HTMLElement>('.room-scroll')!
  const jump=button('cabin-jump'),equipmentPanel=el<HTMLDetailsElement>('cabin-tools')
  jump.onclick=()=>{
    if(jump.getAttribute('aria-controls')==='room-walk'){scroll.scrollTop=0;return}
    equipmentPanel.open=true
    equipmentPanel.scrollIntoView({block:'start'})
  }
  scroll.addEventListener('scroll',()=>{
    const lower=scroll.scrollTop>scroll.clientHeight*.25
    if((jump.getAttribute('aria-controls')==='room-walk')===lower)return
    i18n.text(jump, lower?'舱门':'设备')
    i18n.attr(jump, 'title', lower?'返回参观与舱门':'查看舱内设备与物品')
    jump.setAttribute('aria-controls',lower?'room-walk':'cabin-tools')
  },{passive:true})
  function expand(show:boolean){
    panel.classList.toggle('collapsed',!show)
    button('room-toggle').setAttribute('aria-expanded',String(show))
    i18n.text(button('room-toggle'), show?'收起':'展开')
    i18n.attr(button('room-toggle'), 'title', (show?'收起':'展开')+'操作面板')
  }
  button('room-toggle').onclick=()=>expand(panel.classList.contains('collapsed'))
  const portSelect=el<HTMLSelectElement>('room-port')
  const observe=el<HTMLSelectElement>('observation')
  const stage=new T.Scene(), camera=new T.PerspectiveCamera(68,1,.035,100)
  stage.background=new T.Color(0x253039)
  const ambient=new T.HemisphereLight(0xf0f6ff,0xc6d3df,1.42)
  stage.add(ambient)
  const key=new T.DirectionalLight(0xfff6df,1.05)
  key.position.set(.3,1,.5)
  stage.add(key)
  const light=new T.PointLight(0xfff8ef,3.2,9)
  light.position.set(-.28,.47,.06)
  camera.add(light);stage.add(camera)
  const loader=new GLTFLoader()
  const rooms=new Map<ModuleId,T.Object3D>(), pending=new Map<ModuleId,Promise<void>>()
  const doors=new Map<Port,T.Mesh>(), open=new Set<Port>()
  const oppositeLids=new Map<Port,T.Mesh>()
  const travel=new Map<Port,number>()
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  const keys=new Set<string>()
  const velocity=new T.Vector3()
  const mobility=el<HTMLSelectElement>('cabin-mode')
  const grip=button('cabin-grip')
  let attached=false
  let equipment:ReturnType<typeof cabinEquipment>|undefined,scope='preview',adapter:DeviceBridge|undefined
  function stop(){
    velocity.setScalar(0);keys.clear();attached=false
    i18n.text(el('cabin-advice'), '')
    panel.querySelectorAll('.held').forEach(key=>key.classList.remove('held'))
    i18n.text(el('cabin-speed'), '0.00 m/s')
    i18n.text(grip, '抓扶手');grip.setAttribute('aria-pressed','false')
  }
  function push(){
    if(!current)return
    const p=camera.position
    const away=new T.Vector3(-p.x,-p.y,0)
    if(Math.abs(p.x)<.55&&Math.abs(p.y)<.65&&!attached){
      i18n.text(el('cabin-advice'), i18n.text(note, '靠近扶手或舱壁再推离'));return
    }
    stop()
    mobility.value='inertia'
    velocity.copy(away.normalize()).multiplyScalar(.75)
  }
  button('cabin-stop').onclick=stop
  button('cabin-push').onclick=push
  button('cabin-find').onclick=()=>{stop();equipment?.locate()}
  mobility.onchange=stop
  grip.onclick=()=>{
    if(attached){stop();return}
    const rail=equipment?.nearestRail()
    if(!rail||rail.distanceTo(camera.position)>1.05){
      i18n.text(el('cabin-advice'), i18n.text(note, '靠近顶角或底角的蓝色扶手'));return
    }
    stop();attached=true
    grip.setAttribute('aria-pressed','true');i18n.text(grip, '松开扶手')
    i18n.text(note, '已固定在扶手旁，可环顾或推离')
  }
  let generation=0, current:ModuleId|null=null, entering=false, layout:{links:Connection[]}
  let windowView:((room:T.Object3D,model:string,basis:T.Matrix4,camera:T.PerspectiveCamera)=>void)|undefined
  let custom:LayoutV2|undefined
  const item=(id:string)=>custom?.instances.find(i=>i.id===id)
  const model=(id:string)=>(item(id)?.model??id) as RoomModel
  const label=(id:string)=>item(id)?.name??names[id as CabinId]
  const original=(port:string)=>(model(owner(port))+'/'+localId(port)) as CabinPort
  let ports:string[]=cabinPorts
  const moved=(p:string)=>item(owner(p))?.ports.some(q=>q.id===localId(p))
  let worlds:Map<string,T.Matrix4>
  let drag:{id:number;x:number;y:number}|null=null
  const visibleRooms=new Set<ModuleId>()
  function coord(port:Port){
    const k=model(owner(port))
    return roomBasis[k].clone().invert().multiply(isExtra(k)?extraFrame(k,localId(port)):frames[original(port)])
  }
  function portLabel(port:string){
    const k=model(owner(port))
    return isExtra(k)?catalog[k].ports.find(p=>p.id===localId(port))!.name:portNames[original(port)]
  }
  const endWall:Record<string,number> = {
    ...Object.fromEntries(extraIds.map(id=>[id,catalog[id].shape==='capsule'?2.55:catalog[id].roomLength])),
    Tianhe: -new T.Vector3().setFromMatrixPosition(coord('Tianhe/forward')).z - camera.near,
    Wentian: 13.6 - .19, Mengtian: 14.2 - .19,
  }
  const selectedPort=()=>portSelect.value as Port
  function peer(port:Port) {
    const edge=layout.links.find(e=>e.host===port || e.guest===port)
    const other=edge && (edge.host===port ? edge.guest : edge.host)
    return moved(port)||!other||moved(other)?null:ports.find(p=>p===other)??null
  }
  function canPass(port:Port) {
    const next=peer(port)
    return !!next && open.has(port) && open.has(next) && rooms.has(owner(next))
      &&travel.get(port)===1&&travel.get(next)===1
  }
  function doorStatus(port:Port) {
    const other=peer(port)
    if (!other) return '当前端口未连接'
    if (!open.has(port)) return '本侧舱门关闭'
    if (!open.has(other)) return '本侧舱门已打开，对侧舱门关闭'
    return canPass(port)?'双侧门已打开，可以穿舱':rooms.has(owner(other))?'舱门正在打开':'正在载入邻舱'
  }
  function buildFrames(id:ModuleId,room:T.Object3D) {
    for(const p of ports.filter(p=>owner(p)===id)) {
      const frame=new T.Group()
      coord(p).decompose(frame.position,frame.quaternion,frame.scale)
      const side=(model(id)==='Tianhe'&&original(p)!=='Tianhe/forward')||
        (isExtra(model(id))&&!['dock','end'].includes(localId(p)))
      const w=side?1.44:1.67,h=side?.89:1.44
      const shape=new T.Shape()
      shape.moveTo(-w,-h);shape.lineTo(w,-h);shape.lineTo(w,h);shape.lineTo(-w,h);shape.closePath()
      const hole=new T.Path();hole.absarc(0,0,.79,0,Math.PI*2,true);shape.holes.push(hole)
      frame.add(new T.Mesh(new T.ShapeGeometry(shape,48),new T.MeshStandardMaterial({color:0xdadfdc,side:T.DoubleSide})))
      const rim=new T.Mesh(new T.TorusGeometry(.82,.055,10,64),new T.MeshStandardMaterial({color:0x778684,metalness:.35}))
      rim.position.z=-.055;frame.add(rim)
      const trim=new T.MeshStandardMaterial({color:0x466582,metalness:.28})
      const alloy=new T.MeshStandardMaterial({color:0xdbdedf,metalness:.32})
      const gasket=new T.Mesh(new T.TorusGeometry(.775,.016,8,64),trim)
      gasket.position.z=-.057;frame.add(gasket)
      const bolts=new T.InstancedMesh(new T.CylinderGeometry(.023,.026,.026,6).rotateX(Math.PI/2),alloy,24)
      for(let i=0;i<24;i++){
        const a=i*Math.PI/12
        bolts.setMatrixAt(i,new T.Matrix4().makeTranslation(.818*Math.cos(a),.818*Math.sin(a),-.111))
      }
      frame.add(bolts)
      const lid=new T.Mesh(new T.CircleGeometry(.80,64),new T.MeshStandardMaterial({color:0x99a9ad,side:T.DoubleSide}))
      const lip=new T.Mesh(new T.TorusGeometry(.655,.038,8,48),alloy)
      lip.position.z=-.024
      lid.add(lip)
      const wheel=new T.Mesh(new T.TorusGeometry(.252,.023,8,48),trim)
      wheel.position.z=-.12
      const hub=new T.Mesh(new T.CylinderGeometry(.088,.105,.134,24).rotateX(Math.PI/2),alloy)
      hub.position.z=-.073
      lid.add(wheel,hub)
      for(let i=0;i<3;i++){
        const handle=new T.Mesh(new T.BoxGeometry(.52,.032,.032),trim)
        handle.rotation.z=i*Math.PI/3;handle.position.z=-.118;lid.add(handle)
      }
      // Show the far face while the neighbouring room is closed or loading.
      const opposite=lid.clone(false)
      opposite.position.z=.045;frame.add(opposite);oppositeLids.set(p,opposite)
      lid.position.z=-.045;frame.add(lid);doors.set(p,lid)
      travel.set(p,0)
      room.add(frame)
    }
  }
  function refresh() {
    if (!current) return
    const own=selectedPort(), next=peer(own)
    i18n.text(button('door-own'), open.has(own)?'关闭本侧舱门':'打开本侧舱门')
    i18n.text(button('door-peer'), next && open.has(next)?'关闭对侧舱门':'打开对侧舱门')
    button('door-own').setAttribute('aria-pressed',String(open.has(own)))
    button('door-peer').setAttribute('aria-pressed',String(!!next && open.has(next)))
    button('door-own').disabled=button('door-peer').disabled=!next
    button('cross').disabled=!canPass(own)
    const route=el('room-route')
    const message=next?'通往'+label(owner(next))+' · '+(canPass(own)?'可以穿舱':
      open.has(own)&&open.has(next)?'正在开启通道':'两侧舱门打开后可通行'):'此处没有可通行的邻舱'
    if(i18n.source(route)!==message)i18n.text(route, message)
    route.classList.toggle('ready',canPass(own))
    visibleRooms.clear()
    visibleRooms.add(current)
    for(const [p,lid] of doors) {
      const paired=peer(p)
      lid.visible=travel.get(p)!<1
      oppositeLids.get(p)!.visible=!!paired && open.has(p) && !canPass(p) && !rooms.has(owner(paired))
      if(paired&&rooms.has(owner(paired))&&owner(p)===current&&open.has(p))visibleRooms.add(owner(paired))
      if(owner(p)===current && paired && canPass(p))visibleRooms.add(owner(paired))
    }
    const inv=worlds.get(current)!.clone().multiply(roomBasis[model(current)]).invert()
    for(const [id,room] of rooms) {
      room.visible=visibleRooms.has(id) && worlds.has(id)
      if(room.visible) {
        const relative=inv.clone().multiply(worlds.get(id)!).multiply(roomBasis[model(id)])
        relative.decompose(room.position,room.quaternion,room.scale)
      }
    }
    const heading=el('room-name'),name=label(current)
    if(i18n.sourceAttr(heading, 'title')!==name||!heading.firstElementChild){
      const caption=document.createElement('span')
      i18n.text(caption, '教学内景')
      i18n.attr(heading, 'title', name);heading.replaceChildren(i18n.part(name),caption)
    }
  }
  async function load(id:ModuleId) {
    if(rooms.has(id))return
    if(pending.has(id))return pending.get(id)
    const epoch=generation
    const task=loader.loadAsync(assets+'interior/'+model(id)+'.glb').then(file=>{
      if(epoch!==generation) {dispose(file.scene);return}
      buildFrames(id,file.scene);equipment?.add(file.scene,model(id),id)
      rooms.set(id,file.scene);stage.add(file.scene)
      refresh()
    }).finally(()=>{if(epoch===generation)pending.delete(id)})
    pending.set(id,task)
    return task
  }
  function switchRoom(id:ModuleId,port?:Port) {
    current=id
    equipment?.enter(id,model(id),label(id))
    portSelect.replaceChildren(...ports.filter(p=>owner(p)===id).map(p=>i18n.option(portLabel(p), p)))
    portSelect.value=port??(model(id)==='Tianhe'?id+'/wentianSide':id+'/dock')
    observe.replaceChildren(i18n.option('选择观察点', ''),
      ...observations[model(id)].map((o,i)=>i18n.option(o.name, String(i))))
    el<HTMLAnchorElement>('room-source').hidden=true
    refresh()
    const epoch=generation
    for(const p of ports.filter(p=>owner(p)===id)) {
      const n=peer(p)
      if(!n || !open.has(p) || !open.has(n) || rooms.has(owner(n)))continue
      void load(owner(n)).catch(()=>{
        if(epoch===generation && current===id && peer(p)===n) {
          open.delete(n);refresh()
          if(selectedPort()===p) i18n.text(note, '邻舱载入失败，再次打开对侧舱门可重试')
        }
      })
    }
  }
  function leave(resetView=false) {
    generation++;entering=false;current=null;drag=null;keys.clear()
    stop();equipment?.leave()
    rooms.forEach(dispose);rooms.clear();pending.clear();doors.clear();oppositeLids.clear();travel.clear()
    panel.hidden=true;button('enter').disabled=false
    onMode(false,resetView)
  }
  async function enter(id='Tianhe') {
    if(entering || current)return
    expand(true)
    scroll.scrollTop=0
    entering=true;panel.hidden=false;button('enter').disabled=true
    const epoch=generation
    i18n.text(el('room-name'), label(id)+' · 载入中')
    i18n.attr(el('room-name'), 'title', '')
    i18n.text(note, '正在载入'+label(id)+'内景')
    el('room-walk').hidden=true
    try {
      if(!equipment){
        const {cabinEquipment}=await import('./cabin/equipment')
        if(epoch!==generation)return
        equipment=cabinEquipment(camera,ambient,key,light,note,
          room=>[...open].some(p=>owner(p)===room))
        equipment.selectContext(scope,adapter)
      }
      stop()
      await load(id)
      if(epoch!==generation)return
      switchRoom(id)
      const start=model(id)==='Tianhe'?11:1.5
      camera.position.set(0,0,-start);camera.lookAt(0,0,-start-4)
      el('room-walk').hidden=false;onMode(true)
      i18n.text(note, matchMedia('(pointer:coarse),(max-width:840px)').matches?'拖动环顾，长按移动。双门打开后可穿舱。':'拖动画面环顾，按住方向按钮或 WASD 移动')
    }catch{if(epoch===generation){i18n.text(el('room-name'), label(id)+' · 加载失败');i18n.text(note, '内景加载失败，可重试或返回舱外');button('enter').disabled=false}}
    finally{if(epoch===generation)entering=false}
  }
  function facePort() {
    stop()
    const p=selectedPort(),frame=coord(p)
    camera.position.set(0,0,-.8).applyMatrix4(frame)
    camera.lookAt(new T.Vector3().setFromMatrixPosition(frame));camera.updateMatrixWorld()
  }
  async function door(which:'own'|'peer') {
    const p=selectedPort(),n=peer(p)
    if(!current || !n)return
    const id=which==='own'?p:n
    if(equipment&&!equipment.door(id,!open.has(id)))return
    if(open.has(id)) open.delete(id);else open.add(id)
    refresh()
    i18n.text(note, doorStatus(p))
    const epoch=generation
    const here=current
    try{
      if(open.has(p) && open.has(n)) await load(owner(n))
      if(epoch!==generation || current!==here || peer(p)!==n)return
      refresh()
      if(selectedPort()===p) i18n.text(note, doorStatus(p))
    }catch{
      if(epoch!==generation || current!==here || peer(p)!==n)return
      open.delete(n);refresh()
      if(selectedPort()===p) i18n.text(note, '邻舱载入失败，再次打开对侧舱门可重试')
    }
  }
  function cross(port:Port) {
    const next=peer(port)
    if(!current || !next || !canPass(port))return
    const dest=owner(next)
    const fromWorld=worlds.get(current)!.clone().multiply(roomBasis[model(current)])
    const into=worlds.get(dest)!.clone().multiply(roomBasis[model(dest)]).invert().multiply(fromWorld)
    const rotate=new T.Quaternion().setFromRotationMatrix(into)
    camera.quaternion.premultiply(rotate).normalize()
    velocity.applyQuaternion(rotate)
    camera.position.applyMatrix4(into)
    const target=coord(next), local=camera.position.clone().applyMatrix4(target.clone().invert())
    local.z=-Math.max(.025,Math.abs(local.z));camera.position.copy(local.applyMatrix4(target))
    switchRoom(dest,next);i18n.text(note, '已进入'+label(dest))
  }
  function move(delta:T.Vector3) {
    if(!current)return
    const old=camera.position, next=old.clone().add(delta)
    for(const p of ports.filter(p=>owner(p)===current)) {
      const frame = coord(p)
      const inv = frame.clone().invert()
      const a = old.clone().applyMatrix4(inv), b = next.clone().applyMatrix4(inv)
      const throat=isExtra(model(current))&&!['end','dock'].includes(localId(p))?1.94:1.1
      if (a.z > 0 || b.z < -throat || Math.hypot(b.x,b.y) >= .62) continue
      if (b.z < 0) { old.copy(next); return }
      if (canPass(p)) { old.copy(next); cross(p); return }
      b.z = -.15
      old.copy(b.applyMatrix4(frame))
      return
    }
    const start=model(current)==='Tianhe'?.82:.0
    const cabin=model(current)
    const s=T.MathUtils.clamp(-next.z,start,endWall[cabin])
    let half=s<1.1 || (model(current)==='Tianhe' && s>12)?1.43:1.04
    if((model(current)==='Wentian' && Math.abs(s-6.3)<.85)||(model(current)==='Tianhe'&&Math.abs(s-9.6)<.85)) half=.77
    if(cabin==='Tianhe'&&Math.abs(s-3.8)<.45&&next.x>0)half=.89
    if(cabin==='Tianhe'&&Math.abs(s-7.85)<.48&&next.x<0)half=.86
    if(cabin==='Wentian'&&s>12.05)half=.96
    if(cabin==='Mengtian'&&s>11.32)half=.98
    const floor=cabin==='Mengtian' && s>9.2 ? -.79 : -1.12
    next.set(T.MathUtils.clamp(next.x,-half,half),T.MathUtils.clamp(next.y,floor,1.12),-s)
    if((cabin==='Wentian'&&Math.abs(s-12.35)<.24)||(cabin==='Mengtian'&&Math.abs(s-11.65)<.22)){
      const k=Math.min(1,.995/Math.max(.001,Math.hypot(next.x,next.y)))
      next.x*=k;next.y*=k
    }
    for(const p of ports.filter(p=>owner(p)===current)) {
      const frame=coord(p), local=next.clone().applyMatrix4(frame.clone().invert())
      if(Math.hypot(local.x,local.y)<1.0 && local.z>-.15 && !canPass(p)) {
        local.z=-.15;next.copy(local.applyMatrix4(frame))
      }
    }
    old.copy(next)
  }
  button('enter').onclick=()=>void enter();button('exit').onclick=()=>leave()
  button('approach').onclick=facePort
  button('door-own').onclick=()=>void door('own');button('door-peer').onclick=()=>void door('peer')
  button('cross').onclick=()=>{if(canPass(selectedPort())){
    facePort()
    camera.position.set(0,0,-.22).applyMatrix4(coord(selectedPort()))
    cross(selectedPort())
  }}
  portSelect.onchange=()=>{refresh();i18n.text(note, doorStatus(selectedPort()))}
  observe.onchange=()=>{
    if(!current)return
    const source=el<HTMLAnchorElement>('room-source')
    if(!observe.value){
      source.hidden=true;source.removeAttribute('href')
      i18n.text(note, doorStatus(selectedPort()))
      return
    }
    const item=observations[model(current)][Number(observe.value)]
    stop()
    camera.position.fromArray(item.position);camera.lookAt(new T.Vector3(...item.target))
    i18n.text(note, item.evidence+' · '+item.note)
    i18n.referenceLink(source,item.source);source.hidden=false
  }
  const moveKeys=new Map([...panel.querySelectorAll<HTMLButtonElement>('[data-move]')].map(b=>[b.dataset.move!,b]))
  function pressKey(code:string,down:boolean){
    if(down)keys.add(code)
    else keys.delete(code)
    moveKeys.get(code)?.classList.toggle('held',down)
  }
  window.addEventListener('keydown',e=>{
    if(!current || e.target instanceof HTMLSelectElement||e.target instanceof HTMLInputElement || e.ctrlKey || e.altKey || e.metaKey||document.querySelector('dialog[open]'))return
    if(e.code==='Space'&&e.target instanceof HTMLButtonElement)return
    if(moveKeys.has(e.code)){pressKey(e.code,true);e.preventDefault()}
  })
  window.addEventListener('keyup',e=>pressKey(e.code,false))
  window.addEventListener('blur',()=>{for(const code of keys)pressKey(code,false)})
  for(const [code,b] of moveKeys){
    b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);pressKey(code,true)}
    b.onlostpointercapture=()=>pressKey(code,false)
    b.onclick=e=>{if(e.detail===0 && current){pressKey(code,true);walk(.12);pressKey(code,false)}}
  }
  canvas.addEventListener('pointerdown',e=>{if(current && e.isPrimary){drag={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId)}})
  canvas.addEventListener('pointermove',e=>{
    if(!current || !drag || drag.id!==e.pointerId)return
    camera.rotateY(-(e.clientX-drag.x)*.003)
    camera.rotateX(-(e.clientY-drag.y)*.003)
    drag.x=e.clientX;drag.y=e.clientY
  })
  canvas.addEventListener('lostpointercapture',()=>{drag=null})
  function walk(dt:number) {
    const v=new T.Vector3(Number(keys.has('KeyD'))-Number(keys.has('KeyA')),
      Number(keys.has('KeyE'))-Number(keys.has('KeyQ')),Number(keys.has('KeyS'))-Number(keys.has('KeyW')))
    const seconds=Math.min(.15,Math.max(0,dt))
    camera.rotateZ((Number(keys.has('KeyZ'))-Number(keys.has('KeyC')))*seconds*1.25)
    if(attached)return
    const assist=mobility.value==='assist'
    for(let t=seconds;t>0;t-=.015){
      const h=Math.min(t,.015),thrust=v.clone().normalize().applyQuaternion(camera.quaternion)
      if(keys.has('Space'))velocity.multiplyScalar(Math.exp(-6*h))
      else if(assist)velocity.copy(thrust).multiplyScalar(2)
      else velocity.addScaledVector(thrust,1.1*h).clampLength(0,2.6)
      if(velocity.lengthSq()<1e-8){velocity.setScalar(0);break}
      const source=current,prior=camera.position.clone()
      move(velocity.clone().multiplyScalar(h))
      if(current!==source)continue
      const blocked=prior.addScaledVector(velocity,h).sub(camera.position)
      if(blocked.lengthSq()>1e-12){
        blocked.normalize()
        const normalSpeed=velocity.dot(blocked)
        if(normalSpeed>0)velocity.addScaledVector(blocked,-normalSpeed*(assist?1:1.12))
      }
    }
    i18n.text(el('cabin-speed'), velocity.length().toFixed(2)+' m/s')
  }
  return {
    context(next:string,connection?:DeviceBridge){
      scope=next;adapter=connection;equipment?.selectContext(scope,adapter)
    },
    updateEquipment(){equipment?.updatePanel()},
    active:()=>current!==null,
    setWindow(fn:typeof windowView){windowView=fn},
    inspectWindow(){
      if(!current)return
      stop()
      if(model(current)==='Tianhe'){
        camera.position.set(-.65,.16,-3.74);camera.lookAt(-1.50,.12,-3.72)
      }else if(model(current)==='Wentian'){
        camera.position.set(-.65,.43,-10.5);camera.lookAt(-1.36,.43,-10.5)
      }else if(model(current)==='Mengzhou'){
        camera.position.set(-.5,.22,-1.76);camera.lookAt(-1.28,.22,-1.76)
      }else{i18n.text(note, '本舱没有可观测地球的舷窗');return}
      expand(false)
    },
    showing:()=>!panel.hidden,
    returnOutside() { if(!panel.hidden)leave() },
    enter,
    syncDoors(keys:string[]){
      const changed=keys.length!==open.size||keys.some(k=>!open.has(k))
      if(!changed)return
      open.clear()
      keys.forEach(k=>open.add(k))
      refresh()
    },
    workspace(next:LayoutV2,reset=false){
      if(reset)open.clear()
      const old=layout
      custom=next
      layout=next
      ports=next.instances.flatMap(i=>isExtra(i.model)?
        catalog[i.model].ports.filter(p=>p.walkable).map(p=>i.id+'/'+p.id):
        cabinPorts.filter(p=>owner(p)===i.model).map(p=>i.id+'/'+localId(p)))
      worlds=resolveLayout(next,frames)
      for(const p of open){
        const edge=old?.links.find(l=>l.host===p||l.guest===p)
        if(!edge||!peer(p)||![edge.host,edge.guest].includes(peer(p)!))open.delete(p)
      }
      if(current&&!worlds.has(current))leave(true)
      else refresh()
    },
    layout(next:Layout) {
      if(custom){open.clear();custom=undefined;ports=cabinPorts}
      const old=layout
      layout=next;worlds=solve(next,frames)
      for(const p of open) {
        const edge=old?.links.find(l=>l.host===p||l.guest===p)
        if(next.presetId || !edge || !next.links.some(l=>l===edge))open.delete(p)
      }
      if(current && !worlds.has(current))leave(true)
      else refresh()
    },
    render(renderer:T.WebGLRenderer,dt:number) {
      let changed=false
      for(const [key,lid] of doors){
        const start=travel.get(key)!,goal=Number(open.has(key))
        if(start===goal)continue
        const delta=Math.min(1,Math.max(0,dt)*2.6)
        const t=reduced.matches?goal:start<goal?Math.min(1,start+delta):Math.max(0,start-delta)
        travel.set(key,t)
        const angle=t*t*(3-2*t)*Math.PI*.5
        lid.position.set(.805*(1-Math.cos(angle)),0,-.045-.805*Math.sin(angle))
        lid.rotation.y=-angle
        changed=true
      }
      if(changed){
        refresh()
        if(!observe.value&&canPass(selectedPort()))i18n.text(note, doorStatus(selectedPort()))
      }
      walk(dt);camera.aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight)
      camera.updateProjectionMatrix()
      if(current&&windowView){
        const basis=worlds.get(current)!.clone().multiply(roomBasis[model(current)])
        for(const id of visibleRooms)if(rooms.has(id))windowView(rooms.get(id)!,model(id),basis,camera)
      }
      equipment?.render(Math.min(.1,dt))
      renderer.render(stage,camera)
    },
  }
}
