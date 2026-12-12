import * as T from 'three'
import {TransformControls} from 'three/addons/controls/TransformControls.js'
import type {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import panelHTML from './build-panel.html?raw'
import {plans} from './saves'
import {instanceView} from './instance-view'
import {addPart,checkClearance,editPort,emptyLayout,instance,join,localId,members,movePart,parentId,peer,portFrame,portList,
  readSave,removePart,resolveLayout,split,templates,verified,type LayoutV2,type ModuleInstance,type PortInstance} from './workspace'
import {pose,type ModuleId} from './layout'
import type {exteriorCamera} from './exterior-camera'
import type {interiorViewer} from './interior'

const rad=Math.PI/180
function fields(id:string){
  const section=document.getElementById(id)!
  const rows=['位置 m','旋转 °'].map((title,i)=>{
    const line=document.createElement('div')
    line.className='pose-row'
    line.append(title)
    section.append(line)
    return ['X','Y','Z'].map(axis=>{
      const wrap=document.createElement('label')
      const input=document.createElement('input')
      input.type='number';input.step=i?'5':'0.1'
      input.setAttribute('aria-label',(id==='build-local'?'接口':'舱段')+title+axis)
      wrap.append(axis,input);line.append(wrap)
      return input
    })
  })
  return {
    set(m:T.Matrix4){
      const p=new T.Vector3(),q=new T.Quaternion()
      m.decompose(p,q,new T.Vector3())
      const r=new T.Euler().setFromQuaternion(q)
      const values=[p.x,p.y,p.z,r.x/rad,r.y/rad,r.z/rad]
      rows.flat().forEach((input,i)=>input.value=String(+values[i].toFixed(5)))
    },
    read(){
      const v=rows.flat().map(input=>input.valueAsNumber)
      if(!v.every(Number.isFinite))throw Error('请填写全部位置和角度')
      const [x,y,z,a,b,c]=v
      return new T.Matrix4().makeRotationFromEuler(new T.Euler(a*rad,b*rad,c*rad)).setPosition(x,y,z)
    }
  }
}
type View=ReturnType<typeof instanceView>
type Setup=Parameters<typeof instanceView>
type Draft={layout:LayoutV2;select:string;animate?:{host:string;guest:string}}
export function builder(scene:Setup[0],groups:Setup[1],frames:Setup[2],load:Setup[3],invalidate:Setup[4],
  camera:T.PerspectiveCamera,controls:OrbitControls,canvas:HTMLCanvasElement,nav:ReturnType<typeof exteriorCamera>,
  interior:ReturnType<typeof interiorViewer>,onEnter:()=>void){
  document.querySelector('#viewport')!.insertAdjacentHTML('beforeend',panelHTML)
  const el=(id:string)=>document.getElementById('build-'+id)!
  const btn=(id:string)=>el(id) as HTMLButtonElement
  const menu=(id:string)=>el(id) as HTMLSelectElement
  const item=menu('item'),own=menu('own'),target=menu('target'),files=menu('files')
  const bar=el('bar'),panel=el('panel'),notice=el('notice'),msg=el('status')
  const name=el('name') as HTMLInputElement
  document.querySelector('footer')!.append(bar)
  const xyz=fields('build-pose'),local=fields('build-local')
  const repo=plans(frames,text=>{el('save-status').textContent=text})
  const view:View=instanceView(scene,groups,frames,load,invalidate)
  const state=()=>repo.current!.layout
  const selected=()=>instance(state(),item.value)
  let active=false,placing=false,adding=false,busy=false,epoch=0
  let draft:Draft|undefined
  type Stroke=ReturnType<View['stroke']>
  let motion:{draft:Draft;elapsed:number;nodes:{id:string;end:T.Vector3}[];axis:T.Vector3;
    host:Stroke;guest:Stroke;distance:number}|undefined
  const handle=new T.Group(),gizmo=new TransformControls(camera,canvas)
  scene.add(handle,gizmo.getHelper())
  gizmo.setSize(.75)
  gizmo.addEventListener('change',invalidate)
  function report(text=''){
    msg.textContent=text
    notice.hidden=!text
    el('actions').hidden=!draft
    btn('skip').hidden=!motion
  }
  function expand(show:boolean){
    panel.hidden=!show
    btn('expand').setAttribute('aria-expanded',String(show))
    invalidate()
  }
  function clear(){
    draft=undefined
    placing=false
    btn('place').setAttribute('aria-pressed','false')
    view.clearPreview()
    report()
  }
  function run(fn:()=>unknown){
    if(busy||motion)return
    try{
      const result=fn()
      if(result instanceof Promise)void result.catch(failed)
    }catch(error){failed(error)}
  }
  function failed(error:unknown){
    clear()
    report(error instanceof Error?error.message:'无法完成操作，请重试')
  }
  function on(id:string,fn:()=>unknown){btn(id).onclick=()=>run(fn)}
  function ports(){
    adding=false
    if(!item.value||!own.value)return
    const p=portList(selected()).find(p=>p.key===own.value)!
    local.set(portFrame(state(),p.key,frames))
    el('port-note').textContent=p.name+' · '+(p.walkable?'原有通道':'舱外接口')
    btn('reset').textContent=p.change?.kind==='added'?'删除接口':'恢复默认'
    const linked=!!peer(state(),p.key)
    btn('reset').disabled=linked||!p.change
    btn('apply').disabled=linked
    btn('split').disabled=!linked
    btn('join').disabled=!target.value
  }
  function focus(){
    clear()
    gizmo.detach()
    btn('drag').setAttribute('aria-pressed','false')
    view.show(state(),item.value)
    nav.sync()
    const chosen=!!item.value
    ;(el('edit') as HTMLFieldSetElement).disabled=!chosen
    el('edit').hidden=!chosen
    btn('enter').disabled=!chosen||!templates[selected().model].interior
    if(!chosen){report('从舱段库添加第一座舱，或导入已保存的方案。');return}
    xyz.set(resolveLayout(state(),frames).get(item.value)!)
    const prev=own.value,prevTarget=target.value
    own.replaceChildren();target.replaceChildren()
    for(const part of state().instances)for(const p of portList(part)){
      const occupied=peer(state(),p.key)
      const isOwn=part.id===item.value
      const label=(isOwn?'':part.name+' · ')+p.name+
        (occupied?'（'+instance(state(),parentId(occupied)).name+'占用）':'')
      ;(isOwn?own:target).add(new Option(label,p.key))
    }
    if(Array.from(own.options).some(o=>o.value===prev))own.value=prev
    if(Array.from(target.options).some(o=>o.value===prevTarget))target.value=prevTarget
    ports()
  }
  function refresh(id=item.value,reset=false){
    const file=repo.current!
    files.replaceChildren(...Array.from(repo.files.values(),f=>new Option(f.name,f.id)))
    files.value=file.id;name.value=file.name
    item.replaceChildren(...state().instances.map(i=>new Option(i.name,i.id)))
    item.disabled=!state().instances.length
    if(state().instances.some(i=>i.id===id))item.value=id
    btn('undo').disabled=!repo.undoable;btn('redo').disabled=!repo.redoable
    interior.workspace(state(),reset)
    focus()
    if(reset&&item.value)requestAnimationFrame(()=>{if(active)nav.frame(null)})
  }
  function freeze(value:boolean){
    busy=value
    panel.inert=value
    bar.inert=value
  }
  async function change(layout:LayoutV2,action:()=>void,valid=()=>true){
    const request=++epoch
    freeze(true)
    try{
      verified(layout,frames)
      await view.prepare(layout)
      if(request!==epoch||!valid())return
      action()
      if(!active){
        onEnter()
        active=true
        document.querySelector('main')!.classList.add('building')
        bar.hidden=false
        nav.use(view.objects,item)
      }
      refresh('',true)
      expand(true)
    }finally{
      if(request===epoch)freeze(false)
    }
  }
  async function enter(source:LayoutV2,copy=false,valid=()=>true){
    if(busy)return
    await repo.ready
    if(!valid())return
    const current=repo.current
    if(current&&!copy)await change(current.layout,()=>repo.open(current.id),valid)
    else await change(source,()=>repo.create('空间站方案 '+(repo.files.size+1),source),valid)
  }
  function leave(){
    epoch++
    freeze(false)
    if(!active)return
    active=false
    motion?.host.release()
    motion?.guest.release()
    motion=undefined
    controls.enabled=true
    gizmo.detach();clear();view.clear()
    panel.hidden=bar.hidden=true
    document.querySelector('main')!.classList.remove('building')
    nav.use(groups,document.querySelector<HTMLSelectElement>('#module-select')!)
  }
  function preview(layout:LayoutV2,ids:Set<string>,text:string,select=item.value,animate?:Draft['animate']){
    clear()
    verified(layout,frames)
    view.ghost(layout,ids)
    draft={layout,select,animate}
    report(text)
  }
  function commit(next:Draft){
    const added=next.layout.instances.length>state().instances.length
    repo.commit(next.layout)
    refresh(next.select)
    if(added)nav.frame(null)
  }
  function finish(){
    if(!motion)return
    const next=motion.draft
    motion.host.release()
    motion.guest.release()
    motion=undefined
    freeze(false)
    commit(next)
    report('已锁紧，两侧接口均已占用')
  }
  function tick(dt:number){
    if(!motion||document.hidden)return
    // As in the history player, show even the shortest (150 ms) contact
    // phase for at least one frame when a draw or tab switch takes longer.
    motion.elapsed+=T.MathUtils.clamp(dt,0,.12)
    const t=Math.min(1,motion.elapsed/3)
    const ease=(lo:number,hi:number)=>T.MathUtils.smoothstep(t,lo,hi)
    const gap=motion.distance*(1-ease(0,.4))
    const stroke=.15*(1-.28*ease(.52,.65)-.72*ease(.66,.86))
    const caught=ease(.45,.52),locked=ease(.85,.97)
    for(const {id,end} of motion.nodes)view.objects[id].position.copy(end).addScaledVector(motion.axis,gap+stroke)
    motion.guest.apply(new T.Matrix4().makeTranslation(0,0,stroke),caught,locked)
    motion.host.apply(new T.Matrix4(),caught,locked)
    const phase=t<.4?'接近':t<.45?'接触':t<.52?'捕获':t<.66?'缓冲':t<.85?'收拢':'锁紧'
    if(msg.textContent!==phase)report(phase)
    invalidate()
    if(t>=1)finish()
  }
  function confirm(){
    if(!draft)return
    const next=draft
    clear()
    if(!next.animate||matchMedia('(prefers-reduced-motion: reduce)').matches){commit(next);return}
    const {guest,host}=next.animate
    const world=resolveLayout(next.layout,frames)
    const mobile=members(state(),parentId(guest))
    const axis=new T.Vector3(0,0,1).transformDirection(world.get(parentId(host))!.clone().multiply(portFrame(state(),host,frames)))
    const positions=new Map(world)
    let distance=0
    for(let i=1;i<=24;i++){
      const d=i*.05
      for(const id of mobile){
        const m=world.get(id)!
        positions.set(id,m.clone().setPosition(new T.Vector3().setFromMatrixPosition(m).addScaledVector(axis,d)))
      }
      try{checkClearance(next.layout,positions);distance=d}catch{break}
    }
    if(distance<.2){commit(next);report('接近路径受阻，已直接显示确认的接合姿态');return}
    view.show(next.layout,item.value)
    motion={elapsed:0,draft:next,axis,distance:distance-.15,
      host:view.stroke(next.layout,host),guest:view.stroke(next.layout,guest),
      nodes:[...mobile].map(id=>({id,end:view.objects[id].position.clone()}))}
    freeze(true)
    report('接近')
  }
  function newPort(at?:T.Matrix4){
    clear()
    const p=selected()
    const defaultSide=new T.Matrix4().makeTranslation(p.model==='Wentian'?-3.5:p.model==='Mengtian'?3.5:0,
      p.model==='Tianhe'?6:p.model==='Tianzhou5'?-4:p.model==='Shenzhou15'?4:0,2.65)
    if(p.model==='Shenzhou14'||p.model==='Shenzhou15'||p.model==='Tianzhou5'){
      defaultSide.makeRotationY(Math.PI/2).setPosition(2.05,p.model==='Shenzhou15'?4:p.model==='Tianzhou5'?-4:0,p.model==='Shenzhou14'?4:0)
    }
    adding=true
    local.set(at??defaultSide)
    btn('apply').disabled=false
    el('port-note').textContent='新接口 · 调整局部坐标与朝向后预览'
    ;(el('ports') as HTMLDetailsElement).open=true
    expand(true)
  }
  function applyPort(){
    const part=selected()
    let n=1
    while(part.ports.some(p=>p.id==='custom'+n))n++
    const orig=portList(part).find(p=>p.key===own.value)!
    const key=adding?'custom'+n:localId(orig.key)
    const p:PortInstance={id:key,name:adding?'自定义接口 '+n:orig.name,local:pose(local.read()),
      kind:adding?'added':orig.change?.kind??'moved'}
    preview(editPort(state(),part.id,key,p,frames),new Set([part.id]),'确认'+(adding?'增设':'调整')+p.name)
  }
  function move(m:T.Matrix4){
    const next=movePart(state(),item.value,m,frames)
    preview(next,members(next,item.value),'青色轮廓为移动后的组合')
  }
  async function add(model:ModuleId,copy?:ModuleInstance){
    const request=epoch
    const pos=new T.Vector3()
    const poses=resolveLayout(state(),frames)
    for(const m of poses.values())pos.x=Math.max(pos.x,m.elements[12])
    if(poses.size)pos.x+=43
    const next=addPart(state(),model,pose(new T.Matrix4().setPosition(pos)),copy)
    freeze(true)
    try{
      await view.prepare(next)
      if(!active||request!==epoch)return
      const part=next.instances.at(-1)!
      preview(next,new Set([part.id]),'添加 '+part.name,part.id)
    }finally{if(request===epoch)freeze(false)}
  }
  function joinParts(){
    const host=target.value,guest=own.value
    const roll=menu('roll').value
    const forward=[host,guest].find(p=>localId(p)==='forward')
    const lab=instance(state(),parentId(host===forward?guest:host))
    const base=forward&&lab.model==='Wentian'?-90:forward&&lab.model==='Mengtian'?90:0
    let problem:unknown
    for(const angle of roll==='auto'?[base,base+90,base-90,base+180]:[Number(roll)]){
      try{
        const next=join(state(),host,guest,angle,frames)
        preview(next,members(state(),item.value),'对接预览 · 滚转 '+angle+'°',item.value,{host,guest})
        return
      }catch(error){problem=error}
    }
    throw problem
  }

  on('expand',()=>expand(!!panel.hidden))
  on('fold',()=>expand(false))
  on('new',()=>change(emptyLayout(),()=>repo.create('空白方案 '+(repo.files.size+1),emptyLayout())))
  on('rename',()=>{repo.rename(name.value);refresh()})
  on('copy',()=>{repo.create(repo.current!.name+' 副本',state());refresh('',true)})
  on('export',repo.download)
  on('remove',async()=>{
    if(!window.confirm('删除本机方案“'+repo.current!.name+'”？'))return
    const next=Array.from(repo.files.values()).find(f=>f.id!==repo.current!.id)
    freeze(true)
    try{
      if(next)await view.prepare(next.layout)
      await repo.remove()
      if(!repo.current)repo.create('空白方案',emptyLayout())
      if(active)refresh('',true)
    }finally{freeze(false)}
  })
  const fileInput=el('file') as HTMLInputElement
  on('import',()=>fileInput.click())
  fileInput.onchange=()=>run(async()=>{
    const file=fileInput.files?.[0]
    fileInput.value=''
    if(!file)return
    let data
    try{data=JSON.parse(await file.text())}catch{throw Error('无效 JSON，原方案已保留')}
    const plan=readSave(data,frames)
    await change(plan.layout,()=>repo.create(plan.name,plan.layout))
  })
  files.onchange=()=>run(async()=>{
    const file=repo.files.get(files.value)!
    files.value=repo.current!.id
    await change(file.layout,()=>repo.open(file.id))
  })
  on('undo',()=>{repo.travel(false);refresh()})
  on('redo',()=>{repo.travel(true);refresh()})
  on('add',()=>add(menu('kind').value as ModuleId))
  on('clone',()=>add(selected().model,selected()))
  on('delete',()=>preview(removePart(state(),item.value,frames),new Set([item.value]),'移除 '+selected().name+' 并断开其连接？',''))
  on('move',()=>move(xyz.read()))
  on('join',joinParts)
  on('split',()=>preview(split(state(),own.value,frames),new Set([item.value]),'分离后保留当前姿态'))
  on('custom',()=>newPort())
  on('apply',applyPort)
  on('reset',()=>preview(editPort(state(),item.value,localId(own.value),null,frames),new Set([item.value]),btn('reset').textContent+'？'))
  on('place',()=>{
    if(placing){clear();return}
    clear();placing=true
    btn('place').setAttribute('aria-pressed','true')
    expand(false)
    report('点选本舱外壁以放置接口，按 Esc 取消')
  })
  on('accept',confirm)
  on('cancel',()=>focus())
  btn('skip').onclick=finish
  on('enter',()=>{clear();gizmo.detach();return interior.enter(item.value)})
  item.onchange=focus
  own.onchange=()=>{clear();ports()}
  target.onchange=()=>{clear();ports()}
  menu('roll').onchange=()=>clear()
  panel.addEventListener('input',()=>{if(draft)clear()})
  window.addEventListener('keydown',e=>{
    if(!active||busy||interior.active())return
    if(e.key==='Escape')focus()
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!(e.target instanceof HTMLInputElement)){
      e.preventDefault()
      btn(e.shiftKey?'redo':'undo').click()
    }
  })
  on('drag',()=>{
    if(gizmo.object){focus();return}
    clear()
    const obj=view.objects[item.value]
    handle.position.copy(obj.position);handle.quaternion.copy(obj.quaternion)
    gizmo.attach(handle)
    btn('drag').setAttribute('aria-pressed','true')
  })
  gizmo.addEventListener('dragging-changed',e=>{
    controls.enabled=!e.value
    if(!e.value&&active){
      handle.updateMatrix()
      run(()=>{repo.commit(movePart(state(),item.value,handle.matrix,frames));refresh()})
    }
  })
  gizmo.addEventListener('objectChange',()=>{
    if(!active||!gizmo.dragging)return
    handle.updateMatrix()
    xyz.set(handle.matrix)
    run(()=>move(handle.matrix))
  })
  const ray=new T.Raycaster()
  let press:T.Vector2|undefined
  canvas.addEventListener('pointerdown',e=>{
    press=active&&!busy&&!interior.active()&&e.isPrimary&&!gizmo.axis?new T.Vector2(e.clientX,e.clientY):undefined
  })
  canvas.addEventListener('pointerup',e=>{
    const xy=new T.Vector2(e.clientX,e.clientY)
    if(!active||!press||xy.distanceTo(press)>6||busy)return
    press=undefined
    const box=canvas.getBoundingClientRect()
    ray.setFromCamera(xy.set(2*(e.clientX-box.left)/box.width-1,1-2*(e.clientY-box.top)/box.height),camera)
    const objects=placing?[view.objects[item.value]]:Object.values(view.objects)
    const hit=ray.intersectObjects(objects,true).find(h=>h.object instanceof T.Mesh&&h.object.visible)
    if(!hit)return
    let group=hit.object,wing=false
    while(!group.userData.id&&group.parent){
      if(group.name.includes('arrays')||group.name.startsWith('DockSocket:'))wing=true
      group=group.parent
    }
    if(placing){
      if(!hit.face||wing){report('请点选舱壁，避开太阳翼和已有接口');return}
      const normal=hit.face.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(hit.object.matrixWorld))
      if(normal.dot(ray.ray.direction)>0)normal.negate()
      normal.transformDirection(group.matrixWorld.clone().invert())
      const q=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,0,1),normal)
      const localPoint=group.worldToLocal(hit.point.clone()).addScaledVector(normal,.53)
      newPort(new T.Matrix4().makeRotationFromQuaternion(q).setPosition(localPoint))
    }else if(group.userData.id){item.value=group.userData.id;focus()}
  })
  return {enter,leave,tick,active:()=>active,objects:view.objects,updateGeometry:view.updateGeometry,animating:()=>!!motion,
    source:()=>active&&item.value?selected().model:null,
    visible:(id:ModuleId)=>active&&state().instances.some(i=>i.model===id)}
}
