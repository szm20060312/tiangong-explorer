import {BufferGeometry, Camera, Mesh, Object3D, Texture, Vector3, WebGLRenderer} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {type Frames, type ModuleId, type Port, owner} from './layout.ts'
import {installDockGuides} from './docking-guides.ts'
import {fitSocket} from './dock-contacts.ts'
import {wingRig} from './mechanism.ts'

import {isExtra,modelIds,type ModelId,type ExtensionId} from './catalog.ts'

const pool=new Map<ExtensionId,Object3D>()
const tasks=new Map<ExtensionId,Promise<void>>()
export function assetsFor(groups:Record<ModuleId,Object3D>,id:ModelId){
  return isExtra(id)?pool.get(id)!:groups[id]
}
export function prepareExtension(id:ExtensionId){
  if(!tasks.has(id))tasks.set(id,displayLoader().loadAsync(import.meta.env.BASE_URL+'tiangong/extensions/'+id+'-lite.glb')
    .then(({scene})=>{pool.set(id,scene)})
    .catch(e=>{tasks.delete(id);throw e}))
  return tasks.get(id)!
}
export function displayLoader(){
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
}

// The display asset generator retains primitive order across both resolutions.
// Sockets have their own moving parts and must never be replaced by a download.
export function surfaces(group:Object3D){
  const result:Mesh[]=[]
  group.traverse(obj=>{
    if(!(obj instanceof Mesh))return
    for(let node:Object3D|null=obj;node && node!==group;node=node.parent)
      if(node.name.startsWith('DockSocket:'))return
    result.push(obj)
  })
  return result
}
export function prepareDetail(group:Object3D,id:ModuleId,frames:Frames){
  if(id!=='Tianhe')installDockGuides(group,id,frames[`${id}/dock`])
  for(const port of Object.keys(frames) as Port[])
    if(owner(port)===id)fitSocket(group,port,frames[port])
  if(id==='Mengtian')wingRig(group.getObjectByName('Part_mengtian_arrays')!)
  return surfaces(group).map(m=>m.geometry)
}

type Detail={
  meshes:Mesh[]
  lite:BufferGeometry[]
  high?:BufferGeometry[]
  active:boolean
  pending:boolean
  failed:boolean
  lastUsed:number
}

export function displayQuality(assets:string,groups:Record<ModuleId,Object3D>,frames:Frames,
  renderer:WebGLRenderer,camera:Camera,resize:()=>void,invalidate:()=>void){
  const menu=document.querySelector<HTMLSelectElement>('#quality')!
  const label=document.querySelector<HTMLOutputElement>('#quality-status')!
  const retry=document.querySelector<HTMLButtonElement>('#quality-retry')!
  const select=document.querySelector<HTMLSelectElement>('#module-select')!
  const requested=new URLSearchParams(location.search).get('quality')
  if(requested && ['auto','lite','high'].includes(requested))menu.value=requested
  menu.disabled=false
  const records=new Map<ModelId,Detail>()
  const mobile=matchMedia('(pointer:coarse)').matches
  const normal=Math.min(window.devicePixelRatio,1.5)
  const point=new Vector3()
  let throttled=false,lastRefresh=-Infinity,slow=0,fast=0,lastDraw=0
  let count=0,elapsed=0
  function ratio(){
    const limit=menu.value==='lite'||(menu.value==='auto'&&throttled)?1:normal
    if(renderer.getPixelRatio()!==limit){renderer.setPixelRatio(limit);resize()}
  }
  function reset(){
    throttled=false;slow=fast=count=elapsed=0
    lastRefresh=-Infinity
    ratio()
    invalidate()
  }
  menu.onchange=reset
  retry.onclick=()=>{
    for(const entry of records.values())entry.failed=false
    reset()
  }
  function sample(now:number){
    // Only evaluate sustained rendering. Idle frames and background tabs
    // cannot provide a useful estimate of GPU load.
    const dt=now-lastDraw
    lastDraw=now
    if(!mobile||menu.value!=='auto')return
    if(dt<=0||dt>250||document.hidden){count=elapsed=slow=fast=0;return}
    elapsed+=dt
    count++
    if(elapsed<1500)return
    const average=elapsed/count
    slow=average>33.3?slow+1:0
    fast=average<23?fast+1:0
    count=elapsed=0
    if(slow>=2||fast>=5){
      throttled=slow>=2
      slow=fast=0
      ratio()
    }
  }
  async function fetchDetail(id:ModelId,entry:Detail){
    entry.pending=true
    try{
      const loader=displayLoader()
      // Only the geometry changes. Avoid decoding another set of decals.
      loader.register(()=>({name:'SharedDisplayTextures',loadTexture:async()=>new Texture()}))
      const {scene}=await loader.loadAsync(assets+(isExtra(id)?'extensions/':'detail/')+id+'.glb')
      const model=scene.getObjectByName(id)??scene
      const high=isExtra(id)?entry.meshes.map(mesh=>{
        const part=scene.getObjectByName(mesh.name)
        if(!(part instanceof Mesh))throw Error('缺少高清分组 '+mesh.name)
        return part.geometry
      }):prepareDetail(model,id,frames)
      if(high.length!==entry.meshes.length)throw Error('模型层级不一致')
      entry.high=high
    }catch(error){
      entry.failed=true
      console.warn('高清模型加载失败',id,error)
    }finally{
      entry.pending=false
      lastRefresh=-Infinity
    }
  }
  function update(now:number,locked:boolean,workspace:{
    active():boolean;visible(id:ModelId):boolean;source():ModelId|null;updateGeometry():void
    objects:Record<string,Object3D>
  }){
    if(locked||now-lastRefresh<180)return
    lastRefresh=now
    let high=0,loading=0,failed=0
    for(const id of modelIds){
      const group=assetsFor(groups,id)
      if(!group?.children.length)continue
      let entry=records.get(id)
      if(!entry){
        const meshes=surfaces(group)
        entry={meshes,lite:meshes.map(m=>m.geometry),active:false,pending:false,failed:false,lastUsed:now}
        records.set(id,entry)
      }
      const building=workspace.active()
      let distance=Infinity
      if(building){
        for(const obj of Object.values(workspace.objects))if(obj.userData.model===id)
          distance=Math.min(distance,camera.position.distanceTo(obj.getWorldPosition(point)))
      }else distance=camera.position.distanceTo(group.getWorldPosition(point))
      const selected=building?workspace.source()===id:select.value===id
      const near=distance<(selected?65:28)+(entry.active?6:0)
      const visible=building?workspace.visible(id):!isExtra(id)&&group.visible
      const wanted=visible&&(menu.value==='high'||(menu.value==='auto'&&!throttled&&near))
      if(wanted){
        entry.lastUsed=now
        if(!entry.pending&&!entry.failed&&!entry.high)void fetchDetail(id,entry)
        if(entry.pending)loading++
        if(entry.failed)failed++
      }
      const active=wanted&&!!entry.high
      if(active)high++
      if(active!==entry.active){
        const next=active?entry.high!:entry.lite
        entry.meshes.forEach((mesh,i)=>{mesh.geometry=next[i]})
        entry.active=active
        if(building)workspace.updateGeometry()
        invalidate()
      }
      if(!wanted&&entry.high&&(menu.value==='lite'||now-entry.lastUsed>20000)){
        for(const g of entry.high)g.dispose()
        entry.high=undefined
      }
    }
    const text=failed?'高清加载失败，保留流畅模型':loading?'正在加载高清细节…':
      high?'高清细节已就绪':throttled&&menu.value==='auto'?'已自动降低画质':''
    if(label.value!==text)label.value=text
    retry.hidden=!failed
    if(high&&!loading&&!failed&&!performance.getEntriesByName('station-detail-ready').length)
      performance.mark('station-detail-ready')
  }
  reset()
  return {sample,update}
}
