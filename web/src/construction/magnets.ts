import {Vector2, type Vector3, type Camera} from 'three'
import type {PortPoint, Snap} from './drag.ts'

export type Marker={port:PortPoint; origin:Vector2; center:Vector2}
type Screen={width:number; height:number; camera:Camera}
type Rect={left:number; top:number; right:number; bottom:number}

function screenPoint(point:Vector3,{width,height,camera}:Screen) {
  if(point.clone().applyMatrix4(camera.matrixWorldInverse).z>=0)return
  const p=point.clone().project(camera)
  if(Math.abs(p.z)>1||!Number.isFinite(p.x+p.y))return
  return new Vector2((1+p.x)*width/2,(1-p.y)*height/2)
}

/** Separate nearby handles along their port normals. Both the displayed
 * handle and its original point on the model can catch the incoming part. */
export function projectPorts(hosts:PortPoint[], screen:Screen, touch:boolean, avoid:Rect[]=[]):Marker[] {
  const {width,height}=screen, size=touch?44:34, gap=size+7, margin=size/2+4
  const visible=hosts.flatMap(port=>{
    const origin=screenPoint(port.point,screen)
    if(!origin||origin.x<0||origin.x>width||origin.y<0||origin.y>height)return []
    const tip=screenPoint(port.point.clone().add(port.direction),screen)
    const angle=tip?tip.sub(origin).angle():0
    return [{port,origin,angle}]
  })
  // Try wider touch spacing first. A dense cluster of nodes may need
  // tighter spacing, but no two visible symbols should cover each other.
  function arrange(spacing:number) {
    const markers:Marker[]=[]
    for(const {port,origin,angle} of visible) {
      const crowded=visible.some(p=>p.origin!==origin&&p.origin.distanceTo(origin)<spacing)
      const center=origin.clone()
      for(let i=0;i<128;i++) {
        const slot=i%16, step=Math.ceil(slot/2)*(slot%2?1:-1)
        const radius=(Math.floor(i/16)+(crowded ? .75 : 0))*spacing
        if(!radius&&slot)continue
        const a=angle+step*Math.PI/8
        center.set(origin.x+Math.cos(a)*radius,origin.y+Math.sin(a)*radius)
        center.x=Math.min(width-margin,Math.max(margin,center.x))
        center.y=Math.min(height-margin,Math.max(margin,center.y))
        if(avoid.some(r=>center.x>=r.left-margin&&center.x<=r.right+margin&&center.y>=r.top-margin&&center.y<=r.bottom+margin))continue
        if(markers.some(p=>p.center.distanceToSquared(center)<(spacing-.1)**2))continue
        markers.push({port,origin,center})
        break
      }
    }
    return markers
  }
  let best=arrange(gap)
  for(const spacing of touch?[44,38,34,32]:[36,32]) {
    if(best.length===visible.length)break
    const next=arrange(spacing)
    if(next.length>best.length)best=next
  }
  return best
}

/** Direct intent on a visible target outranks a nearby projected nose.
 * Hysteresis keeps the resolved pose stable across small pointer jitters. */
export function magnetAt(markers:Marker[], pointer:Vector2, guests:PortPoint[], shift:Vector3,
  screen:Screen, touch:boolean, previous?:Snap) {
  const reach=touch?34:26
  let best:Snap|undefined, score=Infinity
  function consider(marker:Marker, distance:number, guest?:string) {
    const host=marker.port.key, same=previous?.host===host
    const radius=(guest?reach*.74:reach)+(same?7:0)
    if(distance>radius)return
    const rank=distance+(guest?reach+8:0)-(same?5:0)
    if(rank>=score)return
    best={host,guest}
    score=rank
  }
  for(const marker of markers) {
    const cursor=pointer.distanceTo(marker.center)
    const actual=pointer.distanceTo(marker.origin)
    // A displaced marker should always win over a leader pointing behind it.
    consider(marker,Math.min(cursor,actual+(cursor>actual?7:0)))
  }
  if(best)return best
  for(const guest of guests) {
    const projected=screenPoint(guest.point.clone().add(shift),screen)
    if(!projected)continue
    for(const marker of markers)consider(marker,projected.distanceTo(marker.origin),guest.key)
  }
  return best
}
