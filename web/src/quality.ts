import * as i18n from './i18n/ui.ts'
import {BufferGeometry, Camera, Float32BufferAttribute, LoadingManager, Mesh, MeshStandardMaterial, Object3D, Texture, Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {type Frames, type ModuleId, type Port, isCraft, owner} from './layout.ts'
import {installDockGuides} from './docking-guides.ts'
import {fitSocket} from './dock-contacts.ts'
import {wingRig} from './mechanism.ts'

import {isExtra,modelIds,type ModelId,type ExtensionId} from './catalog.ts'

const pool=new Map<ExtensionId,Object3D>()
const tasks=new Map<ExtensionId,Promise<void>>()
export function assetsFor(groups:Record<ModuleId,Object3D>,id:ModelId){
  return isExtra(id)?pool.get(id)!:groups[id]
}
// Some batches in build_extensions.py only exist at full resolution. Reserve
// their places before cloning so the hull and moving wings switch together.
const emptyPart=new BufferGeometry().setAttribute('position',new Float32BufferAttribute([],3))
export function prepareExtensionParts(group:Object3D){
  for(const name of ['Hull_foil','Hull_tiles','Wings_stripe']){
    if(group.getObjectByName(name))continue
    const parent=group.getObjectByName(name.split('_')[0])
    if(!parent)continue
    const mesh=new Mesh(emptyPart,new MeshStandardMaterial())
    mesh.name=name
    parent.add(mesh)
  }
}
export function extensionDetail(meshes:Mesh[],scene:Object3D){
  return meshes.map(mesh=>{
    const part=scene.getObjectByName(mesh.name)
    if(!(part instanceof Mesh))throw Error('缺少高清分组 '+mesh.name)
    if(mesh.geometry===emptyPart&&mesh.material instanceof MeshStandardMaterial)
      mesh.material.copy(part.material)
    return part.geometry
  })
}
export function prepareExtension(id:ExtensionId){
  if(!tasks.has(id))tasks.set(id,displayLoader().loadAsync(import.meta.env.BASE_URL+'tiangong/extensions/'+id+'-lite.glb')
    .then(({scene})=>{prepareExtensionParts(scene);pool.set(id,scene)})
    .catch(e=>{tasks.delete(id);throw e}))
  return tasks.get(id)!
}
export function displayLoader(manager?:LoadingManager){
  return new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder)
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

export function qualityMenu(){
  const menu=document.querySelector<HTMLSelectElement>('#quality')!
  const requested=new URLSearchParams(location.search).get('quality')
  if(requested && ['auto','lite','high'].includes(requested))menu.value=requested
  return menu
}

export function displayQuality(assets:string,groups:Record<ModuleId,Object3D>,frames:Frames,
  menu:HTMLSelectElement,camera:Camera,resize:()=>void,invalidate:()=>void){
  const label=document.querySelector<HTMLOutputElement>('#quality-status')!
  const retry=document.querySelector<HTMLButtonElement>('#quality-retry')!
  const select=document.querySelector<HTMLSelectElement>('#module-select')!
  const records=new Map<ModelId,Detail>()
  const mobile=matchMedia('(pointer:coarse)').matches
  const point=new Vector3()
  let throttled=false,lastRefresh=-Infinity,slow=0,fast=0,lastDraw=0
  let count=0,elapsed=0
  function pixelRatio(width:number,height:number){
    if(menu.value==='lite')return 1
    if(menu.value==='auto')return throttled?1:Math.min(window.devicePixelRatio,1.5)
    // Supersample thin trusses and handrails even on 1x displays. Limit the
    // multisampled framebuffer to roughly 4K on large windows.
    const limit=Math.sqrt(3840*2160/(width*height))
    return Math.max(1,Math.min(Math.max(2,window.devicePixelRatio),3,limit))
  }
  function reset(){
    throttled=false;slow=fast=count=elapsed=0
    lastRefresh=-Infinity
    resize()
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
    if((!throttled&&slow>=2)||(throttled&&fast>=5)){
      throttled=slow>=2
      slow=fast=0
      resize()
    }
  }
  function record(id:ModelId,group:Object3D){
    let entry=records.get(id)
    if(!entry){
      const meshes=surfaces(group)
      entry={meshes,lite:meshes.map(m=>m.geometry),active:false,pending:false,failed:false,lastUsed:performance.now()}
      records.set(id,entry)
    }
    return entry
  }
  function apply(entry:Detail,active:boolean){
    const next=active?entry.high!:entry.lite
    entry.meshes.forEach((mesh,i)=>{mesh.geometry=next[i]})
    entry.active=active
  }
  async function fetchDetail(id:ModelId,entry:Detail,progress?:(event:ProgressEvent)=>void,signal?:AbortSignal){
    entry.pending=true
    const manager=new LoadingManager()
    const abort=()=>manager.abort()
    signal?.addEventListener('abort',abort,{once:true})
    try{
      const loader=displayLoader(manager)
      // Only the geometry changes. Avoid decoding another set of decals.
      loader.register(()=>({name:'SharedDisplayTextures',loadTexture:async()=>new Texture()}))
      const {scene}=await loader.loadAsync(assets+(isExtra(id)?'extensions/':'detail/')+id+'.glb',progress)
      const model=scene.getObjectByName(id)??scene
      const high=isExtra(id)?extensionDetail(entry.meshes,scene):prepareDetail(model,id,frames)
      if(high.length!==entry.meshes.length)throw Error('模型层级不一致')
      entry.high=high
    }catch(error){
      if(signal?.aborted)return
      entry.failed=true
      console.warn('高清模型加载失败',id,error)
    }finally{
      signal?.removeEventListener('abort',abort)
      entry.pending=false
      lastRefresh=-Infinity
    }
  }
  // Called once per new template, before the first frame or an arrival
  // animation. Both levels keep the same materials and moving joints.
  async function prepare(id:ModuleId,progress?:(event:ProgressEvent)=>void,signal?:AbortSignal){
    if(menu.value!=='high')return
    const entry=record(id,groups[id])
    await fetchDetail(id,entry,progress,signal)
    // The initial update switches the cabins after the player has prepared
    // the lightweight folding wing. New ships can go straight into playback.
    if(isCraft(id)&&entry.high&&menu.value==='high')apply(entry,true)
  }
  function update(now:number,locked:boolean,workspace?:{
    active():boolean;visible(id:ModelId):boolean;source():ModelId|null;updateGeometry():void
    objects:Record<string,Object3D>
  }){
    if(locked||now-lastRefresh<180)return
    lastRefresh=now
    let high=0,loading=0,failed=0
    const current=workspace?.active()?workspace:undefined
    const selectedModel=current?current.source():select.value
    const instances=current?Object.values(current.objects):[]
    for(const id of modelIds){
      const group=assetsFor(groups,id)
      if(!group?.children.length)continue
      const entry=record(id,group)
      let distance=Infinity
      if(current){
        for(const obj of instances)if(obj.userData.model===id)
          distance=Math.min(distance,camera.position.distanceTo(obj.getWorldPosition(point)))
      }else distance=camera.position.distanceTo(group.getWorldPosition(point))
      const selected=selectedModel===id
      const near=distance<(selected?65:28)+(entry.active?6:0)
      const visible=current?current.visible(id):!isExtra(id)&&group.visible
      const wanted=visible&&(menu.value==='high'||(menu.value==='auto'&&!throttled&&near))
      if(wanted){
        entry.lastUsed=now
        if(!entry.pending&&!entry.failed&&!entry.high)void fetchDetail(id,entry)
        if(entry.pending)loading++
        if(entry.failed)failed++
      }
      // Keep loaded templates detailed in high mode, including between
      // layouts. A hidden vessel may next appear during a locked animation.
      const active=!!entry.high&&(wanted||menu.value==='high')
      if(active&&visible)high++
      if(active!==entry.active){
        apply(entry,active)
        current?.updateGeometry()
        invalidate()
      }
      if(!active&&entry.high&&(menu.value==='lite'||now-entry.lastUsed>20000)){
        for(const g of entry.high)g.dispose()
        entry.high=undefined
      }
    }
    const text=failed?'高清加载失败，保留流畅模型':loading?'正在加载高清细节…':
      high?'高清细节已就绪':throttled&&menu.value==='auto'?'已自动降低画质':''
    if(i18n.source(label)!==text)i18n.text(label, text)
    retry.hidden=!failed
    if(high&&!loading&&!failed&&!performance.getEntriesByName('station-detail-ready').length)
      performance.mark('station-detail-ready')
  }
  return {sample,update,prepare,pixelRatio}
}
