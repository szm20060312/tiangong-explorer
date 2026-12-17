import * as i18n from '../i18n/ui.ts'
import * as THREE from 'three'
import {displayLoader,displayQuality,qualityMenu} from '../quality.ts'
import {anchorFrames,cabinIds,craftFiles,type CraftId,type PresetId} from '../layout.ts'
import {correctTianzhouHullLighting} from '../visitor-materials.ts'
import {installDockGuides} from '../docking-guides.ts'
import {dockingContacts} from '../dock-contacts.ts'
import type {createScene} from './scene.ts'

/** Prepare template groups once. History, construction and simulation share their geometry. */
export async function loadStationModels(display: ReturnType<typeof createScene>, status: HTMLElement) {
  const {scene,camera,invalidateExterior,resize}=display
  const menu=qualityMenu()
  const progress=document.querySelector<HTMLProgressElement>('#startup-progress')!
  const skip=document.querySelector<HTMLButtonElement>('#start-lite')!
  const assets = import.meta.env.BASE_URL + 'tiangong/'
  let loading = true
  function reportLoading(message: string) {
    if (loading && i18n.source(status) !== message) i18n.text(status, message)
  }
  async function loadStation() {
    const file = new THREE.FileLoader().setResponseType('arraybuffer')
    const buffer = await file.loadAsync(assets + 'lite/tiangong-t.glb', event => {
      if(event.total)progress.value=event.loaded/event.total
      const megabytes = (event.loaded / 1_000_000).toFixed(1)
      reportLoading('正在加载三舱模型… 已读取 ' + megabytes + ' MB')
    })
    reportLoading('正在解析三舱模型…')
    progress.removeAttribute('value')
    return displayLoader().parseAsync(buffer, assets)
  }
  const [gltf, response] = await Promise.all([
    loadStation(),
    fetch(assets + 'presets.json')
  ]).finally(() => { loading = false })
  if (!response.ok) throw new Error('presets.json 加载失败')
  const basePresets:Partial<Record<PresetId,{date:string}>>=await response.json()
  scene.add(gltf.scene)
  function findGroup(name: string) {
    const group = gltf.scene.getObjectByName(name)
    if (!group) throw new Error('模型缺少分组 ' + name)
    return group
  }
  const groups = {
    Tianhe: findGroup('Tianhe'), Wentian: findGroup('Wentian'), Mengtian: findGroup('Mengtian'),
    Shenzhou14:new THREE.Group(),Shenzhou15:new THREE.Group(),Tianzhou5:new THREE.Group(),
  }
  const loads=new Map<CraftId,Promise<void>>()
  function loadCraft(id:CraftId) {
    if(!loads.has(id)) {
      const task=displayLoader().loadAsync(assets+'lite/visitors/'+craftFiles[id])
        .then(file=>{
          if(id==='Tianzhou5')correctTianzhouHullLighting(file.scene)
          installDockGuides(file.scene,id,frames[`${id}/dock`])
          contacts.install(file.scene,id)
          groups[id].add(file.scene)
          return quality.prepare(id)
        })
        .catch(error=>{loads.delete(id);throw error})
      loads.set(id,task)
    }
    return loads.get(id)!
  }
  for(const id of Object.keys(craftFiles) as CraftId[])findGroup('Station').add(groups[id])
  const localFrame=(name:string)=>{
    const node=findGroup(name)
    node.updateMatrix()
    return node.matrix.clone()
  }
  const frames=anchorFrames({
    Port_Forward:localFrame('Port_Forward'),
    Port_WentianSide:localFrame('Port_WentianSide'),
    Port_MengtianSide:localFrame('Port_MengtianSide'),
    Port_Aft:localFrame('Port_Aft'),
    Port_Nadir:localFrame('Port_Nadir'),
  })
  for(const id of ['Wentian','Mengtian'] as const)installDockGuides(groups[id],id,frames[`${id}/dock`])
  const contacts=dockingContacts(frames)
  for(const id of cabinIds)contacts.install(groups[id],id)
  const quality=displayQuality(assets,groups,frames,menu,camera,resize,invalidateExterior)
  display.resolution(quality.pixelRatio)
  if(menu.value==='high'){
    const bytes=new Map<string,ProgressEvent>()
    const controller=new AbortController()
    i18n.text(status, '正在加载三舱高清细节…')
    i18n.attr(progress, 'aria-label', '加载高清细节')
    const skipped=new Promise<void>(resolve=>{
      skip.onclick=()=>{
        menu.value='lite'
        controller.abort()
        resize()
        resolve()
      }
    })
    // Do not flash the bypass on a quick local or cached load.
    const delay=setTimeout(()=>{skip.hidden=false},1200)
    try{
      await Promise.race([skipped,Promise.all(cabinIds.map(id=>quality.prepare(id,event=>{
        if(controller.signal.aborted)return
        bytes.set(id,event)
        const transfers=Array.from(bytes.values())
        const received=transfers.reduce((sum,e)=>sum+e.loaded,0)
        if(transfers.length===cabinIds.length&&transfers.every(e=>e.total)){
          progress.value=received/transfers.reduce((sum,e)=>sum+e.total,0)
        }
        i18n.text(status, '正在加载三舱高清细节… 已读取 '+(received/1_000_000).toFixed(1)+' MB')
      },controller.signal)))])
    }finally{
      clearTimeout(delay)
      skip.hidden=true
      skip.onclick=null
    }
  }
  menu.disabled=false
  return {assets,groups,frames,station:findGroup('Station'),contacts,basePresets,loadCraft,quality}
}
