import * as T from 'three'
import {chain,type ArmFrame,type ArmKind} from './kinematics.ts'
import {position} from '../construction.ts'
import {type LayoutV2,type ModuleInstance} from '../workspace.ts'
import {catalog,isExtra} from '../catalog.ts'

const V=(x:number,y:number,z:number)=>new T.Vector3(x,y,z)
const paint=(color:number,metalness=.28)=>new T.MeshStandardMaterial({color,metalness,roughness:.42})
const silver=paint(0xa5b5be,.55),ivory=paint(0xece6cf),carbon=paint(0x233242,.32),blue=paint(0x2468a6)
const copper=paint(0xc98c3e,.42),gold=paint(0xd6ac58,.57),marker=paint(0x31d7ba)
const cube=new T.BoxGeometry(),cylinder=new T.CylinderGeometry(1,1,1,28).rotateX(Math.PI/2)
const ring=new T.TorusGeometry(1,.08,8,48)
function add(parent:T.Object3D,geometry:T.BufferGeometry,material:T.Material,size:T.Vector3,x=0,y=0,z=0){
  const mesh=new T.Mesh(geometry,material)
  mesh.scale.copy(size);mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh)
  return mesh
}
function disc(p:T.Object3D,z:number,r:number,h:number,m:T.Material){
  return add(p,cylinder,m,V(r,r,h),0,0,z)
}
export function frameAt(x:number,y:number,z:number,normal=T.Object3D.DEFAULT_UP){
  return new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().setFromUnitVectors(V(0,0,1),normal.clone().normalize())).setPosition(x,y,z)
}
export function mountPoints(item:ModuleInstance){
  const outward=V(0,0,-1)
  if(item.model==='Tianhe')return [frameAt(0,3,-2.55,outward),frameAt(0,7.5,-4.45,outward),frameAt(0,11.45,-6.45,outward)]
  if(item.model==='Wentian')return [frameAt(-3.5,0,-2.62,outward),frameAt(-7,0,-2.65,outward)]
  if(item.model==='Mengtian')return [frameAt(3.5,0,-2.65,outward),frameAt(7,0,-2.65,outward)]
  return []
}
export function handhold(item:ModuleInstance){
  if(isExtra(item.model)){
    const [x,y,z]=catalog[item.model].grapple
    return frameAt(x,y,z,V(0,0,-1))
  }
  switch(item.model){
    case 'Tianhe': return frameAt(0,4,-2.52,V(0,0,-1))
    case 'Wentian':return frameAt(-3.4,0,-2.61,V(0,0,-1))
    case 'Mengtian':return frameAt(3.4,0,-2.61,V(0,0,-1))
    case 'Shenzhou14':return frameAt(2.25,0,4,V(1,0,0))
    default:return frameAt(0,item.model==='Tianzhou5'?-4:4,-2.23,V(0,0,-1))
  }
}
export function anchors(layout:LayoutV2,world:Map<string,T.Matrix4>){
  return layout.instances.flatMap(part=>mountPoints(part).map((m,i)=>({
    key:part.id+'/arm'+i,host:part.id,label:part.name+' · 基座 '+(i+1),
    frame:world.get(part.id)!.clone().multiply(m)
  })))
}
export function fixture(){
  const root=new T.Group()
  disc(root,-.19,.22,.34,silver)
  disc(root,-.31,.30,.065,carbon)
  disc(root,-.10,.24,.10,copper)
  disc(root,-.035,.18,.07,carbon)
  disc(root,-.008,.11,.015,marker)
  add(root,ring,ivory,V(.16,.16,.16),0,0,.008)
  return root
}
export function payload(kind:string){
  const group=new T.Group()
  const body=kind==='cargo'?gold:ivory
  add(group,cube,body,V(.58,.48,.48),0,0,-.58)
  for(const s of [-1,1]){
    add(group,cube,silver,V(.61,.06,.52),0,s*.19,-.58)
    add(group,cube,carbon,V(.055,.5,.5),s*.245,0,-.58)
    for(let j=0;j<5;j++)add(group,cube,blue,V(.05,.26,.02),s*.28,0,-.48-j*.052)
  }
  group.add(fixture())
  return group
}
function effector(small:boolean){
  const head=new T.Group(),root=new T.Group()
  head.add(root)
  if(small)root.scale.setScalar(.78)
  disc(root,-.18,.197,.31,ivory)
  disc(root,-.23,.211,.036,carbon)
  disc(root,-.083,.21,.066,copper)
  disc(root,-.027,.184,.044,silver)
  for(let i=0;i<3;i++){
    const finger=new T.Group()
    root.add(finger);finger.rotation.z=i*Math.PI*2/3
    add(finger,cube,carbon,V(.05,.056,.14),.19,0,-.019)
    add(finger,cube,copper,V(.081,.053,.035),.17,0,.033)
  }
  add(root,cube,carbon,V(.10,.13,.17),.224,0,-.16)
  add(root,cylinder,blue,V(.045,.045,.05),.225,0,-.065)
  return head
}
export function robot(kind:ArmKind){
  const root=new T.Group()
  const parts=chain(kind)
  const links=parts.map(({length,radius:r,axis,small},i)=>{
    const link=new T.Group()
    root.add(link)
    const joint=new T.Group();link.add(joint)
    joint.quaternion.setFromUnitVectors(V(0,0,1),axis)
    disc(joint,0,r*1.49,r*2.25,silver)
    for(const side of [1,-1]){
      disc(joint,side*r*1.08,r*1.42,r*.28,carbon)
      disc(joint,side*r*1.23,r*1.16,r*.14,i===7?gold:small?blue:ivory)
      disc(joint,side*r*1.32,r*.38,r*.12,copper)
    }
    disc(link,length/2,r,length,ivory)
    if(length>1){
      add(link,cube,carbon,V(.034,.032,length),r,0,length/2)
      for(let j=0;j<7;j++)disc(link,length*(.08+.14*j),r*1.048,r*.28,j%3?carbon:blue)
      for(const side of [-1,1])add(link,cube,gold,V(r*.93,.028,length*.19),0,r*side,length*.46)
    }
    return link
  })
  const tip=effector(kind==='small'||kind==='pair')
  root.add(tip)
  if(kind==='pair'){
    const adapter=links[7]
    disc(adapter,.035,.205,.14,copper)
    disc(adapter,.12,.22,.04,silver)
    for(let k=0;k<6;k++){
      const a=k*Math.PI/3
      add(adapter,cylinder,carbon,V(.018,.018,.18),.168*Math.cos(a),.168*Math.sin(a),.046)
    }
  }
  const camera=new T.PerspectiveCamera(62,1,.025,550)
  function apply(pose:ArmFrame,reverse:boolean){
    pose.links.forEach((m,i)=>m.decompose(links[i].position,links[i].quaternion,links[i].scale))
    pose.tip.decompose(tip.position,tip.quaternion,tip.scale)
    const shift=kind==='small'||kind==='pair'&&!reverse ? .26 : .36
    const lens=pose.tip.clone().multiply(new T.Matrix4().makeTranslation(shift,0,-.18)).multiply(new T.Matrix4().makeRotationY(Math.PI))
    lens.decompose(camera.position,camera.quaternion,camera.scale)
    camera.updateMatrixWorld()
    return position(pose.tip)
  }
  return {root,camera,apply}
}
