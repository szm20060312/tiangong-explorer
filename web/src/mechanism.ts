import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { isCraft, owner, type Frames, type Port } from './layout.ts'
import { ease, type Arm, type MotionFrame, type Step } from './transition.ts'
import { mountingPad } from './mount.ts'

const silver=0xafbdc8, white=0xf0ebdf, gold=0xe9ae52, steel=0x4f6071, graphite=0x25303c
const Z=new T.Vector3(0,0,1)
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)

// Batch each rigid part separately. The bearings, truss, socket and dogs
// articulate without hundreds of draw calls or per-frame geometry rebuilds.
function parts(material:T.Material) {
  const shapes:T.BufferGeometry[]=[]
  const add=(shape:T.BufferGeometry,color:number)=>{
    const rgb=new T.Color(color)
    const buffer=new Float32Array(shape.attributes.position.count*3)
    for(let i=0;i<buffer.length;i+=3) rgb.toArray(buffer,i)
    shape.setAttribute('color',new T.BufferAttribute(buffer,3))
    shapes.push(shape)
    return shape
  }
  const disc=(r:number,h:number,z:number,color:number,tip=r,n=48)=>
    add(new T.CylinderGeometry(tip,r,h,n).rotateX(Math.PI/2).translate(0,0,z),color)
  const rim=(r:number,h:number,z:number,color:number)=>
    add(new T.TorusGeometry(r,h,8,80).translate(0,0,z),color)
  const box=(x:number,y:number,z:number,color:number)=>add(new T.BoxGeometry(x,y,z),color)
  const bolts=(n:number,r:number,z:number,size:number)=>{
    for(let i=0;i<n;i++)disc(size,.018,z,silver,size,6).translate(r,0,0).rotateZ(2*Math.PI*i/n)
  }
  const finish=()=>{
    const mesh=new T.Mesh(mergeGeometries(shapes)!,material)
    shapes.length=0
    return mesh
  }
  return {add,disc,rim,box,bolts,finish}
}

function support(station:T.Object3D,arm:Arm,material:T.Material){
  const post=new T.Group()
  post.position.copy(arm.base).add(V(0,0,.32))
  const direction=arm.mountGuide.clone().sub(post.position)
  const length=direction.length()
  post.quaternion.setFromUnitVectors(Z,direction.normalize())
  post.updateMatrix()
  const {geometry,top}=mountingPad(station,post.matrix,length)
  const {add,disc,rim,bolts,finish}=parts(material)
  add(geometry,steel)
  const pad=finish()
  pad.name='MountPad'
  disc(.09,top,top/2,silver,.115)
  disc(.122,.14,top-.07,graphite,.143)
  rim(.126,.008,top-.11,gold)
  rim(.182,.006,top-.001,silver)
  bolts(8,.161,top-.009,.013)
  post.add(pad,finish())
  return post
}

// The GLB rims are slightly faceted and differ in both radius and rise.
// Register the movable face to the foremost point of the real rim, not
// the mathematical centre plane of the editor's anchor.
function rimRise(station:T.Object3D,port:Port,frame:T.Matrix4){
  const id=owner(port),key=port.split('/')[1]
  const module=station.getObjectByName(isCraft(id)?id+'_exterior':id)!
  const rimName=key==='dock' && !isCraft(id)?id+'Dock':key[0].toUpperCase()+key.slice(1)
  const rim=module.getObjectByName('Rim_'+rimName)!
  rim.updateWorldMatrix(true,true)
  const local=station.matrixWorld.clone().multiply(frame).invert(),p=V()
  let rise=-Infinity
  rim.traverse(mesh=>{
    if(!(mesh instanceof T.Mesh))return
    const m=local.clone().multiply(mesh.matrixWorld)
    const position=mesh.geometry.getAttribute('position')
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i).applyMatrix4(m)
      rise=Math.max(rise,p.z)
    }
  })
  return rise
}

function dockingRig(station:T.Object3D,frames:Frames,ring:T.Group,material:T.Material){
  const {add,rim,disc,box,finish}=parts(material)
  const rises=new Map<Port,number>()
  const collar=new T.Group()
  // The broad flat annulus at local Z=0 overlaps every passive rim.
  // Its bevel, bolts and claws all sit behind that bearing surface.
  const profile=[[.625,-.037],[.774,-.037],[.782,-.026],[.782,-.006],
    [.776,0],[.633,0],[.625,-.008],[.625,-.037]]
  add(new T.LatheGeometry(profile.map(([r,z])=>new T.Vector2(r,z)),96).rotateX(Math.PI/2),silver)
  rim(.779,.006,-.028,gold)
  rim(.779,.005,-.014,graphite)
  const plate=finish()
  plate.name='CaptureFace'
  collar.add(plate)
  rim(.764,.031,-.122,steel)
  rim(.786,.011,-.141,silver)
  ring.add(finish(),collar)

  function array(mesh:T.Mesh,n:number,parent:T.Group,offset=0){
    return Array.from({length:n},(_,i)=>{
      const copy=mesh.clone(),angle=(i+offset)*2*Math.PI/n
      copy.rotation.z=angle
      parent.add(copy)
      return {mesh:copy,radial:V(Math.cos(angle),Math.sin(angle))}
    })
  }
  box(.084,.076,.034,graphite)
  box(.052,.057,.026,gold).translate(.037,0,0)
  const catches=array(finish(),6,collar,.25)
  box(.075,.088,.068,steel)
  box(.038,.057,.052,gold).translate(.026,0,0)
  const locks=array(finish(),12,ring)
  // Six articulated dampers follow both the axial and angular travel
  // between the fixed aft flange and the floating capture collar.
  disc(.022,1,.5,silver,.022,16)
  disc(.032,.48,.24,graphite,.032,16)
  disc(.033,.085,.45,gold,.033,16)
  const rods=array(finish(),6,ring,.75)

  return (step:Step,frame:MotionFrame)=>{
    const dock=frame.poses.get(step.id)!.clone().multiply(frames[(step.id+'/dock') as Port])
    dock.decompose(ring.position,ring.quaternion,ring.scale)
    const {port,ring:{face,caught,locked}}=frame
    if(!rises.has(port))rises.set(port,rimRise(station,port,frame.host))
    const relative=dock.invert().multiply(face).multiply(new T.Matrix4().makeTranslation(0,0,-rises.get(port)!))
    relative.decompose(collar.position,collar.quaternion,collar.scale)
    for(const {mesh,radial} of catches)
      mesh.position.copy(radial).multiplyScalar(.811-.052*caught).setZ(-.020)
    for(const {mesh,radial} of locks)
      mesh.position.copy(radial).multiplyScalar(.827-.047*locked).setZ(-.107+.052*locked)
    for(const {mesh,radial} of rods){
      mesh.position.copy(radial).multiplyScalar(.767).setZ(-.114)
      const link=radial.clone().multiplyScalar(.755).setZ(-.033).applyMatrix4(relative).sub(mesh.position)
      mesh.scale.z=link.length()
      mesh.quaternion.setFromUnitVectors(Z,link.normalize())
    }
  }
}

export function mechanism(station:T.Object3D,frames:Frames) {
  const material=new T.MeshStandardMaterial({vertexColors:true,metalness:.68,roughness:.31})
  const root=new T.Group(),arm=new T.Group(),ring=new T.Group()
  root.name='TransferHardware'
  station.add(root)
  root.add(arm,ring)
  root.visible=false
  const {disc,rim,box,bolts,finish}=parts(material)
  disc(.175,.18,0,steel)
  disc(.19,.07,-.075,white)
  rim(.154,.012,-.11,gold)
  disc(.118,.034,-.121,graphite)
  disc(.084,.016,-.144,silver)
  bolts(8,.138,-.112,.013)
  const shoulder=finish(),wrist=shoulder.clone()
  disc(.13,.4,.23,steel,.21)
  rim(.155,.018,.18,gold)
  shoulder.add(finish())
  disc(.066,.16,.16,gold,.039)
  const pin=finish()
  wrist.add(pin)
  // Hollow socket; the pin drives into it after the wrist lines up.
  disc(.18,.09,.30,steel)
  rim(.11,.04,.238,silver)
  rim(.121,.018,.211,gold)
  bolts(6,.155,.255,.012)
  const socket=finish()
  const stands=new Map<Step['id'],T.Group>()
  // Rails, transverse ties, cable and strain relief collars along the boom.
  for(const y of [-.063,.063])box(1,.033,.096,silver).translate(.5,y,0)
  box(.86,.028,.025,graphite).translate(.5,.088,0)
  for(let i=0;i<10;i++){
    box(.14,.019,.05,white).rotateZ((i%2?1:-1)*.89).translate(.14+.08*i,0,0)
  }
  for(const x of [.12,.84]){
    box(.08,.18,.12,white).translate(x,0,0)
    box(.014,.185,.125,gold).translate(x+.026,0,0)
  }
  const boom=finish()
  arm.add(shoulder,wrist,socket,boom)

  const updateRing=dockingRig(station,frames,ring,material)

  function update(step:Step,frame:MotionFrame,t:number) {
    root.visible=true
    material.opacity=ease(t,0,.055)*(1-ease(t,.97,1))
    material.transparent=material.opacity<1
    arm.visible=!!frame.arm
    if(frame.arm) {
      const a=frame.arm
      shoulder.position.copy(a.shoulder)
      socket.position.copy(a.base)
      if(!stands.has(step.id)){
        const stand=support(station,a,material)
        stand.name=step.id+'Mount'
        arm.add(stand)
        stands.set(step.id,stand)
      }
      for(const [id,stand] of stands)stand.visible=id===step.id
      const link=a.base.clone().sub(a.shoulder)
      const forward=step.reverse?t>.53:t<.53
      const hand=step.id==='Wentian'?-1:1
      // Fold outwards, entirely above the hull; slide the pin last.
      link.applyAxisAngle(Z,hand*(forward?1:-1)*2.4*(1-ease(a.grip,0,.84)))
      pin.position.z=-.105*(1-ease(a.grip,.84,1))
      wrist.position.copy(shoulder.position).add(link)
      boom.position.copy(shoulder.position)
      boom.scale.x=link.length()
      boom.quaternion.setFromUnitVectors(V(1,0,0),link.normalize())
    }
    updateRing(step,frame)
  }
  return {update,hide:()=>{root.visible=false}}
}

// Keep the inner deployed panels and tip hardware rigid. Compress only the
// remaining stack of flexible panels; interpolate on the GPU during deployment.
export const foldDelta=(y:number)=>-Math.sign(y)*Math.min(19.9,Math.max(0,Math.abs(y)-5.9)*.965)
export function wingRig(wing:T.Object3D) {
  const meshes:T.Mesh[]=[]
  wing.traverse(obj=>{
    if(!(obj instanceof T.Mesh))return
    const position=obj.geometry.getAttribute('position')
    const delta=new Float32Array(position.count*3)
    for(let i=0;i<position.count;i++){
      const y=position.getY(i)
      delta[3*i+1]=foldDelta(y)
    }
    obj.geometry.morphTargetsRelative=true
    obj.geometry.morphAttributes.position=[new T.BufferAttribute(delta,3)]
    obj.updateMorphTargets()
    meshes.push(obj)
  })
  return (transform:T.Matrix4)=>{
    wing.rotation.x=Math.atan2(transform.elements[6],transform.elements[5])
    const folded=(1-Math.hypot(transform.elements[6],transform.elements[5]))/.72
    wing.userData.fold=folded
    for(const mesh of meshes) mesh.morphTargetInfluences![0]=folded
  }
}
