import {Vector2, type Camera, type Vector3} from 'three'
import {buildIcon} from '../build-icons.ts'
import {attr,text} from '../i18n/ui.ts'
import {magnetAt, projectPorts} from './magnets.ts'
import type {DragPlan, PortPoint, Snap} from './drag.ts'

// Reuse the same positions for pointer capture and for tap/keyboard previews.
// During a drag the layer is visual only and never intercepts a pointer.
export function portHandles(canvas:HTMLCanvasElement, hosts:PortPoint[], touch:boolean, choose?:(host:string)=>void) {
  const layer=document.getElementById('build-drop-targets')!
  layer.setAttribute('aria-hidden',String(!choose))
  layer.style.setProperty('--handle-size',touch?'30px':'28px')
  const handles=new Map(hosts.map(port=>{
    const dot=document.createElement(choose?'button':'span')
    dot.className='drop-port'
    dot.dataset.port=port.key
    dot.dataset.state='open'
    dot.innerHTML=buildIcon('plus')+buildIcon('check')+buildIcon('close')
    if(choose) {
      attr(dot,'aria-label',port.label)
      attr(dot,'title',port.label)
      dot.onclick=()=>choose(port.key)
    }
    const caption=document.createElement('small')
    text(caption,port.name)
    dot.append(caption)
    return [port.key,{dot,caption}]
  }))
  layer.replaceChildren(...Array.from(handles.values(),h=>h.dot))
  function project(camera:Camera) {
    const rect=canvas.getBoundingClientRect()
    const screen={camera, width:rect.width, height:rect.height}
    camera.updateWorldMatrix(true,false)
    const reserved=['camera-tools',...(choose?['build-notice']:[])].map(id=>{
      const b=document.getElementById(id)!.getBoundingClientRect()
      return {left:b.left-rect.left,right:b.right-rect.left,top:b.top-rect.top,bottom:b.bottom-rect.top}
    })
    const markers=projectPorts(hosts,screen,touch,reserved)
    const visible=new Set(markers.map(m=>m.port.key))
    for(const [key,{dot}] of handles)dot.hidden=!visible.has(key)
    for(const {port,origin,center} of markers) {
      const {dot,caption}=handles.get(port.key)!
      dot.style.left=center.x+'px'
      dot.style.top=center.y+'px'
      dot.style.setProperty('--length',origin.distanceTo(center)+'px')
      dot.style.setProperty('--angle',origin.clone().sub(center).angle()+'rad')
      caption.hidden=rect.width<540||center.x<=130||center.x>=rect.width-130
      caption.className=center.x<origin.x-5||center.x<rect.width/2-10&&center.x<=origin.x+5?'left':'right'
    }
    layer.hidden=false
    return {markers,screen,rect}
  }
  return {
    project,
    visible(value:boolean){layer.hidden=!value},
    highlight(active?:string,blocked=false) {
      for(const [key,{dot}] of handles) {
        const status=key===active?(blocked?'blocked':'locked'):'open'
        if(dot.dataset.state!==status)dot.dataset.state=status
      }
    },
    clear() {layer.hidden=true;layer.replaceChildren()},
  }
}

export function dragHints(canvas:HTMLCanvasElement, camera:Camera, plan:DragPlan, touch:boolean) {
  const handles=portHandles(canvas,plan.hosts,touch)
  const {markers,screen,rect}=handles.project(camera)
  let previous:Snap|undefined
  return {
    pointer(e:PointerEvent) {return new Vector2(e.clientX-rect.left,e.clientY-rect.top)},
    inside(p:Vector2) {return p.x>=0&&p.x<rect.width&&p.y>=0&&p.y<rect.height},
    target(p:Vector2,shift:Vector3,enabled:boolean) {
      handles.visible(enabled)
      previous=enabled?magnetAt(markers,p,plan.guests,shift,screen,touch,previous):undefined
      return previous
    },
    highlight(blocked:boolean) {handles.highlight(previous?.host,blocked)},
    clear:handles.clear,
  }
}
