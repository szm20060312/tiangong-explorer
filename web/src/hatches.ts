import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { owner, cabinPorts, type Frames, type ModuleId, type Port } from './layout'

// Both supplied shells stop at an open cut. Bridge the different rim radii
// on the station; recess the ship cover so the two faces never z-fight.
function radialEnd(radius:number, outerLipZ:number) {
  const profile=[
    new THREE.Vector2(radius,-.10), new THREE.Vector2(radius,outerLipZ),
    new THREE.Vector2(.94,outerLipZ), new THREE.Vector2(.90,-.055),
    new THREE.Vector2(.78,-.055), new THREE.Vector2(.75,-.075), new THREE.Vector2(0,-.075),
  ]
  const geometry=new THREE.LatheGeometry(profile,80).rotateX(Math.PI/2)
  return new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({
    color:0xb8babc,metalness:.45,roughness:.62,side:THREE.DoubleSide,
  }))
}

export function installHatches(groups:Record<ModuleId,THREE.Object3D>,frames:Frames,
  controls:OrbitControls,renderer:THREE.WebGLRenderer,assets:string,onInspect:(active:boolean)=>void) {
  const camera=controls.object
  const notice=document.querySelector<HTMLOutputElement>('#operation')!
  const overview=document.querySelector<HTMLButtonElement>('#overview')!
  const savedEye=new THREE.Vector3(), savedTarget=new THREE.Vector3()
  let template:THREE.Object3D|null=null, loading=false, failed=false
  const radialAnchors=new Map<Port,THREE.Object3D>()
  for (const port of ['Tianhe/nadir','Shenzhou14/dock'] as const) {
    const anchor=new THREE.Group()
    frames[port].decompose(anchor.position,anchor.quaternion,anchor.scale)
    anchor.name='Surface_'+port.replace('/','_')
    const stationEnd=port==='Tianhe/nadir'
    anchor.add(radialEnd(stationEnd?1.278:1.115,stationEnd?0:-.014))
    groups[owner(port)].add(anchor)
    radialAnchors.set(port,anchor)
  }
  const details=cabinPorts.map(port=>{
    const id=owner(port), group=groups[id]
    const anchor=new THREE.Group()
    frames[port].decompose(anchor.position,anchor.quaternion,anchor.scale)
    anchor.name='Surface_'+port.replace('/','_')
    group.add(anchor)
    const shell=group.getObjectByName(id==='Tianhe'?'Part_hub':'Part_'+id.toLowerCase()) as THREE.Mesh
    return {port,group,anchor,shell,plane:new THREE.Plane(),near:false}
  })
  renderer.localClippingEnabled=true
  const shells=new Set(details.map(d=>d.shell))
  const point=new THREE.Vector3(),normal=new THREE.Vector3()
  async function load() {
    loading=true
    try {
      template=(await new GLTFLoader().loadAsync(assets+'detail/hatch.glb')).scene
      for(const d of details) d.anchor.add(template.clone())
    }catch{
      failed=true
      notice.value='接口近景加载失败，可再次点近看重试'
    }finally{loading=false}
  }
  overview.onclick=()=>{
    camera.position.copy(savedEye);controls.target.copy(savedTarget);controls.update()
    overview.hidden=true
    onInspect(false)
  }
  document.querySelector<HTMLButtonElement>('#inspect')!.onclick=()=>{
    const port=document.querySelector<HTMLSelectElement>('#own-port')!.value as Port
    const radial=radialAnchors.get(port)
    const anchor=radial ?? details.find(d=>d.port===port)?.anchor
    if (!anchor) {notice.value='请选择主舱连接端面或神舟十四号径向接口';return}
    if (overview.hidden) {savedEye.copy(camera.position);savedTarget.copy(controls.target)}
    overview.hidden=false;failed=false
    onInspect(true)
    anchor.updateWorldMatrix(true,false)
    controls.target.setFromMatrixPosition(anchor.matrixWorld)
    const offset=(radial?new THREE.Vector3(4,2,1):new THREE.Vector3(3.8,1.6,3.5))
      .transformDirection(anchor.matrixWorld).multiplyScalar(radial?7:5)
    camera.position.copy(controls.target).add(offset);controls.update()
    notice.value='已定位接口。分离并移开舱段后可观察两个端面'
  }
  return function update() {
    for(const d of details) {
      d.anchor.getWorldPosition(point)
      const distance=point.distanceTo(camera.position)
      d.near=d.group.visible && distance<(d.near?15:12)
      d.anchor.visible=d.near
      if(!d.near) continue
      if(!template && !loading && !failed) void load()
      // Trim only the original hub/body surface at the mating plane.
      d.plane.setFromNormalAndCoplanarPoint(normal.set(0,0,-1).transformDirection(d.anchor.matrixWorld),
        point.addScaledVector(normal,.18))
    }
    for(const shell of shells) {
      const materials=Array.isArray(shell.material)?shell.material:[shell.material]
      for(const m of materials) {
        const previous=m.clippingPlanes?.length??0
        const planes=template?details.filter(d=>d.shell===shell && d.near).map(d=>d.plane):[]
        if(previous || planes.length) m.clippingPlanes=planes.length?planes:null
        if(previous!==planes.length) m.needsUpdate=true
      }
    }
  }
}
