import * as T from 'three'
import {TransformControls} from 'three/addons/controls/TransformControls.js'
import type {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import panelHTML from './build-panel.html?raw'
import {plans} from './saves'
import {instanceView} from './instance-view'
import {addPart,editPort,emptyLayout,instance,localId,members,parentId,peer,portFrame,portList,
  readSave,removePart,resolveLayout,split,templates,verified,type LayoutV2,type ModuleInstance,type PortInstance} from './workspace'
import {alongRoute,moved,nearestSnap,planApproach,rollChoices,safeMove,selectedGroup,type Travel} from './construction'
import {Interference} from './clearance'
import {library,overlays,projections,readPreference,remember,structure,toggle} from './workbench'
import {pose} from './layout'
import {catalog as newModels,extraIds,isExtra,type ModelId as ModuleId} from './catalog'
import type {armControls} from './arms/controller'
import {assemblyStats,properties} from './physics/properties'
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
type Route={host:string;guest:string;travel:Travel;distance:number}
type Draft={layout:LayoutV2;select:string;animate?:Route}
export function builder(scene:Setup[0],groups:Setup[1],frames:Setup[2],load:Setup[3],invalidate:Setup[4],
  camera:T.PerspectiveCamera,controls:OrbitControls,canvas:HTMLCanvasElement,nav:ReturnType<typeof exteriorCamera>,
  interior:ReturnType<typeof interiorViewer>,onEnter:()=>void,renderer:T.WebGLRenderer,
  getArm:()=>Promise<ReturnType<typeof armControls>>){
  document.querySelector('#viewport')!.insertAdjacentHTML('beforeend',panelHTML)
  const el=(id:string)=>document.getElementById('build-'+id)!
  const btn=(id:string)=>el(id) as HTMLButtonElement
  const menu=(id:string)=>el(id) as HTMLSelectElement
  const item=menu('item'),own=menu('own'),target=menu('target'),files=menu('files')
  for(const id of extraIds)menu('kind').add(new Option(newModels[id].name,id))
  const bar=el('bar'),panel=el('panel'),notice=el('notice'),msg=el('status')
  const name=el('name') as HTMLInputElement
  document.querySelector('footer')!.append(bar)
  const xyz=fields('build-pose'),local=fields('build-local')
  const repo=plans(frames,text=>{el('save-status').textContent=text})
  const view:View=instanceView(scene,groups,frames,load,invalidate)
  const state=()=>repo.current!.layout
  const selected=()=>instance(state(),item.value)
  let active=false,placing=false,adding=false,busy=false,epoch=0
  const extras=new Set<string>()
  const selectedIds=()=>new Set([item.value,...extras].filter(Boolean))
  const assembly=()=>selectedGroup(state(),selectedIds())
  const assets=el('assets'),narrow=matchMedia('(max-width:1100px), (max-height:500px)')
  const snap=el('snap') as HTMLInputElement
  let arms:ReturnType<typeof armControls>|undefined
  const cameraTools=projections(camera,controls,()=>nav.inspect(),invalidate)
  const overlay=overlays(scene,canvas,frames,key=>run(()=>pickPort(key)),invalidate)
  const catalog=library(renderer,groups,async model=>{
    await view.prepare(addPart(emptyLayout(),model,pose(new T.Matrix4())))
  },id=>run(()=>{menu('kind').value=id;expand(true);return add(id)}))
  let chosenPort='',measuring=false,free=false
  let draft:Draft|undefined
  type Stroke=ReturnType<View['stroke']>
  let motion:{draft:Draft;elapsed:number;travel:Travel;nodes:{id:string;end:T.Vector3}[];axis:T.Vector3;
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
    if(show&&narrow.matches)browse(false)
    panel.hidden=!show
    btn('expand').setAttribute('aria-expanded',String(show))
    invalidate()
  }
  function browse(show:boolean){
    if(show&&narrow.matches)expand(false)
    assets.hidden=!show
    btn('browse').setAttribute('aria-expanded',String(show))
    if(show)catalog.draw()
    invalidate()
  }
  function clear(){
    draft=undefined
    placing=false
    btn('place').setAttribute('aria-pressed','false')
    view.clearPreview()
    overlay.conflict()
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
    if(error instanceof Interference){
      overlay.conflict(error)
      overlay.refresh(state(),own.value,target.value,undefined,[own.value,target.value,...error.regions.map(p=>p.port??'')])
    }
    report(error instanceof Error?error.message:'无法完成操作，请重试')
  }
  function on(id:string,fn:()=>unknown){btn(id).onclick=()=>run(fn)}
  function ports(){
    adding=false
    el('angles').textContent=''
    overlay.refresh(state(),own.value,target.value)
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
    toggle(btn('drag'),false);toggle(btn('rotate'),false)
    for(const id of extras)if(!state().instances.some(i=>i.id===id)||id===item.value)extras.delete(id)
    view.show(state(),item.value,extras)
    structure(state(),selectedIds(),pickItem)
    nav.sync()
    const chosen=!!item.value
    const model=chosen?selected().model:null
    const shape=model&&isExtra(model)?newModels[model]:undefined
    el('description').textContent=shape?.description??''
    btn('mechanism').hidden=!shape
    if(shape)btn('mechanism').textContent=selected().deployed===false?'展开太阳翼':'收拢太阳翼'
    ;(el('edit') as HTMLFieldSetElement).disabled=!chosen
    el('edit').hidden=!chosen
    btn('enter').disabled=!chosen||!templates[selected().model].interior
    if(!chosen){overlay.clear();own.replaceChildren();target.replaceChildren();report('从舱段库添加第一座舱，或导入已保存的方案。');return}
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
  function pickItem(id:string,multi=false){
    if(!active||motion||busy)return
    if((multi||btn('multi').getAttribute('aria-pressed')==='true')&&item.value&&id!==item.value){
      if(extras.has(id))extras.delete(id)
      else extras.add(id)
    }else{extras.clear();item.value=id}
    chosenPort=''
    focus()
  }
  function pickPort(key:string){
    const id=parentId(key),other=peer(state(),key)
    if(!chosenPort||parentId(chosenPort)===id||other){
      item.value=id;extras.clear();focus()
      own.value=key;ports();chosenPort=other?'':key
      report(other?own.selectedOptions[0].textContent!:'已选 '+selected().name+' · '+own.selectedOptions[0].textContent+'，请点目标口')
    }else{
      target.value=key;chosenPort='';ports();joinParts()
    }
  }
  function refresh(id=item.value,reset=false){
    const file=repo.current!
    chosenPort=''
    if(reset){extras.clear();overlay.clearMeasure();cameraTools.reset(file.id)}
    files.replaceChildren(...Array.from(repo.files.values(),f=>new Option(f.name,f.id)))
    files.value=file.id;name.value=file.name
    item.replaceChildren(...state().instances.map(i=>new Option(i.name,i.id)))
    item.disabled=!state().instances.length
    if(state().instances.some(i=>i.id===id))item.value=id
    btn('undo').disabled=!repo.undoable;btn('redo').disabled=!repo.redoable
    interior.context('build/'+file.id,{
      read:key=>state().equipment?.[key],
      write(key,device,value){
        const current=state()
        const equipment={...current.equipment,[key]:{...current.equipment?.[key],[device]:value}}
        repo.commit({...current,equipment})
        btn('undo').disabled=!repo.undoable;btn('redo').disabled=true
      }
    })
    interior.workspace(state(),reset)
    renderStats()
    focus()
    if(reset&&item.value)requestAnimationFrame(()=>{if(active)nav.frame(null)})
  }
  function renderStats(){
    const layout=state(),stats=assemblyStats(layout,resolveLayout(layout,frames))
    const output=el('stats'),format=(v:T.Vector3)=>v.toArray().map(n=>n.toFixed(2)).join(' / ')
    output.replaceChildren()
    const rows=[['实例','型号','质量 kg','接口数']]
    for(const part of layout.instances){
      const p=properties(part.model)
      rows.push([part.name,part.model,String(p.dryMass+p.propellant),String(portList(part).length)])
    }
    for(const row of ['包围尺寸 '+format(stats.dimensions)+' m','总质量 '+(stats.mass/1000).toFixed(2)+' t',
      '质心 '+format(stats.center),'空闲接口 '+stats.free+' / '+stats.ports,...rows.slice(1).map(a=>a[0]+' · '+a[2]+' kg')]){
      const line=document.createElement('p');line.textContent=row;output.append(line)
    }
    btn('stats-file').onclick=()=>{
      const csv=[...rows,['合计','',String(stats.mass),String(stats.ports)],['质心 m',...stats.center.toArray().map(String)],
        ['尺寸 m',...stats.dimensions.toArray().map(String)]].map(row=>row.map(s=>
          '"'+s.replace(/^[=+@-]/,m=>"'"+m).replaceAll('"','""')+'"').join(',')).join('\r\n')
      const a=document.createElement('a')
      a.download='station-layout.csv'
      a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv'}));a.click()
      setTimeout(()=>URL.revokeObjectURL(a.href),30000)
    }
  }
  function freeze(value:boolean){
    busy=value
    panel.inert=value
    bar.inert=value
    assets.inert=value
    el('markers').inert=value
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
      browse(!narrow.matches)
      if(!readPreference('guide-seen',false))guide(0)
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
    if(arms?.active())arms.close()
    active=false
    motion?.host.release()
    motion?.guest.release()
    motion=undefined
    assets.hidden=true
    el('tutorial').hidden=true
    overlay.clear();cameraTools.exit()
    measuring=free=false;toggle(btn('ruler'),false);toggle(btn('free'),false)
    canvas.style.cursor=''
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
    if(added){catalog.used(selected().model);nav.frame(null)}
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
    if(active&&!interior.active()){
      gizmo.camera=cameraTools.sceneCamera()
      overlay.visible(!motion)
    }
    if(!motion||document.hidden)return
    // As in the history player, show even the shortest (150 ms) contact
    // phase for at least one frame when a draw or tab switch takes longer.
    motion.elapsed+=T.MathUtils.clamp(dt,0,.12)
    if(motion.elapsed<motion.travel.duration){
      for(const [id,m] of alongRoute(motion.travel,motion.elapsed/motion.travel.duration)){
        const node=view.objects[id]
        m.decompose(node.position,node.quaternion,node.scale)
      }
      invalidate();return
    }
    const t=Math.min(1,(motion.elapsed-motion.travel.duration)/3)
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
    gizmo.detach()
    const next=draft
    clear()
    if(!next.animate||matchMedia('(prefers-reduced-motion: reduce)').matches){commit(next);return}
    const {host,travel,distance}=next.animate
    const world=resolveLayout(next.layout,frames)
    const axis=new T.Vector3(0,0,1).transformDirection(world.get(parentId(host))!.clone().multiply(portFrame(state(),host,frames)))
    view.show(next.layout,item.value)
    motion={elapsed:0,draft:next,axis,travel,distance:distance-.15,
      host:view.stroke(next.layout,host),guest:view.stroke(next.layout,next.animate.guest),
      nodes:[...travel.mobile].map(id=>({id,end:view.objects[id].position.clone()}))}
    for(const [id,m] of alongRoute(travel,0)){
      const node=view.objects[id];m.decompose(node.position,node.quaternion,node.scale)
    }
    freeze(true)
    report('接近')
  }
  function newPort(at?:T.Matrix4){
    clear()
    const p=selected()
    const defaultSide=new T.Matrix4().makeTranslation(p.model==='Wentian'?-3.5:p.model==='Mengtian'?3.5:0,
      p.model==='Tianhe'?6:p.model==='Tianzhou5'?-4:p.model==='Shenzhou15'?4:0,2.65)
    if(isExtra(p.model)){
      const shape=newModels[p.model]
      defaultSide.setPosition(0,shape.length*.58,shape.radius+.54)
    }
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
    const ids=assembly(),next=moved(state(),frames,ids,item.value,m)
    safeMove(state(),next,frames,ids,item.value)
    if(snap.checked&&ids.size<state().instances.length&&members(state(),item.value).size===ids.size){
      const found=nearestSnap(next,frames,ids)
      if(found){
        const {host,guest}=found.pair
        const route=planApproach(state(),found.choice.layout,frames,host,guest)
        const msg='吸附 · '+found.pair.distance.toFixed(2)+' m · '+found.pair.angle.toFixed(1)+'° · 滚转 '+found.choice.roll+'°'
        preview(found.choice.layout,ids,msg,parentId(guest),{host,guest,...route})
        overlay.refresh(next,guest,host,host)
        el('angles').textContent='可用滚转角 '+found.rolls.join('° / ')+'°'
        return
      }
    }
    preview(next,ids,'青色轮廓为移动后的组合')
    overlay.refresh(next,own.value,target.value)
  }
  async function add(model:ModuleId,copy?:ModuleInstance){
    const request=epoch
    const pos=new T.Vector3()
    const poses=resolveLayout(state(),frames)
    for(const m of poses.values())pos.x=Math.max(pos.x,m.elements[12])
    if(poses.size)pos.x+=52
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
    const {valid,failures}=rollChoices(state(),frames,host,guest,roll==='auto'?base:Number(roll))
    const suggestions=valid.map(c=>c.roll+'°').join(' / ')
    el('angles').textContent=suggestions?'目标姿态可用滚转角 '+suggestions:''
    let problem:unknown=failures[0]
    for(const {layout,roll:angle} of valid){
      if(roll!=='auto'&&Math.abs(angle-Number(roll))%360!==0)continue
      try{
        const route=planApproach(state(),layout,frames,host,guest)
        preview(layout,route.travel.mobile,'对接预览 · 滚转 '+angle+'°',item.value,{host,guest,...route})
        overlay.refresh(state(),guest,host,host)
        return
      }catch(error){problem=error}
    }
    throw problem??Error('未找到有净空的接合姿态')
  }

  let page=0
  const lessons=[
    ['从构型开始','建造工具可新建空白方案。也可以从主页或历史事件复制一份构型练习。'],
    ['挑选舱段','打开模型库，点缩略图并确认添加。点场景或结构树选舱，按住 Shift 可多选。'],
    ['移动独立组合','分离要移动的舱段。拖动轴或旋转环，青色轮廓表示新姿态。编辑错误可以撤销。'],
    ['对接','打开接口标记。先点移动舱的空口，再点固定舱的目标口。靠近时也可自动吸附。'],
    ['保存与探索','确认后自动保存到本机。打开方案管理可以导出文件，选舱后可进入已有内景。']
  ]
  function guide(i:number){
    page=i
    el('tutorial').hidden=i>=lessons.length
    if(el('tutorial').hidden){remember('guide-seen',true);return}
    el('step').textContent=(i+1)+' / '+lessons.length+'　'+lessons[i][0]
    el('hint').textContent=lessons[i][1]
    btn('next').textContent=i===lessons.length-1?'完成':'下一步'
  }
  on('guide',()=>guide(0))
  on('next',()=>guide(page+1))
  on('dismiss',()=>guide(lessons.length))
  on('browse',()=>browse(!!assets.hidden))
  on('close-assets',()=>browse(false))
  on('marks',()=>{toggle(btn('marks'));invalidate()})
  on('multi',()=>{
    if(!toggle(btn('multi'))){extras.clear();focus()}
    else report('点选其他舱段加入或移出所选集合')
  })
  on('batch',()=>{
    const ids=selectedIds()
    let next=state()
    for(const key of ids)next=removePart(next,key,frames)
    preview(next,new Set(),'移除 '+ids.size+' 个舱段及其连接？','')
  })
  on('ruler',()=>{
    measuring=toggle(btn('ruler'))
    overlay.clearMeasure()
    if(measuring)report('依次点选两个表面点，测量直线距离')
    else report()
  })
  on('size',()=>{overlay.size(state(),selectedIds());report(el('readout').textContent!)})
  on('clean',()=>{overlay.clearMeasure();report();measuring=false;toggle(btn('ruler'),false)})
  for(const direction of ['front','side','top'])on(direction,()=>cameraTools.direction(direction))
  on('ortho',cameraTools.flip)
  on('remember',()=>report(cameraTools.save()?'当前视角已保存':'本机存储不可用，视角仅在本次保留'))
  on('forget',cameraTools.remove)
  menu('views').onchange=cameraTools.restore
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
  on('mechanism',()=>{
    const next=structuredClone(state())
    const part=instance(next,item.value)
    part.deployed=part.deployed===false
    preview(next,new Set([part.id]),part.deployed?'展开太阳翼':'收拢太阳翼')
  })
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
  on('enter',()=>{clear();gizmo.detach();el('tutorial').hidden=true;return interior.enter(item.value)})
  on('simulate',()=>{
    if(draft)throw Error('请先确认或取消预览')
    const scenario=structuredClone(repo.current!)
    window.dispatchEvent(new CustomEvent('station:simulate',{detail:scenario}))
  })
  on('robot',async()=>{
    const ticket=epoch
    arms=await getArm()
    if(!active||ticket!==epoch)return
    clear();gizmo.detach();cameraTools.exit()
    arms.open({current:state,objects:view.objects,commit(next){
      repo.commit(next)
      interior.workspace(next)
    },exit(){freeze(false);refresh()}})
    freeze(true)
  })
  item.onchange=()=>{extras.clear();chosenPort='';focus()}
  own.onchange=()=>{clear();ports()}
  target.onchange=()=>{clear();ports()}
  menu('roll').onchange=()=>clear()
  panel.addEventListener('input',()=>{if(draft)clear()})
  window.addEventListener('keydown',e=>{
    if(!active||busy||interior.active())return
    if(e.key==='Escape'){
      if(drag){const id=drag.pointer;drag=undefined;controls.enabled=true;if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id)}
      if(gizmo.dragging)gizmo.reset()
      focus()
    }
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!(e.target instanceof HTMLInputElement)){
      e.preventDefault()
      btn(e.shiftKey?'redo':'undo').click()
    }
  })
  function axes(mode:'translate'|'rotate'){
    if(gizmo.object&&gizmo.getMode()===mode){focus();return}
    clear()
    free=toggle(btn('free'),false)
    toggle(btn('drag'),mode==='translate');toggle(btn('rotate'),mode==='rotate')
    gizmo.setMode(mode)
    const obj=view.objects[item.value]
    handle.position.copy(obj.position);handle.quaternion.copy(obj.quaternion)
    gizmo.attach(handle)
  }
  on('drag',()=>axes('translate'))
  on('rotate',()=>axes('rotate'))
  on('free',()=>{
    focus()
    free=toggle(btn('free'))
    report(free?'拖动舱段移动，拖动空白处环绕':'')
  })
  menu('space').onchange=()=>gizmo.setSpace(menu('space').value==='local'?'local':'world')
  menu('snap-angle').onchange=()=>gizmo.setRotationSnap(parseFloat(menu('snap-angle').value)*rad||null)
  gizmo.addEventListener('dragging-changed',e=>{
    controls.enabled=!e.value
    if(!e.value&&active&&gizmo.object){
      handle.updateMatrix()
      run(()=>move(handle.matrix))
    }
  })
  gizmo.addEventListener('objectChange',()=>{
    if(!active||!gizmo.dragging)return
    handle.updateMatrix()
    xyz.set(handle.matrix)
    run(()=>move(handle.matrix))
  })
  const ray=new T.Raycaster()
  function aim(e:PointerEvent){
    const box=canvas.getBoundingClientRect()
    ray.setFromCamera(new T.Vector2(2*(e.clientX-box.left)/box.width-1,1-2*(e.clientY-box.top)/box.height),cameraTools.sceneCamera())
  }
  function hitItem(){
    const objects=placing?[view.objects[item.value]]:Object.values(view.objects)
    const hit=ray.intersectObjects(objects,true).find(h=>{
      if(!(h.object instanceof T.Mesh))return false
      for(let obj:T.Object3D|null=h.object;obj;obj=obj.parent)if(!obj.visible)return false
      return true
    })
    if(!hit)return
    let group=hit.object,wing=false
    while(!group.userData.id&&group.parent){
      if(group.name.includes('arrays')||group.name.startsWith('DockSocket:'))wing=true
      group=group.parent
    }
    return {group,hit,wing}
  }
  let drag:{pointer:number;plane:T.Plane;anchor:T.Vector3;start:T.Matrix4;screen:T.Vector2;changed:boolean}|undefined
  canvas.addEventListener('pointerdown',e=>{
    if(!active||busy||interior.showing()||!free||placing||measuring||!e.isPrimary||e.button!==0)return
    aim(e)
    const result=hitItem()
    if(!result)return
    const {group,hit}=result
    if(!selectedIds().has(group.userData.id))pickItem(group.userData.id)
    const plane=new T.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new T.Vector3()),hit.point)
    drag={pointer:e.pointerId,plane,anchor:hit.point,start:resolveLayout(state(),frames).get(item.value)!,
      screen:new T.Vector2(e.clientX,e.clientY),changed:false}
    controls.enabled=false
    canvas.setPointerCapture(e.pointerId)
    press=undefined;e.stopImmediatePropagation()
  },true)
  canvas.addEventListener('pointermove',e=>{
    if(!drag||drag.pointer!==e.pointerId||!active||busy)return
    aim(e)
    const p=ray.ray.intersectPlane(drag.plane,new T.Vector3())
    if(!p||!drag.changed&&drag.screen.distanceTo(new T.Vector2(e.clientX,e.clientY))<5)return
    drag.changed=true
    const target=drag.start.clone().setPosition(new T.Vector3().setFromMatrixPosition(drag.start).add(p.sub(drag.anchor)))
    xyz.set(target);run(()=>move(target))
  },true)
  function release(e:PointerEvent){
    if(!drag||drag.pointer!==e.pointerId)return
    drag=undefined;controls.enabled=!interior.active()
    if(e.type!=='pointerup'&&active)focus()
    if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId)
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'] as const)canvas.addEventListener(event,release,true)
  let press:T.Vector2|undefined
  canvas.addEventListener('pointerdown',e=>{
    press=active&&!busy&&!interior.active()&&e.isPrimary&&!gizmo.axis?new T.Vector2(e.clientX,e.clientY):undefined
  })
  canvas.addEventListener('pointerup',e=>{
    const xy=new T.Vector2(e.clientX,e.clientY)
    if(!active||!press||xy.distanceTo(press)>6||busy)return
    press=undefined
    aim(e)
    const result=hitItem()
    if(!result)return
    const {group,hit,wing}=result
    if(measuring){
      if(overlay.distance(hit.point)){measuring=false;toggle(btn('ruler'),false)}
      report(el('readout').textContent!)
      return
    }
    if(placing){
      if(!hit.face||wing){report('请点选舱壁，避开太阳翼和已有接口');return}
      const normal=hit.face.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(hit.object.matrixWorld))
      if(normal.dot(ray.ray.direction)>0)normal.negate()
      normal.transformDirection(group.matrixWorld.clone().invert())
      const q=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,0,1),normal)
      const localPoint=group.worldToLocal(hit.point.clone()).addScaledVector(normal,.53)
      newPort(new T.Matrix4().makeRotationFromQuaternion(q).setPosition(localPoint))
    }else if(group.userData.id)pickItem(group.userData.id,e.shiftKey||e.ctrlKey||e.metaKey)
  })
  function displayCamera(){
    const result=cameraTools.sceneCamera()
    overlay.project(result)
    return result
  }
  return {enter,leave,tick,displayCamera,currentPlan:()=>structuredClone(repo.current),
    savedPlans:async()=>{await repo.ready;return structuredClone([...repo.files.values()])},
    active:()=>active,objects:view.objects,updateGeometry:view.updateGeometry,animating:()=>!!motion,
    source:()=>active&&item.value?selected().model:null,
    visible:(id:ModuleId)=>active&&state().instances.some(i=>i.model===id)}
}
