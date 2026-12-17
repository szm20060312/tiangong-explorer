import {Quaternion,Raycaster,Vector2,Vector3,type PerspectiveCamera,type Scene,type Object3D} from 'three'
import {pose,type CraftId,type Frames,type ModuleId,type Pose} from '../layout.ts'
import {instanceView} from '../instance-view.ts'
import {resolveLayout,type LayoutV2,type SaveFile} from '../workspace.ts'
import {uid} from '../saves.ts'
import {type ModelId} from '../catalog.ts'
import type {interiorViewer} from '../interior.ts'
import type {exteriorCamera} from '../exterior-camera.ts'
import type {armControls} from '../arms/controller.ts'
import type {environment} from '../orbit/environment.ts'
import {referenceOrbit} from '../orbit/earth.ts'
import {archive,checkpoint,type restore} from '../physics/records.ts'
import type {Command,Journal,RunConfig,SimulationState,Telemetry,WorkerReply,WorkerRequest} from '../physics/contracts.ts'
import {asSample,kepler} from '../physics/trajectory.ts'
import {wingName,wingMatrix} from '../physics/wings.ts'
import {faulty} from '../physics/resources.ts'
import {setup} from './setup.ts'
import * as i18n from '../i18n/ui.ts'
import {dashboard} from './dashboard.ts'
import {experiment} from './experiment.ts'
import {fmt,set} from './controls.ts'

type Options={
  scene:Scene;groups:Record<ModuleId,Object3D>;frames:Frames;camera:PerspectiveCamera;canvas:HTMLCanvasElement
  loadCraft:(id:CraftId)=>Promise<void>;invalidate:()=>void;navigation:ReturnType<typeof exteriorCamera>
  interior:ReturnType<typeof interiorViewer>;getArm:()=>Promise<ReturnType<typeof armControls>>
  loadEnvironment:()=>Promise<ReturnType<typeof environment>>;plans:()=>Promise<SaveFile[]>
  copyToBuild:(layout:LayoutV2,name:string)=>void
  activate:()=>void;exit:()=>void
}
type StateReply=Extract<WorkerReply,{type:'state'}>
const q=(p:Pose)=>new Quaternion().fromArray(p.rotation)
const t=(p:Pose)=>new Vector3().fromArray(p.translation)
export function simulation(options:Options){
  const {scene,groups,frames,loadCraft,invalidate,interior,navigation,canvas,camera}=options
  const view=instanceView(scene,groups,frames,loadCraft,invalidate),files=archive()
  const packed=Object.fromEntries(Object.entries(frames).map(([k,v])=>[k,pose(v)]))
  const main=document.querySelector('main')!
  let worker:Worker|undefined,sky:Awaited<ReturnType<Options['loadEnvironment']>>|undefined
  let arm:Awaited<ReturnType<Options['getArm']>>|undefined
  let s:SimulationState,previous:SimulationState|undefined,rows:Telemetry[]=[],commands:Journal[]=[]
  let active=false,busy=false,lag=0,now=0,blend=0,interval=0,epoch=0,wasSky=false
  let signature='',fileId='',lastSave=0,broken=false
  const transmit=(req:WorkerRequest)=>worker?.postMessage(req)
  let lab:ReturnType<typeof experiment>|undefined
  const exportRun=(name=s.config.name,id?:string)=>checkpoint(s,rows,commands,name,id)
  async function save(name?:string){
    if(!active||!s)return
    const automatic=name===undefined
    if(!automatic&&!name.trim()){ui.notice('请填写检查点名称');return}
    const record=exportRun(name??('自动 · '+s.config.name),automatic?fileId:undefined)
    lastSave=performance.now()
    try{
      await files.save(record)
      if(active){
        set('local','最近保存于 '+new Date(record.updatedAt).toLocaleTimeString(i18n.languageTag()))
        if(!automatic)ui.notice('检查点已保存 · '+name)
      }
    }catch{
      set('local','未写入本机，请在记录页导出 JSON。')
      if(!automatic)ui.notice('未能保存，请导出 JSON。')
    }
  }
  function select(id:string){
    if(!active||arm?.active())return
    view.show(s.layout,id);paint(1)
    navigation.sync()
  }
  function control(command:Command){
    if(!active)return
    if(command.type==='insert'){
      const pending=epoch
      void view.prepare({schemaVersion:2,links:[],roots:{},instances:[{id:'new',model:command.model,name:'新舱船',ports:[]}]})
        .then(()=>{if(active&&pending===epoch)transmit({type:'control',command})})
        .catch(()=>ui.notice('型号加载失败，请重试'))
      return
    }
    if(command.type==='play'||command.type==='pause')lag=0
    transmit({type:'control',command})
  }
  async function openArm(){
    if(!s.reference)return
    if(s.layout.instances.some(i=>faulty(s,i.id,'joint')||s.stores[i.id].devices.joint?.state==='维修中')){
      ui.notice('机械臂关节锁止，请先完成维修');return
    }
    const ticket=epoch
    control({type:'pause'})
    try{
      arm=await options.getArm()
      if(!active||ticket!==epoch)return
      paint(1)
      arm.open({current:()=>s.layout,objects:view.objects,commit(layout,event){
        control({type:'arm',layout,action:event?.type,key:event?.key})
      },exit(){if(active){select(ui.module.value);invalidate()}}})
    }catch(e){ui.notice((e as Error).message)}
  }
  const ui=dashboard({control,exit:options.exit,save:name=>void save(name),select,arm:()=>void openArm(),
    copyToBuild(){
      if(s.playing||busy)throw Error('请暂停运行，等待当前步完成')
      if(!s.layout.instances.length)throw Error('请先添加舱船')
      options.copyToBuild(structuredClone(s.layout),i18n.t('模拟副本')+' · '+s.config.name.slice(0,65)+' · T+'+s.elapsed.toFixed(1)+' s')
    },
    experiment(){
      if(broken)throw Error('请先恢复检查点')
      if(s.playing)control({type:'pause'})
      lab??=experiment(transmit,frames)
      lab.open(s)
    },
    newRun(restore){control({type:'pause'});void choose(undefined,restore)},
    showMap(){sky?.open();void sky?.activate()},
    enter(id){
      if(!active||!id)return
      sky?.follow()
      if(s.rate>10)control({type:'warp',rate:1})
      interior.workspace(s.layout);interior.syncDoors(s.doors);void interior.enter(id)
    },
    diagnostic:(id,key,factor)=>transmit({type:'diagnostic',id,key,factor}),exportRun:()=>exportRun()})
  function bindInterior(){
    interior.context('simulation',{
      read(id){
        const r=s.stores[id]
        if(!r)return
        const settings={...r.settings}
        for(const [key,d] of Object.entries(r.devices))if(['待机','故障','维修中'].includes(d.state))settings[key]=false
        return settings
      },
      write:(id,key,value)=>control({type:'device',id,key,value}),
      blocked(id,key){
        const state=s.stores[id]?.devices[key]?.state
        return state&&['故障','维修中'].includes(state)?'当前设备'+state:undefined
      },
      info(id){
        const r=s.stores[id]
        return r?'电量 '+fmt(100*r.charge/r.capacity,0)+'%   '+fmt(r.pressure/1000)+' kPa   '+fmt(r.temperature-273.15)+' °C':''
      },
      door(port,open){control({type:'door',port,open})}
    })
  }
  function paint(alpha:number){
    if(!active||arm?.active()||!s.reference)return
    const roots:LayoutV2['roots']={}
    for(const [id,p] of Object.entries(s.layout.roots)){
      const old=previous?.layout.roots[id]
      roots[id]=old&&alpha<1?{translation:t(old).lerp(t(p),alpha).toArray(),rotation:q(old).slerp(q(p),alpha).toArray()}:p
    }
    const world=resolveLayout({...s.layout,roots},frames)
    for(const item of s.layout.instances){
      const node=view.objects[item.id]
      if(!node)continue
      world.get(item.id)!.decompose(node.position,node.quaternion,node.scale)
      const wing=node.getObjectByName(wingName(item.model))
      if(wing){
        const start=previous?.stores[item.id]?.tracking??s.stores[item.id].tracking
        const delta=s.stores[item.id].tracking-start
        const angle=start+alpha*Math.atan2(Math.sin(delta),Math.cos(delta))
        wingMatrix(item,angle).decompose(wing.position,wing.quaternion,wing.scale)
      }
      node.updateMatrixWorld(true)
    }
    invalidate()
  }
  function receive(reply:WorkerReply){
    if(!active)return
    if(reply.type==='comparison'){lab?.receive(reply);return}
    if(reply.type==='error'){
      busy=false;ui.notice(reply.message)
      if(s.playing)control({type:'pause'})
      interior.syncDoors(s.doors)
      return
    }
    if(reply.type==='diagnostic'){set('change',reply.text);return}
    const reset=!!reply.initialized||reply.command?.type==='reset'
    const next=reply.state
    const shape=JSON.stringify([next.layout.instances,next.layout.links])
    const rebuild=signature!==shape||reset
    const stamp=performance.now()
    const oldTime=s?.elapsed??0
    previous=rebuild?undefined:s
    s=next;signature=shape
    if(reply.command?.type==='reset'){rows=[];commands=[];fileId=uid()}
    else if(reply.command&&reply.command.type!=='inspect')commands.push({time:oldTime,command:reply.command})
    if(reply.record){
      if(rows.at(-1)?.time===reply.record.time)rows[rows.length-1]=reply.record
      else rows.push(reply.record)
    }
    if(!reply.command&& !reply.initialized)busy=false
    if(!s.playing||reset||s.rate!==previous?.rate)lag=0
    interval=Math.max(16,Math.min(120,stamp-now));now=stamp;blend=0
    if(rebuild){
      view.show(s.layout,'')
      interior.workspace(s.layout,reset)
    }else if(interior.active())interior.workspace(s.layout)
    interior.syncDoors(s.doors)
    if(interior.active()&&(reply.command||reply.record))interior.updateEquipment()
    ui.show(s,rows,reset,reply.command)
    if(rebuild||!s.playing||!previous){paint(1);blend=1}
    if(rebuild&&s.reference)requestAnimationFrame(()=>{
      if(active)navigation.frame(null,reset?new Vector3(.33,.83,-.41).normalize():undefined)
    })
    const stop=previous?.playing&&!s.playing
    if(stop&&s.pausedBy&&s.pausedBy!=='手动暂停')ui.notice(s.pausedBy)
    if(reset||stop||stamp-lastSave>15000||reply.command&&!['play','warp','predict'].includes(reply.command.type))void save()
    if(document.hidden&&s.playing)control({type:'pause'})
  }
  const choose=setup(frames,files,options.plans,start)
  async function start(config:RunConfig,restored?:ReturnType<typeof restore>){
    const ticket=++epoch
    const candidate=new Worker(new URL('../physics/worker.ts',import.meta.url),{type:'module'})
    try{
      const ready=new Promise<StateReply>((resolve,reject)=>{
        candidate.onmessage=({data}:MessageEvent<WorkerReply>)=>{
          if(data.type==='state')resolve(data)
          else reject(Error(data.type==='error'?data.message:'启动失败'))
        }
        candidate.onerror=e=>reject(Error(e.message||'后台计算模块加载失败'))
        const request:WorkerRequest={type:'initialize',frames:packed,config,state:restored?.state}
        candidate.postMessage(request)
      })
      const [reply,env]=await Promise.all([ready,options.loadEnvironment(),view.prepare(restored?.state.layout??config.layout)])
      if(ticket!==epoch)throw Error('已取消载入')
      if(active){void save();worker?.terminate()}
      else wasSky=env.active()
      options.activate();main.classList.add('simulating')
      bindInterior()
      sky=env;sky.close()
      active=true;broken=false;worker=candidate;busy=false
      fileId=uid();rows=restored?.rows??[];commands=restored?.commands??[]
      worker.onmessage=({data}:MessageEvent<WorkerReply>)=>receive(data)
      worker.onerror=e=>{
        broken=true;busy=false;s.playing=false;s.pausedBy='计算中断，请恢复检查点'
        lab?.fail()
        ui.show(s,rows,false);ui.notice(e.message||s.pausedBy)
      }
      ui.active(true);receive(reply)
      navigation.use(view.objects,ui.module)
      sky.setFeed({
        sample:()=>s.bodies[s.reference]?asSample(s.bodies[s.reference]):referenceOrbit(s.utc),
        predict:seconds=>s.bodies[s.reference]?asSample(kepler(s.bodies[s.reference],seconds)):referenceOrbit(s.utc+seconds),
        caption:'运行模拟 · 参考站密切二体轨迹，前后各一圈，未外推后续机动'
      })
      void sky.activate()
    }catch(e){candidate.terminate();throw e}
  }
  function leave(){
    if(!active)return
    void save();epoch++;active=false
    worker?.terminate();worker=undefined
    lab?.close()
    arm?.close();sky?.close();sky?.setFeed()
    if(!wasSky)sky?.disable()
    ui.active(false);view.clear();main.classList.remove('simulating')
    navigation.use(groups,document.querySelector<HTMLSelectElement>('#module-select')!)
  }
  function tick(dt:number){
    if(!active||broken||document.hidden)return
    if(s.playing){
      lag=Math.min(.24*s.rate,lag+Math.min(dt,.2)*s.rate)
      const quantum=s.guidance?.capture ? .05:s.rate>=600?10:s.rate>=60?1:s.rate>=5 ? .2:s.rate<1 ? .01:.025
      const seconds=Math.floor(lag/quantum)*quantum
      if(!busy&&seconds>0){lag-=seconds;busy=true;transmit({type:'advance',seconds})}
    }
    if(blend<1){blend=Math.min(1,blend+1000*dt/interval);paint(blend)}
  }
  function background(){
    if(!active)return
    lag=0
    control({type:'pause'});void save()
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)background()})
  window.addEventListener('pagehide',background)
  return {active:()=>active,choose,leave,tick,objects:view.objects,updateGeometry:view.updateGeometry,
    visible:(model:ModelId)=>!!s?.layout.instances.some(i=>i.model===model),
    source:()=>s?.layout.instances.find(i=>i.id===ui.module.value)?.model??null,
    pick(e:PointerEvent){
      if(!active||interior.active()||arm?.active())return
      const rect=canvas.getBoundingClientRect(),ray=new Raycaster()
      ray.setFromCamera(new Vector2((e.clientX-rect.left)/rect.width*2-1,1-2*(e.clientY-rect.top)/rect.height),camera)
      let hit:Object3D|undefined=ray.intersectObjects(Object.values(view.objects),true)[0]?.object
      while(hit&&!hit.userData.id)hit=hit.parent??undefined
      if(hit)ui.select(hit.userData.id)
    }}
}
