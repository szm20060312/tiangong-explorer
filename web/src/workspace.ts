import {Matrix3,Matrix4,Vector3} from 'three'
import {OBB} from 'three/addons/math/OBB.js'
import {placedBoxes} from './collision.ts'
import {cabinPorts,craftFiles,isCraft,matingTransform,matrix,moduleIds,names,owner,portNames,pose,
  validateLayout,type Frames,type Layout,type ModuleId,type Port,type Pose} from './layout.ts'

export type ModuleTemplate={
  model:ModuleId; name:string; ports:Port[]; asset:string; interior:string|null
}
export type PortInstance={id:string;name:string;kind:'added'|'moved';local:Pose}
export type ModuleInstance={id:string;model:ModuleId;name:string;ports:PortInstance[];wingTilt?:number}
export type Connection={host:string;guest:string;twistDeg:number}
export type LayoutV2={schemaVersion:2;instances:ModuleInstance[];roots:Record<string,Pose>;links:Connection[]}
export type SaveFile={version:2;id:string;name:string;updatedAt:string;layout:LayoutV2}
export const templates=Object.fromEntries(moduleIds.map(model=>[model,{
  model,name:isCraft(model)?model==='Tianzhou5'?'天舟货运飞船':'神舟载人飞船':names[model],
  ports:(Object.keys(portNames) as Port[]).filter(p=>owner(p)===model),
  asset:isCraft(model)?'visitors/'+craftFiles[model]:'tiangong-t.glb',
  interior:isCraft(model)?null:'interior/'+model+'.glb',
}])) as Record<ModuleId,ModuleTemplate>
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
  const defaults=templates[part.model].ports.map(key=>({id:localId(key),name:portNames[key]}))
  return [...defaults,...part.ports.filter(p=>p.kind==='added')].map(p=>{
    const change=part.ports.find(x=>x.id===p.id)
    const source=(part.model+'/'+p.id) as Port
    return {key:part.id+'/'+p.id,name:change?.name??p.name,source,change,
      walkable:!change&&cabinPorts.some(k=>k===source)}
  })
}
export function portFrame(state:LayoutV2,key:string,frames:Frames){
  const port=portList(instance(state,parentId(key))).find(p=>p.key===key)
  if(!port)throw Error('无效接口 '+key)
  return port.change?matrix(port.change.local):frames[port.source]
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
  const ids=new Set<string>(),occupied=new Set<string>()
  const poses=new Map<string,Matrix4>(),edges=new Map<string,{id:string;local:Matrix4}[]>()
  for(const item of state.instances){
    if(!validId(item.id)||ids.has(item.id)||!moduleIds.includes(item.model)||!validName(item.name)
       ||!Array.isArray(item.ports)||(item.wingTilt!==undefined&&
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

export function checkClearance(state:LayoutV2,poses:Map<string,Matrix4>){
  const bodies=state.instances.map(item=>{
    const world=poses.get(item.id)!
    const boxes=placedBoxes(item.model,world,item.wingTilt?new Matrix4().makeRotationX(item.wingTilt*Math.PI/180):undefined)
    const ports=item.ports.map(p=>{
      const transform=world.clone().multiply(matrix(p.local))
      const box=new OBB(new Vector3(),new Vector3(.87,.87,.33),new Matrix3())
      box.applyMatrix4(transform)
      box.center.set(0,0,-.335).applyMatrix4(transform)
      const wings=item.model==='Tianhe'?boxes.slice(12,14):boxes.slice(-2)
      if(wings.some(wing=>box.intersectsOBB(wing,1e-9)))throw Error(item.name+'的接口与本舱太阳翼相交')
      const seat=new Vector3(0,0,-.54).applyMatrix4(transform)
      const closest=new Vector3()
      if(!boxes.some(volume=>!wings.includes(volume)&&volume.clampPoint(seat,closest).distanceTo(seat)<.42))
        throw Error(item.name+'的接口未贴合舱体，请在舱壁重新选点')
      return box
    })
    if(ports.some((p,i)=>ports.slice(0,i).some(q=>p.intersectsOBB(q))))throw Error(item.name+'的接口相交')
    return {item,boxes:[...boxes,...ports]}
  })
  for(let i=0;i<bodies.length;i++){
    const a=bodies[i]
    for(const b of bodies.slice(0,i))if(a.boxes.some(x=>b.boxes.some(y=>x.intersectsOBB(y,1e-9))))
      throw Error(a.item.name+' 与 '+b.item.name+' 的舱体、翼片或接口相交')
  }
}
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
  const file=raw as SaveFile
  if(file?.version!==2||!validName(file.name)||typeof file.updatedAt!=='string'||!Number.isFinite(Date.parse(file.updatedAt)))
    throw Error('无法识别方案文件')
  return {name:file.name,layout:verified(structuredClone(file.layout),frames)}
}

export function addPart(state:LayoutV2,model:ModuleId,at:Pose,copy?:ModuleInstance):LayoutV2{
  let n=1
  const base=model.startsWith('Shenzhou')?'Shenzhou':model==='Tianzhou5'?'Tianzhou':model
  while(state.instances.some(part=>part.id===base+'-'+n||part.name===templates[model].name+' '+n))n++
  const item={id:base+'-'+n,name:templates[model].name+' '+n,model,ports:structuredClone(copy?.ports??[]),wingTilt:copy?.wingTilt}
  return {...state,instances:[...state.instances,item],roots:{...state.roots,[item.id]:at}}
}
export function removePart(state:LayoutV2,id:string,frames:Frames){
  const world=resolveLayout(state,frames),next=structuredClone(state)
  next.instances=next.instances.filter(part=>part.id!==id)
  next.links=next.links.filter(l=>parentId(l.host)!==id&&parentId(l.guest)!==id)
  delete next.roots[id]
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
  return verified({...state,roots,links:[...state.links,{host,guest,twistDeg}]},frames)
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
