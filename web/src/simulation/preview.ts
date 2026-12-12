import {Box2,Matrix4,Vector2,Vector3} from 'three'
import {obstacles} from '../clearance.ts'
import type {Frames} from '../layout.ts'
import {properties} from '../physics/properties.ts'
import {resolveLayout,type LayoutV2} from '../workspace.ts'

// The setup preview is a small oblique projection of the selected assembly.
// Use the existing module axes and panel extents, without loading GLBs.
export function preview(canvas:HTMLCanvasElement,layout:LayoutV2,frames:Frames){
  const ctx=canvas.getContext('2d')!
  const {width,height}=canvas
  ctx.clearRect(0,0,width,height)
  if(!layout.instances.length)return
  const world=resolveLayout(layout,frames)
  const view=new Matrix4().makeRotationZ(.32)
    .multiply(new Matrix4().makeRotationX(-.56)).multiply(new Matrix4().makeRotationY(-.36))
  const bounds=new Box2()
  function project(point:Vector3){
    const {x,y}=point.clone().applyMatrix4(view)
    const uv=new Vector2(x,-y)
    bounds.expandByPoint(uv)
    return uv
  }
  const parts=layout.instances.map(item=>{
    const pose=world.get(item.id)!,p=properties(item.model)
    const panels=obstacles(item,pose).filter(o=>o.part.startsWith('太阳翼')).map(({box})=>{
      const directions=[new Vector3(),new Vector3(),new Vector3()]
      box.rotation.extractBasis(directions[0],directions[1],directions[2])
      const [long,short]=directions.map((d,i)=>d.multiplyScalar(box.halfSize.getComponent(i))).sort((a,b)=>b.length()-a.length())
      function point(u:number,v:number){return project(box.center.clone().addScaledVector(long,u).addScaledVector(short,v))}
      return {a:point(-1,-1),b:point(1,-1),c:point(-1,1),d:point(1,1)}
    })
    const base=new Vector3().setFromMatrixPosition(pose)
    const end=new Vector3().fromArray(p.axis).multiplyScalar(p.length).applyMatrix4(pose)
    const axis=[project(base),project(end)]
    const depth=base.clone().lerp(end,.5).applyMatrix4(view).z
    return {axis,panels,depth,radius:p.radius}
  }).sort((a,b)=>b.depth-a.depth)
  const center=bounds.getCenter(new Vector2()),size=bounds.getSize(new Vector2())
  const scale=Math.min(width/(size.x+7),height/(size.y+7))
  ctx.save()
  ctx.translate(width/2,height/2)
  ctx.scale(scale,scale)
  ctx.translate(-center.x,-center.y)
  ctx.lineCap=ctx.lineJoin='round'
  function path(points:Vector2[],color:string,thickness:number,fill?:string){
    ctx.beginPath()
    ctx.moveTo(points[0].x,points[0].y)
    for(const p of points.slice(1))ctx.lineTo(p.x,p.y)
    if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill()}
    ctx.strokeStyle=color;ctx.lineWidth=thickness;ctx.stroke()
  }
  const line=Math.max(1.5/scale,.045)
  for(const {panels,axis,radius} of parts){
    for(const {a,b,c,d} of panels){
      path([a,b,d,c],'#78cfff',line,'#235983')
      for(let i=1;i<8;i++)path([a.clone().lerp(b,i/8),c.clone().lerp(d,i/8)],'#71b0d5',line*.62)
      path([a.clone().lerp(c,.5),b.clone().lerp(d,.5)],'#0d1d35',line*1.6)
    }
    const [start,end]=axis
    const inset=.11
    const tube=[start.clone().lerp(end,inset),start.clone().lerp(end,1-inset)]
    path(axis,'#a9cbe2',radius)
    path(tube,'#16334c',radius*1.9)
    path(tube,'#bdd7e6',radius*1.65)
    path(tube,'#e5f6ff',radius*.75)
    const side=new Vector2(end.y-start.y,start.x-end.x).setLength(radius*.8)
    for(const f of [.18,.27,.74,.82]){
      const p=start.clone().lerp(end,f)
      path([p.clone().add(side),p.clone().sub(side)],'#57809c',line*1.5)
    }
  }
  ctx.restore()
}
