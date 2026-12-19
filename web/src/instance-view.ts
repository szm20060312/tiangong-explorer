import * as T from 'three'
import {isCraft,type CraftId,type Frames,type ModuleId,type Port} from './layout.ts'
import {previewClamps,instanceStroke} from './dock-contacts.ts'
import {setGuideFit} from './docking-guides.ts'
import {assetsFor,prepareExtension,surfaces} from './quality.ts'
import {extraFrame,isExtra,type ModelId} from './catalog.ts'
import {parentId,peer,portList,resolveLayout,type LayoutV2,type ModuleInstance} from './workspace.ts'

const dark=new T.MeshStandardMaterial({color:0x27384a,metalness:.5})
const bronze=new T.MeshStandardMaterial({color:0xde974d,metalness:.48})
const tube=new T.CylinderGeometry(.87,.92,.56,40,1,true).rotateX(Math.PI/2)
const guide=new T.BoxGeometry(.14,.14,.18)
const cap=new T.CircleGeometry(.57,40)
const transparent=new T.MeshBasicMaterial({color:0x6fe2ff,opacity:.4,transparent:true,depthWrite:false,side:T.DoubleSide})
const blocked=new T.MeshBasicMaterial({color:0xff6d72,opacity:.42,transparent:true,depthWrite:false,depthTest:false})
const highlights=new WeakMap<T.Material,T.Material>()
const originals=new WeakMap<T.Mesh,T.Material>()
function surfaceColor(node:T.Object3D,selected:boolean,ghost:boolean){
  node.traverse(m=>{
    // Wait for the actual material before caching a selection tint.
    if(!(m instanceof T.Mesh)||Array.isArray(m.material)||!m.geometry.attributes.position?.count)return
    if(!originals.has(m))originals.set(m,m.material)
    const normal=originals.get(m)!
    if(!highlights.has(normal)&&selected){
      const tint=normal.clone()
      if(tint instanceof T.MeshStandardMaterial){
        tint.color.multiply(new T.Color(0x95ddff))
        tint.emissive.setHex(0x123b51)
      }
      highlights.set(normal,tint)
    }
    m.material=node.userData.blocked?blocked:ghost?transparent:selected?highlights.get(normal)!:normal
  })
}
function socket(template:T.Object3D){
  const group=template.clone(),sleeve=new T.Mesh(tube,dark)
  sleeve.position.z=-.39
  const lid=new T.Mesh(cap,dark)
  lid.position.z=-.29
  group.add(sleeve,lid)
  const petals=new T.Group()
  petals.name='CustomGuides'
  group.add(petals)
  for(let i=0;i<3;i++){
    const tip=new T.Mesh(guide,bronze)
    tip.rotation.z=i*2*Math.PI/3
    tip.position.set(.51*Math.cos(tip.rotation.z),.51*Math.sin(tip.rotation.z),0)
    petals.add(tip)
  }
  return group
}

function release(node:T.Object3D){
  // Instanced clamps own their instance buffers. All other GPU resources
  // belong to the shared template, including morph data and textures.
  node.traverse(m=>{if(m instanceof T.InstancedMesh)m.dispose()})
  node.removeFromParent()
}

export function instanceView(scene:T.Scene,templates:Record<ModuleId,T.Object3D>,frames:Frames,
  load:(id:CraftId)=>Promise<void>,invalidate:()=>void){
  const root=new T.Group(),preview=new T.Group()
  scene.add(root,preview)
  const objects:Record<string,T.Object3D>=Object.create(null)
  const sources=new Map<ModelId,T.Mesh[]>()
  const geometry=new WeakMap<T.Object3D,T.Mesh[]>()
  async function prepare(layout:LayoutV2){
    await Promise.all([...new Set(layout.instances.map(i=>i.model))].map(id=>
      isExtra(id)?prepareExtension(id):isCraft(id)?load(id):undefined))
  }
  function make(item:ModuleInstance){
    const source=assetsFor(templates,item.model)
    if(!sources.has(item.model))sources.set(item.model,surfaces(source))
    const node=source.clone()
    geometry.set(node,surfaces(node))
    node.visible=true
    node.userData={model:item.model,label:item.name,id:item.id,ports:JSON.stringify(item.ports)}
    for(const port of portList(item)){
      if(isExtra(item.model)&&!port.change){
        const ring=socket(templates.Tianhe.getObjectByName('DockSocket:Tianhe/forward')!)
        extraFrame(item.model,port.key.split('/')[1]).decompose(ring.position,ring.quaternion,ring.scale)
        ring.name='DockSocket:'+port.source
        node.add(ring)
        continue
      }
      if(!port.change)continue
      const change=port.change
      if(change.kind==='moved'){
        const old=node.getObjectByName('DockSocket:'+port.source)
        if(old){old.visible=false;old.name='Relocated:'+port.source}
        if(item.model!=='Tianhe'){
          const guide=node.getObjectByName('DockGuideRotor')
          if(guide)guide.visible=false
        }
      }
      const ring=socket(templates.Tianhe.getObjectByName('DockSocket:Tianhe/forward')!)
      ring.position.fromArray(change.local.translation)
      ring.quaternion.fromArray(change.local.rotation)
      ring.name='DockSocket:'+port.key
      node.add(ring)
    }
    return node
  }
  function updateGeometry(){
    for(const node of [...Object.values(objects),...preview.children]){
      const src=sources.get(node.userData.model)!
      geometry.get(node)!.forEach((mesh,i)=>{mesh.geometry=src[i].geometry})
      surfaceColor(node,node.userData.selected,node.parent===preview)
    }
  }
  function poseNode(node:T.Object3D,item:ModuleInstance,layout:LayoutV2,world:T.Matrix4){
    world.decompose(node.position,node.quaternion,node.scale)
    if(isExtra(item.model)){
      const wing=node.getObjectByName('Wings')
      if(wing)wing.scale.x=item.deployed===false ? .21 : 1
      const aperture=node.getObjectByName('Aperture')
      if(aperture)aperture.visible=item.deployed!==false
    }
    if(item.model==='Mengtian'){
      const wing=node.getObjectByName('Part_mengtian_arrays')!
      wing.rotation.x=(item.wingTilt??0)*Math.PI/180
      wing.userData.fold=0
      wing.traverse(o=>{if(o instanceof T.Mesh&&o.morphTargetInfluences)o.morphTargetInfluences[0]=0})
    }
    for(const p of portList(item)){
      const other=peer(layout,p.key)
      if(p.change||isExtra(item.model)){
        const port=p.change?p.key:p.source
        const s=node.getObjectByName('DockSocket:'+port)!
        s.getObjectByName('CustomGuides')!.position.z=other?-.13:0
        previewClamps(node,port,!!other)
      }else previewClamps(node,p.source,!!other)
      if(item.model==='Tianhe'||p.change||isExtra(item.model))continue
      const edge=layout.links.find(l=>l.guest===p.key||l.host===p.key)
      const peerItem=layout.instances.find(i=>i.id===parentId(other??''))
      const paired=peerItem&&portList(peerItem).find(q=>q.key===other)
      const angle=(key:Port)=>key==='Wentian/dock'?0:key==='Mengtian/dock'?60:
        key==='Tianhe/aft'||key==='Tianzhou5/dock'?-90:90
      const moving=paired&&(peerItem!.model==='Tianhe'||edge?.guest===p.key)
      const roll=moving?((edge!.twistDeg+120-angle(p.source)-angle(paired.source))%120)*Math.PI/180:0
      const lab=item.model==='Wentian'||item.model==='Mengtian'
      const inset=paired?.change ? .18 :
        paired?.source==='Tianhe/aft'?(lab ? .22 : .085):paired?.source==='Tianhe/nadir'&&lab ? .05 : 0
      setGuideFit(node,{roll,inset})
    }
    node.updateMatrixWorld(true)
  }
  function clearPreview(){
    for(const child of [...preview.children])release(child)
    invalidate()
  }
  function show(state:LayoutV2,selected:string,extras?:ReadonlySet<string>){
    clearPreview()
    const world=resolveLayout(state,frames)
    for(const [id,node] of Object.entries(objects))if(!world.has(id)){release(node);delete objects[id]}
    for(const item of state.instances){
      let node=objects[item.id]
      if(!node||node.userData.ports!==JSON.stringify(item.ports)||node.userData.model!==item.model){
        if(node)release(node)
        node=objects[item.id]=make(item)
        root.add(node)
      }
      node.userData.label=item.name
      node.userData.blocked=false
      node.visible=true
      poseNode(node,item,state,world.get(item.id)!)
      node.userData.selected=item.id===selected||!!extras?.has(item.id)
    }
    updateGeometry()
    invalidate()
  }
  // During a direct drag, reuse the live meshes. Rebuilding a ghost and
  // every docking collar for each pointer event stalls HD and touch input.
  function follow(ids:Set<string>, state?:LayoutV2, invalid=false){
    const world=state&&resolveLayout(state,frames)
    for(const id of ids){
      const node=objects[id]
      node.visible=!!world
      if(!world)continue
      world.get(id)!.decompose(node.position,node.quaternion,node.scale)
      if(node.userData.blocked!==invalid){
        node.userData.blocked=invalid
        surfaceColor(node,true,false)
      }
    }
    invalidate()
    return world
  }
  function ghost(state:LayoutV2,ids:Set<string>){
    clearPreview()
    const world=resolveLayout(state,frames)
    for(const item of state.instances)if(ids.has(item.id)){
      const node=make(item)
      poseNode(node,item,state,world.get(item.id)!)
      surfaceColor(node,false,true)
      preview.add(node)
    }
    invalidate()
  }
  function clear(){
    clearPreview()
    for(const [id,node] of Object.entries(objects)){release(node);delete objects[id]}
    invalidate()
  }
  function stroke(layout:LayoutV2,key:string){
    const part=layout.instances.find(p=>p.id===parentId(key))!
    const ref=portList(part).find(p=>p.key===key)!
    return instanceStroke(objects[part.id],ref.change?key:ref.source)
  }
  return {root,preview,prepare,objects,show,follow,ghost,clearPreview,clear,updateGeometry,stroke}
}
