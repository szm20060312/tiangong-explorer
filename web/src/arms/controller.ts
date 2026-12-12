import * as T from 'three'
import {OBB} from 'three/addons/math/OBB.js'
import {matrix,pose,type Frames} from '../layout'
import {instance,members,movePart,parentId,resolveLayout,verified,type LayoutV2} from '../workspace'
import {obstacles,type Obstacle} from '../clearance'
import {position} from '../construction'
import {anchors,fixture,handhold,payload,robot} from './hardware'
import {armCollision,chain,faceFixture,forwardArm,homeAngles,interpolated,pathProblem,planArm,rad,
  type ArmFrame,type ArmKind,type ArmState} from './kinematics'
import panel from './panel.html?raw'
import './styles.css'

type Job={type:'move'|'grip'|'drop'|'inspect'|'anchor'|'replace';key:string}
type Spot={name:string;frame:T.Matrix4;role:'socket'|'base'|'load'|'part'}
type Context={current:()=>LayoutV2;objects:Record<string,T.Object3D>;commit:(layout:LayoutV2,event?:Job)=>void;
  exit:()=>void;notify?:(s:string)=>void}
const el=(id:string)=>document.getElementById('arm-'+id)!
const menu=(id:string)=>el(id) as HTMLSelectElement
const btn=(id:string)=>el(id) as HTMLButtonElement
const trans=(x:number,y:number,z:number)=>new T.Matrix4().makeTranslation(x,y,z)
const loadNames:Record<string,string>={cargo:'实验载荷',old:'在役设备',spare:'备用设备'}
const startSlots:Record<string,string>={cargo:'airlock',old:'service',spare:'reserve'}
const slots=[['airlock','货物气闸出口'],['outside','舱外安装座'],['service','工作机位'],['reserve','备件架'],['return','回收架']] as const
const armTitle={large:'天和大臂',small:'问天小臂',pair:'组合臂'}
const bounded=(n:number,low:number,high:number)=>Math.max(low,Math.min(high,n))
export function armControls(scene:T.Scene,frames:Frames,canvas:HTMLCanvasElement,invalidate:()=>void){
  document.getElementById('viewport')!.insertAdjacentHTML('beforeend',panel)
  const ui=el('panel'),root=new T.Group()
  scene.add(root);root.visible=false
  let ctx:Context|undefined,state:ArmState
  let fixed:Obstacle[]=[],base=new T.Matrix4(),rig:ReturnType<typeof robot>
  const cache=new Map<ArmKind,ReturnType<typeof robot>>()
  const loads=new Map<string,T.Object3D>(),spots=new Map<string,Spot>()
  let layout:LayoutV2,world:Map<string,T.Matrix4>
  const fixtures=new T.Group()
  root.add(fixtures)
  const item=(key:string)=>{
    const s=spots.get(key)
    if(!s)throw Error('当前构型中没有对应抓取点')
    return s
  }
  const held=()=>state.grip?.id
  const mode=()=>menu('kind').value as ArmKind
  let angleFields:{slider:HTMLInputElement;out:HTMLElement}[]=[]
  let sequence:(()=>void)[]=[]
  let track:{from:number[];to:number[];time:number;length:number}|undefined
  let wrist=false,grasping=false
  const fields=['位置 m','角度 °'].flatMap((text,k)=>{
    const row=document.createElement('div')
    row.className='pose-row';row.append(text);el('pose').append(row)
    return ['X','Y','Z'].map(axis=>{
      const wrap=document.createElement('label'),input=document.createElement('input')
      input.type='number';input.step=k?'5':'.1';input.setAttribute('aria-label','末端'+text+axis)
      wrap.append(axis,input);row.append(wrap);return input
    })
  })
  function say(s:string){el('status').textContent=s;ctx?.notify?.(s)}
  function cancel(){
    sequence=[];track=undefined;grasping=false
    for(const row of angleFields)row.out.textContent=row.slider.value+'° · 0°/s'
  }
  function handle(fn:()=>void){
    try{if(ctx)fn()}catch(e){cancel();say(e instanceof Error?e.message:'作业无法完成');update()}
  }
  function on(id:string,fn:()=>void){el(id).onclick=()=>handle(fn)}
  function fk(q=state.angles){return forwardArm(state.kind,base,q,state.reverse)}
  function set(m:T.Matrix4,node:T.Object3D){m.decompose(node.position,node.quaternion,node.scale);node.updateMatrixWorld(true)}
  function gripWorld(frame:ArmFrame){return frame.tip.clone().multiply(matrix(state.grip!.offset))}
  function source(id:string){return world.get(id)!.clone().multiply(handhold(instance(layout,id)))}
  function nextPoses(frame:ArmFrame){
    const id=held()
    if(!id||loads.has(id))return
    const delta=gripWorld(frame).multiply(source(id).invert())
    const moved=new Map<string,T.Matrix4>()
    for(const key of members(layout,id))moved.set(key,delta.clone().multiply(world.get(key)!))
    return moved
  }
  function collision(q:number[]){
    const pose=fk(q)
    const issue=armCollision(state.kind,pose,fixed)
    if(issue)return issue
    if(!state.grip)return
    const moved=nextPoses(pose)
    if(moved){
      for(const [key,m] of moved){
        for(const a of obstacles(instance(layout,key),m))for(const b of fixed)
          if(a.box.intersectsOBB(b.box,1e-9))return a.name+' 与 '+b.name+' 相交'
      }
    }else{
      const m=gripWorld(pose)
      const box=new OBB(new T.Vector3(),new T.Vector3(.31,.25,.26)).applyMatrix4(m)
      box.center.set(0,0,-.58).applyMatrix4(m)
      const hit=fixed.find(b=>b.box.intersectsOBB(box))
      if(hit)return '载荷与'+hit.name+'相交'
    }
  }
  function refreshObstacles(){
    const selected=held(),skip=selected&&!loads.has(selected)?members(layout,selected):new Set<string>()
    fixed=layout.instances.filter(i=>!skip.has(i.id)).flatMap(i=>obstacles(i,world.get(i.id)!))
    for(const [id] of loads)if(id!==selected&&spots.has(id)){
      const spot=item(id)
      const box=new OBB(new T.Vector3(),new T.Vector3(.31,.25,.24)).applyMatrix4(spot.frame)
      box.center.set(0,0,-.60).applyMatrix4(spot.frame)
      fixed.push({box,id,name:spot.name,part:'箱体'})
    }
  }
  function update(velocity?:number[]){
    if(!ctx||!state)return
    const frame=fk()
    rig.apply(frame,state.reverse)
    rig.camera.aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight)
    rig.camera.updateProjectionMatrix()
    if(state.grip){
      const id=state.grip.id
      if(loads.has(id))set(gripWorld(frame),loads.get(id)!)
      else nextPoses(frame)?.forEach((m,key)=>set(m,ctx!.objects[key]))
    }
    angleFields.forEach(({slider,out},i)=>{
      slider.value=(state.angles[i]/rad).toFixed(1)
      out.textContent=slider.value+'° · '+((velocity?.[i]??0)/rad).toFixed(1)+'°/s'
    })
    const p=position(base.clone().invert().multiply(frame.tip))
    el('base').textContent=item(state.base).name+' · '+state.angles.length+' 轴'
    el('load').textContent=(held()?'抓取中 · '+item(held()!).name:'末端空闲')+'　XYZ '+p.toArray().map(v=>v.toFixed(2)).join(' / ')+' m'
    btn('release').disabled=!state.grip
    btn('grip').disabled=!!state.grip
    btn('restore').disabled=!state.saved
    menu('kind').disabled=!!state.grip||!!track
    invalidate()
  }
  function read(){
    const tip=base.clone().invert().multiply(fk().tip),r=new T.Euler().setFromRotationMatrix(tip)
    const values=[...position(tip).toArray(),r.x/rad,r.y/rad,r.z/rad]
    fields.forEach((field,i)=>field.value=values[i].toFixed(4))
  }
  function command(){
    const values=fields.map(f=>f.valueAsNumber)
    if(values.some(n=>!Number.isFinite(n)))throw Error('请填完整的末端位置和角度')
    const [x,y,z,a,b,c]=values
    return base.clone().multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(a*rad,b*rad,c*rad)).setPosition(x,y,z))
  }
  function persist(event?:Job){
    if(!ctx)return
    let next=layout
    const id=held(),moved=nextPoses(fk())
    if(id&&moved)next=movePart(layout,id,moved.get(id)!,frames)
    const saved=structuredClone(state)
    if(saved.grip&&loads.has(saved.grip.id))saved.loads[saved.grip.id]=pose(gripWorld(fk()))
    if(state.grip&&moved)saved.grip=structuredClone(state.grip)
    next={...next,arm:saved}
    ctx.commit(verified(next,frames),event)
    layout=next
    world=resolveLayout(layout,frames)
    refreshObstacles()
  }
  function targets(){
    const target=menu('target'),prev=target.value
    target.replaceChildren()
    for(const [k,s] of spots)target.add(new Option(s.name,k))
    if(spots.has(prev))target.value=prev
  }
  function makeFixtures(){
    fixtures.clear();spots.clear();loads.clear()
    const bases=anchors(layout,world)
    const start=bases.find(b=>instance(layout,b.host).model===(state.kind==='small'?'Wentian':'Tianhe'))
    if(!start)throw Error('请先添加对应的天和或问天舱段')
    if(!bases.some(b=>b.key===state.base))state.base=start.key
    base=bases.find(b=>b.key===state.base)!.frame.clone()
    const register=(key:string,spot:Spot,node:T.Object3D)=>{
      spots.set(key,spot);set(spot.frame,node);fixtures.add(node)
    }
    for(const b of bases)register(b.key,{name:b.label,frame:b.frame,role:'base'},fixture())
    const scale=state.kind==='small' ? .74 : 1
    const science=layout.instances.find(part=>part.model==='Mengtian'&&members(layout,start.host).has(part.id))
    const locations=[[2.6,1.2,1.1],[3.6,-1.7,1.1],[-2.85,-1.6,1.1],[-3.2,1.45,1.1],[.35,2.8,1.1]]
    for(const [i,[key,name]] of slots.entries()){
      const [x,y,z]=locations[i]
      const frame=key==='airlock'&&science?
        world.get(science.id)!.clone().multiply(new T.Matrix4().makeRotationX(Math.PI).setPosition(10.6,0,-3.22)):
        start.frame.clone().multiply(trans(x*scale,y*scale,z))
      register(key,{name:name+' · 教学工位',role:'socket',frame},fixture())
    }
    for(const key of Object.keys(loadNames)){
      const m=held()===key?gripWorld(fk()):state.loads[key]?matrix(state.loads[key]):item(state.stations[key]??startSlots[key]).frame.clone()
      const node=payload(key)
      register(key,{name:loadNames[key],role:'load',frame:m},node);loads.set(key,node)
    }
    const station=members(layout,parentId(state.base))
    for(const part of layout.instances)if(!station.has(part.id)){
      register(part.id,{name:part.name+' · 抓取点',role:'part',frame:source(part.id)},fixture())
    }
    refreshObstacles()
    targets()
  }
  function rebuild(){
    makeFixtures()
    if(rig)rig.root.removeFromParent()
    rig=cache.get(state.kind)??robot(state.kind)
    cache.set(state.kind,rig);root.add(rig.root)
    menu('kind').value=state.kind
    const list=el('joints')
    list.replaceChildren()
    angleFields=chain(state.kind).map((joint,i)=>{
      const row=document.createElement('label'),slider=document.createElement('input')
      slider.type='range';slider.min=String(-joint.limit/rad);slider.max=String(joint.limit/rad);slider.step='.1'
      slider.setAttribute('aria-label','关节 '+(i+1)+' 角度')
      slider.disabled=state.fault===i
      const out=document.createElement('span'),desc=document.createElement('small')
      desc.textContent='±'+Math.round(joint.limit/rad)+'° · 额定 '+(joint.speed/rad).toFixed(0)+'°/s'
      row.append('J'+(i+1),slider,out,desc);list.append(row)
      slider.oninput=()=>handle(()=>{
        const q=state.angles.slice()
        q[i]=slider.valueAsNumber*rad
        cancel();startMove(q);say('调整关节 '+(i+1))
      })
      return {slider,out}
    })
    update();read()
  }
  function startMove(to:number[]){
    if(state.fault!==undefined&&Math.abs(state.angles[state.fault]-to[state.fault])>1e-5)throw Error('故障关节已锁止')
    const problem=pathProblem(state.angles,to,collision)
    if(problem)throw Error(problem)
    const limits=chain(state.kind)
    const length=Math.max(.02,...to.map((v,i)=>1.5*Math.abs(v-state.angles[i])/limits[i].speed))
    track={from:state.angles.slice(),to:to.slice(),time:0,length}
  }
  function continueRoute(){
    if(track)return
    const fn=sequence.shift()
    if(fn){fn();if(!track)continueRoute()}
    else {update();read()}
  }
  function waypoint(goal:T.Matrix4){
    const moves=planArm(state,base,goal,collision)
    for(const q of moves.reverse())sequence.unshift(()=>startMove(q))
  }
  function go(actions:(()=>void)[]){
    cancel();sequence=actions;say('正在规划机械臂运动')
    continueRoute()
  }
  function grasp(key:string){
    const spot=item(key)
    if(state.grip||!['load','part'].includes(spot.role))throw Error('选择可移动载荷或游离舱段')
    return [()=>waypoint(faceFixture(spot.frame,.36)),()=>waypoint(faceFixture(spot.frame)),()=>{
      state.grip={id:key,offset:pose(fk().tip.clone().invert().multiply(spot.frame))}
      delete state.stations[key]
      if(spot.role==='part'){
        for(const obj of fixtures.children)if(obj.position.distanceTo(position(spot.frame))<.001)obj.visible=false
      }
      grasping=true
      refreshObstacles();persist({type:'grip',key});say('已抓取 '+spot.name)
    },()=>waypoint(faceFixture(spot.frame,.52))]
  }
  function release(slot?:string){
    if(!state.grip)throw Error('末端未抓取物件')
    const key=state.grip.id
    if(loads.has(key)){
      if(slot){
        state.stations[key]=slot
        delete state.loads[key]
      }else state.loads[key]=pose(gripWorld(fk()))
    }else persist()
    state.grip=undefined;grasping=false
    makeFixtures()
    persist({type:'drop',key:slot??key})
    say(slot?'安装完成 · '+item(slot).name:'已释放 '+item(key).name)
  }
  function deliver(key:string){
    const spot=item(key)
    if(spot.role!=='socket'||!held()||!loads.has(held()!))throw Error('请抓取设备后选择安装座')
    if(Object.values(state.stations).includes(key))throw Error('目标安装座已占用')
    return [()=>waypoint(faceFixture(spot.frame,.55)),()=>waypoint(faceFixture(spot.frame)),()=>release(key),
      ()=>waypoint(faceFixture(spot.frame,.5))]
  }
  function tick(dt:number){
    if(!ctx||!track||document.hidden)return
    const active=track,speed=Number(menu('speed').value),step=Math.min(.1,Math.max(0,dt))*speed
    active.time+=step
    const t=bounded(active.time/active.length,0,1)
    const angles=interpolated(active.from,active.to,t*t*(3-2*t))
    const issue=collision(angles)
    if(issue){cancel();say(issue);return}
    const velocity=angles.map((q,i)=>(q-state.angles[i])/Math.max(.00001,dt))
    state.angles=angles;update(velocity)
    if(t>=1)handle(()=>{
      track=undefined
      if(!sequence.length){
        persist({type:'move',key:state.kind})
        if(grasping)say('已抓取 · 可选择目标安装座')
        else if(!el('status').textContent?.includes('完成'))say('动作完成')
      }
      continueRoute()
    })
  }
  function change(kind:ArmKind){
    if(state?.grip)throw Error('请先释放物件')
    const target=kind==='small'?'Wentian':'Tianhe'
    if(!layout.instances.some(i=>i.model===target)||kind==='pair'&&!layout.instances.some(i=>i.model==='Wentian')){
      if(state)menu('kind').value=state.kind
      throw Error(kind==='pair'?'级联需天和与问天同时在场':'缺少对应舱段')
    }
    cancel()
    const bases=anchors(layout,world)
    const origin=kind==='pair'?bases.find(b=>b.key.endsWith('/arm2')&&instance(layout,b.host).model==='Tianhe'):undefined
    state={kind,base:origin?.key??'',angles:homeAngles(kind),reverse:false,
      stations:state?.stations??{...startSlots},loads:state?.loads??{},fault:state?.fault}
    rebuild();say(armTitle[kind]+' · 估算行程')
  }
  function open(context:Context){
    if(ctx)close()
    ctx=context
    layout=context.current();world=resolveLayout(layout,frames)
    const kind=layout.instances.some(i=>i.model==='Tianhe')?'large':'small'
    if(!layout.instances.some(i=>i.model==='Tianhe'||i.model==='Wentian')){
      ctx=undefined;throw Error('机械臂作业需要天和或问天')
    }
    if(layout.arm&&anchors(layout,world).some(b=>b.key===layout.arm!.base)){
      state=structuredClone(layout.arm)
      if(state.grip&&!Object.hasOwn(loadNames,state.grip.id)&&!world.has(state.grip.id))state.grip=undefined
      rebuild()
    }else{
      state={kind,base:'',angles:homeAngles(kind),reverse:false,stations:{...startSlots},loads:{}}
      change(kind)
    }
    wrist=false;btn('camera').setAttribute('aria-pressed','false')
    root.visible=true;ui.hidden=false;document.querySelector('main')!.classList.add('operating-arm')
    say(armTitle[state.kind]+' · 选择关节或自动作业')
    invalidate()
  }
  function close(){
    if(!ctx)return
    cancel()
    const closing=ctx
    ctx=undefined;wrist=false
    ui.hidden=true;root.visible=false;document.querySelector('main')!.classList.remove('operating-arm')
    closing.exit();invalidate()
  }
  function selected(){return menu('target').value}
  menu('kind').onchange=()=>handle(()=>{change(mode());persist()})
  on('stop',()=>{cancel();persist();say('已停止 · 保持当前姿态');update()})
  on('close',()=>{cancel();persist();close()})
  on('save',()=>{state.saved=state.angles.slice();persist();update();say('已记忆关节姿态')})
  on('restore',()=>go([()=>startMove(state.saved!)]))
  on('home',()=>go([()=>startMove(homeAngles(state.kind))]))
  on('camera',()=>{wrist=!wrist;btn('camera').setAttribute('aria-pressed',String(wrist));invalidate()})
  on('fill',read)
  on('go',()=>go([()=>waypoint(command())]))
  on('inspect',()=>{
    const key=selected()
    go([()=>waypoint(faceFixture(item(key).frame,1.25)),()=>{wrist=true;btn('camera').setAttribute('aria-pressed','true')
      say('巡检完成 · '+item(key).name);persist({type:'inspect',key})}])
  })
  on('grip',()=>go(grasp(selected())))
  on('release',()=>{cancel();release();update()})
  on('transfer',()=>go(deliver(selected())))
  on('exchange',()=>{
    if(state.stations.old!=='service'||state.stations.spare!=='reserve')throw Error('在役设备或备件不在原位')
    go([...grasp('old'),()=>sequence.unshift(...deliver('return')),()=>sequence.unshift(...grasp('spare')),
      ()=>sequence.unshift(...deliver('service')),()=>{persist({type:'replace',key:'service'});say('设备更换完成')}])
  })
  on('step',()=>{
    const key=selected(),spot=item(key)
    if(state.grip||spot.role!=='base'||key===state.base)throw Error('请先释放载荷并选择另一基座')
    if(!members(layout,parentId(state.base)).has(parentId(key)))throw Error('目标基座与当前基座未连接')
    go([()=>waypoint(faceFixture(spot.frame,.4)),()=>waypoint(faceFixture(spot.frame)),()=>{
      state.base=key;state.reverse=!state.reverse;base=spot.frame.clone()
      rebuild();persist({type:'anchor',key});say('新基座锁定，原基座已释放')
    }])
  })
  return {open,close,tick,active:()=>!!ctx,camera:()=>ctx&&wrist?rig.camera:null,
    fault(index?:number){if(!ctx)return;cancel();state.fault=index;rebuild();persist()},
    snapshot:()=>ctx?structuredClone(state):undefined}
}
