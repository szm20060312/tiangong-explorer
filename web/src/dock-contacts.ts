import * as T from 'three'
import { isCraft, owner, type Frames, type Layout, type ModuleId, type Port } from './layout.ts'
import type { MotionFrame, Step } from './transition.ts'

// Metres in the port frame. The GLB bearing is the back of the socket.
// Both mating faces end at Z=0; the actuators live between these two seats.
const back=-.112, foot=-.084, underside=-.024
const identity=new T.Matrix4()
const steel=new T.MeshStandardMaterial({color:0xa6afb7,metalness:.64,roughness:.35})
const dark=new T.MeshStandardMaterial({color:0x526371,metalness:.58,roughness:.38})
const brass=new T.MeshStandardMaterial({color:0xbb9454,metalness:.62,roughness:.36})
const smooth=(x:number)=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)}

function annulus(profile:number[][],material:T.Material,name:string){
  const g=new T.LatheGeometry(profile.map(([r,z])=>new T.Vector2(r,z)),96).rotateX(Math.PI/2)
  const mesh=new T.Mesh(g,material)
  mesh.name=name
  return mesh
}

// Register the socket against each actual annulus, not the bounding sphere
// of the vehicle. Move the adjoining sleeve vertices together, including UV
// seams. The bore and projecting guide petals keep their calibrated shape.
export function fitSocket(module:T.Object3D,port:Port,frame:T.Matrix4){
  const id=owner(port),key=port.split('/')[1]
  const suffix=key==='dock' && !isCraft(id)?id+'Dock':key[0].toUpperCase()+key.slice(1)
  const rim=module.getObjectByName('Rim_'+suffix)!
  module.updateWorldMatrix(true,true)
  const local=frame.clone().invert().multiply(module.matrixWorld.clone().invert())
  const region=new T.Box3(new T.Vector3(-1.13,-1.13,-.40),new T.Vector3(1.13,1.13,.035))
  const p=new T.Vector3()
  let inner=Infinity,outer=0
  rim.traverse(m=>{
    if(!(m instanceof T.Mesh))return
    const pos=m.geometry.getAttribute('position'),transform=local.clone().multiply(m.matrixWorld)
    for(let i=0;i<pos.count;i++){
      p.fromBufferAttribute(pos,i).applyMatrix4(transform)
      const r=Math.hypot(p.x,p.y)
      inner=Math.min(inner,r);outer=Math.max(outer,r)
    }
  })
  // The extracted guide rotor shares source attributes with the shell.
  // Its outer roots also seat on the backing ring. At installation the
  // insert is at its native roll; edit every referenced vertex exactly once.
  const visited=new Map<T.BufferAttribute,Uint8Array>()
  module.traverse(m=>{
    if(!(m instanceof T.Mesh))return
    for(let node:T.Object3D|null=m;node && node!==module;node=node.parent)
      if(node.name.startsWith('DockSocket:'))return
    const g=m.geometry,transform=local.clone().multiply(m.matrixWorld),inv=transform.clone().invert()
    if(!g.boundingBox)g.computeBoundingBox()
    if(!g.boundingBox!.clone().applyMatrix4(transform).intersectsBox(region))return
    const pos=g.getAttribute('position') as T.BufferAttribute,indices=g.index
    if(!visited.has(pos))visited.set(pos,new Uint8Array(pos.count))
    const seen=visited.get(pos)!
    let changed=false
    for(let j=0;j<(indices?.count??pos.count);j++){
      const i=indices?indices.getX(j):j
      if(seen[i])continue
      seen[i]=1
      p.fromBufferAttribute(pos,i).applyMatrix4(transform)
      if(!region.containsPoint(p))continue
      const r=Math.hypot(p.x,p.y)
      const w=smooth((r-.55)/.055)*smooth((1.13-r)/.14)*smooth((p.z+.40)/.30)
      if(!w)continue
      // Level only the thin faceted contact band. Blend into the sleeve
      // below it so coincident vertices on separately batched parts still meet.
      p.z+=w*(back-p.z*smooth((.014-Math.abs(p.z))/.010))
      p.applyMatrix4(inv)
      pos.setXYZ(i,p.x,p.y,p.z)
      changed=true
    }
    if(changed){pos.needsUpdate=true;g.computeBoundingBox();g.computeBoundingSphere()}
  })
  return {inner,outer}
}

function blocks(name:string,count:number,size:[number,number,number],material:T.Material){
  const mesh=new T.InstancedMesh(new T.BoxGeometry(...size),material,count)
  mesh.name=name
  return mesh
}
function placeBlocks(mesh:T.InstancedMesh,r:number,z:number,height:number,offset:number){
  const m=new T.Matrix4(),scale=new T.Vector3(1,1,height)
  for(let i=0;i<mesh.count;i++){
    const a=(i+offset)*2*Math.PI/mesh.count
    m.makeRotationZ(a).scale(scale).setPosition(r*Math.cos(a),r*Math.sin(a),z)
    mesh.setMatrixAt(i,m)
  }
  mesh.instanceMatrix.needsUpdate=true
  mesh.computeBoundingSphere()
}

function setCatches(mesh:T.InstancedMesh,c:number){
  placeBlocks(mesh,.841-.020*c,underside-.019/2,1,.25)
}
function setLocks(mesh:T.InstancedMesh,l:number){
  const h=.021+.023*l
  placeBlocks(mesh,.838-.016*l,foot+h/2,h,.28)
}

// A preview is at rest. Only the clamp matrices change on its clone
// and on its stationary peer; cancelling restores the peer's released state.
export function previewClamps(module:T.Object3D,port:string,engaged:boolean){
  const socket=module.getObjectByName('DockSocket:'+port)
  if(!socket)return
  setCatches(socket.getObjectByName('CaptureClaws') as T.InstancedMesh,Number(engaged))
  setLocks(socket.getObjectByName('LockDogs') as T.InstancedMesh,Number(engaged))
}

// Each damper terminates in the plane of its own mounting face, including
// during a gimballed capture. A tilted cylinder with square ends pokes
// through the plate even when its centreline ends at the correct point.
function dampers(){
  const sides=12,n=6,vertices=n*4*sides
  const position=new T.Float32BufferAttribute(new Float32Array(vertices*3),3)
  const colors:number[]=[],indices:number[]=[]
  const a:T.Vector3[]=[],b:T.Vector3[]=[]
  for(let i=0;i<n;i++)for(let loop=0;loop<4;loop++)for(let j=0;j<sides;j++){
    const angle=i*2*Math.PI/n,theta=j*2*Math.PI/sides
    const r=loop<2 ? .027 : .017
    const x=.782*Math.cos(angle)+r*Math.cos(theta),y=.782*Math.sin(angle)+r*Math.sin(theta)
    a.push(new T.Vector3(x,y,foot));b.push(new T.Vector3(x,y,underside))
    const color=new T.Color(loop<2?0x566874:0xb3c1ca);colors.push(color.r,color.g,color.b)
    if(loop===3)continue
    const k=(i*4+loop)*sides+j,l=k-j+(j+1)%sides
    indices.push(k,l,l+sides,k,l+sides,k+sides)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',position);g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setIndex(indices)
  const mesh=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,metalness:.58,roughness:.35}))
  mesh.name='BufferRods'
  const p=new T.Vector3()
  return {mesh,update(relative:T.Matrix4){
    for(let i=0;i<vertices;i++){
      p.copy(b[i]).applyMatrix4(relative)
      const loop=Math.floor(i/sides)%4
      const fraction=loop===0?0:loop===3?1:Math.min(.5,.032/Math.max(.001,p.distanceTo(a[i])))
      p.lerp(a[i],1-fraction)
      position.setXYZ(i,p.x,p.y,p.z)
    }
    position.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere();g.computeBoundingBox()
  }}
}

// Cloned instances share the static annuli. Each animation owns its rods
// so a capture stroke cannot deform another ship's mesh.
export function instanceStroke(module:T.Object3D,port:string){
  const socket=module.getObjectByName('DockSocket:'+port)!
  const carrier=socket.getObjectByName('CaptureFace')!.parent!
  const catches=socket.getObjectByName('CaptureClaws') as T.InstancedMesh
  const locks=socket.getObjectByName('LockDogs') as T.InstancedMesh
  const original=socket.getObjectByName('BufferRods')!
  const rods=dampers()
  original.visible=false
  socket.add(rods.mesh)
  return {
    apply(relative:T.Matrix4,caught:number,locked:number){
      carrier.matrix.copy(relative);carrier.matrixWorldNeedsUpdate=true
      rods.update(relative);setCatches(catches,caught);setLocks(locks,locked)
    },
    release(){
      original.visible=true
      carrier.matrix.identity();carrier.matrixWorldNeedsUpdate=true
      rods.mesh.removeFromParent();rods.mesh.geometry.dispose();rods.mesh.material.dispose()
    }
  }
}

function installSeat(module:T.Object3D,port:Port,frame:T.Matrix4){
  const {inner,outer}=fitSocket(module,port,frame)
  const root=new T.Group(),carrier=new T.Group()
  root.name='DockSocket:'+port
  frame.decompose(root.position,root.quaternion,root.scale)
  const base=annulus([[inner+.007,back],[outer-.007,back],[.852,foot-.008],[.852,foot],
    [.635,foot],[inner+.007,back]],dark,'SocketBase')
  const face=annulus([[.632,underside],[.839,underside],[.845,-.018],[.845,-.007],
    [.839,0],[.637,0],[.632,-.006],[.632,underside]],steel,'CaptureFace')
  const catches=blocks('CaptureClaws',6,[.060,.068,.019],brass)
  const locks=blocks('LockDogs',12,[.058,.062,1],dark)
  const rods=dampers()
  carrier.matrixAutoUpdate=false
  carrier.add(face,catches);root.add(base,locks,rods.mesh,carrier);module.add(root)
  let caught=NaN,locked=NaN
  function set(relative:T.Matrix4,c:number,l:number){
    if(!carrier.matrix.equals(relative)||Number.isNaN(caught)){
      carrier.matrix.copy(relative);carrier.matrixWorldNeedsUpdate=true
      rods.update(relative)
    }
    // Claws slide on the underside of the front flange. Dogs extend from
    // the rear flange into the intervening space, in different azimuth slots.
    if(c!==caught)setCatches(catches,c)
    if(l!==locked)setLocks(locks,l)
    caught=c;locked=l
  }
  set(identity,0,0)
  return {root,face,set}
}

export function dockingContacts(frames:Frames){
  const seats=new Map<Port,ReturnType<typeof installSeat>>()
  let active:Step|undefined,peer:Port|undefined
  function settle(layout:Layout){
    for(const [port,seat] of seats){
      const on=Number(layout.links.some(l=>l.host===port||l.guest===port))
      seat.set(identity,on,on)
    }
    active=undefined;peer=undefined
  }
  return {
    install(module:T.Object3D,id:ModuleId){
      for(const port of Object.keys(frames) as Port[])
        if(owner(port)===id && !seats.has(port))seats.set(port,installSeat(module,port,frames[port]))
    },
    settle,
    update(step:Step,frame:MotionFrame){
      if(active!==step){settle(step.before);active=step}
      if(peer && peer!==frame.port)seats.get(peer)!.set(identity,0,0)
      peer=frame.port
      const guest:Port=`${step.id}/dock` as Port
      const relative=frame.poses.get(step.id)!.clone().multiply(frames[guest]).invert().multiply(frame.ring.face)
      seats.get(guest)!.set(relative,frame.ring.caught,frame.ring.locked)
      seats.get(peer)!.set(identity,frame.ring.caught,frame.ring.locked)
    },
  }
}
export type DockingContacts=ReturnType<typeof dockingContacts>
