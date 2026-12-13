import {Matrix4,Vector3} from 'three'
import {checkClearance} from './clearance.ts'
import type {ArmState} from './arms/kinematics.ts'
import {angleLimits,socketIds} from './arms/limits.ts'
import type {CabinStore} from './cabin/devices.ts'
import {cabinPorts,craftFiles,isCraft,matingTransform,matrix,names,owner,portNames,pose,
  validateLayout,type Frames,type Layout,type Port,type Pose} from './layout.ts'

import {catalog,isExtra,extraFrame,modelIds,type ModelId} from './catalog.ts'

export type ModuleTemplate={
  model:ModelId; name:string; ports:string[]; asset:string; interior:string|null
}
export type PortInstance={id:string;name:string;kind:'added'|'moved';local:Pose}
export type ModuleInstance={id:string;model:ModelId;name:string;ports:PortInstance[];wingTilt?:number;deployed?:boolean}
export type Connection={host:string;guest:string;twistDeg:number}
export type LayoutV2={schemaVersion:2;instances:ModuleInstance[];roots:Record<string,Pose>;links:Connection[];arm?:ArmState;equipment?:CabinStore}
export type SaveFile={version:2;id:string;name:string;updatedAt:string;layout:LayoutV2}
export type LayoutV3=Omit<LayoutV2,'schemaVersion'>&{schemaVersion:3;equipment:CabinStore}
export type SaveFileV3={version:3;kind:'construction';id:string;name:string;updatedAt:string;layout:LayoutV3}
export function v3Layout(state:LayoutV2):LayoutV3{
  return {...structuredClone(state),schemaVersion:3,equipment:structuredClone(state.equipment??{})}
}
export function v3File(file:SaveFile):SaveFileV3{
  return {...file,version:3,kind:'construction',layout:v3Layout(file.layout)}
}
export const templates=Object.fromEntries(modelIds.map(model=>[model,isExtra(model)?{
  model,name:catalog[model].name,ports:catalog[model].ports.map(p=>model+'/'+p.id),
  asset:'extensions/'+model+'-lite.glb',interior:catalog[model].roomLength?'interior/'+model+'.glb':null
}:{
  model,name:isCraft(model)?model==='Tianzhou5'?'天舟货运飞船':'神舟载人飞船':names[model],
  ports:(Object.keys(portNames) as Port[]).filter(p=>owner(p)===model),
  asset:isCraft(model)?'visitors/'+craftFiles[model]:'tiangong-t.glb',
  interior:isCraft(model)?null:'interior/'+model+'.glb',
}])) as Record<ModelId,ModuleTemplate>
export const emptyLayout=():LayoutV2=>({schemaVersion:2,instances:[],roots:{},links:[]})
export const parentId=(port:string)=>port.split('/')[0]
export const localId=(port:string)=>port.split('/')[1]
export function fromV1(layout:Layout):LayoutV2{
  validateLayout(layout)
  return {schemaVersion:2,instances:layout.present.map(model=>({id:model,model,name:names[model],ports:[]})),
    links:structuredClone(layout.links),roots:structuredClone(layout.roots)}
}
export function instance(state:LayoutV2,id:string){
  const part=state.instances.find(item=>item.id===id)
  if(!part)throw Error('舱段不存在')
  return part
}
export function portList(part:ModuleInstance){
  const defaults=isExtra(part.model)?catalog[part.model].ports:templates[part.model].ports.map(key=>({id:localId(key),name:portNames[key as Port]}))
  return [...defaults,...part.ports.filter(p=>p.kind==='added')].map(p=>{
    const change=part.ports.find(x=>x.id===p.id)
    const source=(part.model+'/'+p.id) as Port
    return {key:part.id+'/'+p.id,name:change?.name??p.name,source,change,
      walkable:!change&&(isExtra(part.model)?catalog[part.model].ports.some(k=>k.id===p.id&&k.walkable):cabinPorts.some(k=>k===source))}
  })
}
export function portFrame(state:LayoutV2,key:string,frames:Frames){
  const port=portList(instance(state,parentId(key))).find(p=>p.key===key)
  if(!port)throw Error('无效接口 '+key)
  const model=instance(state,parentId(key)).model
  return port.change?matrix(port.change.local):isExtra(model)?extraFrame(model,localId(key)):frames[port.source]
}
export function peer(state:LayoutV2,key:string){
  const link=state.links.find(l=>l.host===key||l.guest===key)
  return link&&(link.host===key?link.guest:link.host)
}
export function members(state:LayoutV2,id:string){
  const group=new Set([id])
  for(const member of group)for(const link of state.links){
    const a=parentId(link.host),b=parentId(link.guest)
    if(member===a)group.add(b)
    if(member===b)group.add(a)
  }
  return group
}
function validId(id:string){
  return typeof id==='string'&&/^[A-Za-z][\w-]{0,79}$/.test(id)&&!(id in Object.prototype)
}
function validName(s:string){return typeof s==='string'&&s.trim()!==''&&s.length<=100}
function validPose(p:Pose){
  return Array.isArray(p?.translation)&&p.translation.length===3&&p.translation.every(Number.isFinite)
    &&Array.isArray(p.rotation)&&p.rotation.length===4&&p.rotation.every(Number.isFinite)
    &&Math.abs(Math.hypot(...p.rotation)-1)<.0001
}
export function resolveLayout(state:LayoutV2,frames:Frames){
  if(state?.schemaVersion!==2||!Array.isArray(state.instances)||!Array.isArray(state.links)
    ||!state.roots||typeof state.roots!=='object'||Array.isArray(state.roots))throw Error('构型格式或版本无效')
  if(state.arm){
    const a=state.arm
    const valid=(q:number[])=>Array.isArray(q)&&q.length===(a.kind==='pair'?14:7)&&
      q.every((n,i)=>Number.isFinite(n)&&Math.abs(n)<=angleLimits[i%angleLimits.length]+1e-10)
    if(!['large','small','pair'].includes(a.kind)||typeof a.base!=='string'||typeof a.reverse!=='boolean'||
      !valid(a.angles)||a.saved!==undefined&&!valid(a.saved)||!a.loads||!a.stations||
      a.fault!==undefined&&(!Number.isInteger(a.fault)||a.fault<0||a.fault>=a.angles.length)||
      Object.values(a.loads).some(x=>!validPose(x))||Object.values(a.stations).some(x=>!socketIds.some(s=>s===x))||
      a.grip&&(!validId(a.grip.id)||!validPose(a.grip.offset)))throw Error('机械臂存档无效')
  }
  const ids=new Set<string>(),occupied=new Set<string>()
  const poses=new Map<string,Matrix4>(),edges=new Map<string,{id:string;local:Matrix4}[]>()
  for(const item of state.instances){
    if(!validId(item.id)||ids.has(item.id)||!modelIds.includes(item.model)||!validName(item.name)
       ||!Array.isArray(item.ports)||(item.deployed!==undefined&&typeof item.deployed!=='boolean')||(item.wingTilt!==undefined&&
       (item.model!=='Mengtian'||![0,30].includes(item.wingTilt))))throw Error('舱段型号、名称或编号无效')
    ids.add(item.id)
    edges.set(item.id,[])
    const seen=new Set<string>()
    for(const p of item.ports){
      const native=templates[item.model].ports.some(port=>localId(port)===p.id)
      if(!validId(p.id)||seen.has(p.id)||!validName(p.name)||!validPose(p.local)
        ||p.kind!==(native?'moved':'added'))throw Error('自定义接口无效')
      seen.add(p.id)
    }
  }
  for(const [id,root] of Object.entries(state.roots)){
    if(!ids.has(id)||!validPose(root))throw Error('无效的根姿态')
    poses.set(id,matrix(root))
  }
  if(state.equipment){
    for(const [id,settings] of Object.entries(state.equipment)){
      if(!ids.has(id)||!settings||typeof settings!=='object'||Array.isArray(settings)||
        Object.entries(settings).some(([k,v])=>!validId(k)||(typeof v!=='boolean'&&
          !(typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1))))throw Error('设备设置无效')
    }
  }
  for(const link of state.links){
    if(typeof link.host!=='string'||typeof link.guest!=='string'||!Number.isFinite(link.twistDeg))throw Error('连接数据无效')
    const a=parentId(link.host),b=parentId(link.guest)
    for(const p of [link.host,link.guest]){
      if(occupied.has(p))throw Error('重复占用接口 '+p)
      occupied.add(p)
    }
    const t=matingTransform(portFrame(state,link.host,frames),portFrame(state,link.guest,frames),link.twistDeg)
    edges.get(a)!.push({id:b,local:t})
    edges.get(b)!.push({id:a,local:t.clone().invert()})
  }
  const parent=new Map<string,string>()
  for(const [id,world] of poses){
    for(const edge of edges.get(id)!){
      if(edge.id===parent.get(id))continue
      if(poses.has(edge.id))throw Error('组合闭环或存在多个根')
      poses.set(edge.id,world.clone().multiply(edge.local))
      parent.set(edge.id,id)
    }
  }
  if(poses.size!==ids.size||poses.size-state.links.length!==Object.keys(state.roots).length)
    throw Error('组合缺少根或存在闭环')
  return poses
}

export {checkClearance} from './clearance.ts'
export function verified(state:LayoutV2,frames:Frames){
  checkClearance(state,resolveLayout(state,frames))
  for(const item of state.instances)for(const p of item.ports){
    const position=new Vector3().fromArray(p.local.translation)
    for(const other of portList(item))if(other.key!==item.id+'/'+p.id&&
        position.distanceTo(new Vector3().setFromMatrixPosition(portFrame(state,other.key,frames)))<1.7)
      throw Error('接口过近，请远离'+other.name)
  }
  return state
}
export function readSave(raw:unknown,frames:Frames){
  const file=raw as SaveFile|SaveFileV3
  if(!(file?.version===2||file?.version===3&&file.kind==='construction')||
      file.layout?.schemaVersion!==file.version||!validName(file.name)||typeof file.updatedAt!=='string'||!Number.isFinite(Date.parse(file.updatedAt)))
    throw Error('无法识别方案文件')
  return {name:file.name,layout:verified({...structuredClone(file.layout),schemaVersion:2},frames)}
}

export function addPart(state:LayoutV2,model:ModelId,at:Pose,copy?:ModuleInstance):LayoutV2{
  let n=1
  const base=model.startsWith('Shenzhou')?'Shenzhou':model==='Tianzhou5'?'Tianzhou':model
  while(state.instances.some(part=>part.id===base+'-'+n||part.name===templates[model].name+' '+n))n++
  const item={id:base+'-'+n,name:templates[model].name+' '+n,model,ports:structuredClone(copy?.ports??[]),wingTilt:copy?.wingTilt,deployed:copy?.deployed}
  return {...state,instances:[...state.instances,item],roots:{...state.roots,[item.id]:at}}
}
export function removePart(state:LayoutV2,id:string,frames:Frames){
  const world=resolveLayout(state,frames),next=structuredClone(state)
  next.instances=next.instances.filter(part=>part.id!==id)
  next.links=next.links.filter(l=>parentId(l.host)!==id&&parentId(l.guest)!==id)
  delete next.roots[id]
  if(next.equipment)delete next.equipment[id]
  if(next.arm&&(parentId(next.arm.base)===id||next.arm.grip?.id===id))delete next.arm
  for(const part of next.instances)if(![...members(next,part.id)].some(k=>Object.hasOwn(next.roots,k)))
    next.roots[part.id]=pose(world.get(part.id)!)
  return next
}
export function movePart(state:LayoutV2,id:string,target:Matrix4,frames:Frames){
  const group=members(state,id),world=resolveLayout(state,frames)
  const root=Object.keys(state.roots).find(i=>group.has(i))!
  const transform=target.clone().multiply(world.get(id)!.clone().invert()).multiply(world.get(root)!)
  return {...state,roots:{...state.roots,[root]:pose(transform)}}
}
export function join(state:LayoutV2,host:string,guest:string,twistDeg:number,frames:Frames){
  for(const p of [host,guest]){
    const used=peer(state,p)
    if(used)throw Error('接口已由'+instance(state,parentId(used)).name+'占用')
  }
  const moving=members(state,parentId(guest))
  if(moving.has(parentId(host)))throw Error('不能连接同一组合的两个接口')
  const roots={...state.roots}
  moving.forEach(id=>delete roots[id])
  const next={...state,roots,links:[...state.links,{host,guest,twistDeg}]}
  // Once a gripped module is part of its own support tree, the dock is
  // authoritative and there is no longer a separate object to manipulate.
  const arm=state.arm
  if(arm?.grip&&members(next,parentId(arm.base)).has(arm.grip.id))next.arm={...arm,grip:undefined}
  return verified(next,frames)
}
export function split(state:LayoutV2,key:string,frames:Frames){
  const opposite=peer(state,key)
  if(!opposite)throw Error('接口已空闲')
  const world=resolveLayout(state,frames)
  const next={...state,roots:{...state.roots},links:state.links.filter(l=>l.host!==key&&l.guest!==key)}
  for(const p of [key,opposite]){
    const id=parentId(p)
    if(![...members(next,id)].some(k=>Object.hasOwn(next.roots,k)))next.roots[id]=pose(world.get(id)!)
  }
  return next
}
export function editPort(state:LayoutV2,id:string,key:string,change:PortInstance|null,frames:Frames){
  if(peer(state,id+'/'+key))throw Error('接口已占用，请先分离')
  const next=structuredClone(state),item=instance(next,id)
  item.ports=item.ports.filter(p=>p.id!==key)
  if(change){
    if(key!==change.id)throw Error('接口编号不匹配')
    item.ports.push(change)
  }
  return verified(next,frames)
}
