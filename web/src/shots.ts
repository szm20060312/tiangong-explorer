import { Spherical, Vector3, type PerspectiveCamera } from 'three'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { dockingWindow, ease, point, type Step, type MotionFrame } from './transition'

type Shot={ focus:Vector3; eye:Vector3 }
const V=(x:number,y:number,z:number)=>new Vector3(x,y,z)

// Interpolate in orbit coordinates. A straight camera chord could pass
// through the station, especially on the way around to the radial port.
// Ease focus in faster on a push-in so it arrives before the close-up.
function blend(a:Shot,b:Shot,u:number):Shot {
  if(u===0)return a
  if(u===1)return b
  const p=new Spherical().setFromVector3(a.eye),q=new Spherical().setFromVector3(b.eye)
  const delta=Math.atan2(Math.sin(q.theta-p.theta),Math.cos(q.theta-p.theta))
  const w=u*p.radius/((1-u)*q.radius+u*p.radius)
  return {
    focus:a.focus.clone().lerp(b.focus,w),
    eye:new Vector3().setFromSphericalCoords(
      p.radius*(q.radius/p.radius)**u,p.phi+(q.phi-p.phi)*u,p.theta+delta*u),
  }
}

export function director(camera:PerspectiveCamera,controls:OrbitControls) {
  const current=():Shot=>({focus:controls.target.clone(),eye:camera.position.clone().sub(controls.target)})
  let home=current(),origin=home
  function apply(shot:Shot){
    controls.target.copy(shot.focus)
    camera.position.copy(shot.focus).add(shot.eye)
    camera.lookAt(shot.focus)
  }
  function compose(step:Step,frame:MotionFrame,t:number):Shot {
    const s=step.id==='Wentian'?-1:1
    const shot=(focus:Vector3,dir:Vector3,d:number):Shot=>({
      focus,eye:dir.normalize().multiplyScalar(d/Math.min(1,camera.aspect)),
    })
    const port=point(frame.host)
    const {touch,seated}=dockingWindow(step.kind)
    // View the mating plane edge-on and hold the shot through the entire
    // compression stroke. An oblique view masks the first few cm of travel.
    const targetPort=frame.arm?step.port:frame.port
    const radial=targetPort==='Tianhe/nadir',side=targetPort.endsWith('Side')
    const close=shot(frame.arm?point(step.end):port,
      radial?V(.36,1,.025):side?V(.015*s,-.06,-1):V(.18*s,.018,-1),3.45)
    if(frame.arm){
      const {shoulder,base}=frame.arm
      const release=ease(t,.21,.32)
      const profile=step.reverse?V(0,.48,-1):V(.48*s,.015,-1)
      const joint=shot(base.clone().lerp(shoulder,.56).lerp(port,.52*release),
        V(.44*s,.35,-1).lerp(profile,release),camera.aspect<1?7.6:6.5)
      const top=shot(V(5*s,18,0),V(.09*s,.09,-1),88)
      if(t<.47)return blend(joint,top,ease(t,.321,.433))
      const final=shot(port.clone().lerp(base,.42).lerp(shoulder,.23),V(.52*s,.64,-1),camera.aspect<1?9:7.6)
      // Arrive at the receiving port in time to see the two sets of tips
      // enter their pockets, before the outer bearing faces obscure them.
      if(t<touch)return blend(top,close,ease(t,.47,touch-.07))
      return blend(close,final,ease(t,seated-.022,.955))
    }
    const u=step.reverse?1-t:t
    const moving=point(frame.poses.get(step.id)!)
    // Let the vehicle enter and leave the composition instead of popping
    // in or disappearing in the middle of an open wide shot.
    const distance=moving.distanceTo(port)
    const far=shot(port.clone().lerp(moving,.45*Math.min(1,32/Math.max(1,distance))),
      radial?V(.5,1,.37):V(.33,.32,-1),Math.max(68,2.1*Math.min(distance,32)+56))
    if(u<seated)return blend(far,close,ease(u,.23,touch-.036))
    if(step.id!=='Mengtian'||step.kind==='align')return close
    const wings=shot(V(0,26,0),V(.25,.34,-1),74)
    return blend(close,wings,ease(u,seated,.918))
  }
  return {
    remember(){home=current()},
    begin(){origin=current()},
    restore(){apply(home)},
    draw(step:Step,frame:MotionFrame,t:number,age:number,outro:number) {
      const target=blend(compose(step,frame,t),home,ease(outro))
      apply(blend(origin,target,ease(age,0,1.2)))
    },
  }
}
