// Dragging starts after a small slop radius, so selecting a model, scrolling
// the shelf and pinching the camera don't leave an edit in the undo history.
type Action={move:(e:PointerEvent)=>void; finish:(drop:boolean)=>void}
type Press={tap?:()=>void; start:()=>Action}
type Gesture={owner:HTMLElement; pointer:number; x:number; y:number; press:Press; orbit:boolean; alt:boolean; action?:Action}
export function gestures(canvas:HTMLCanvasElement, shelf:HTMLElement,
  pick:(event:PointerEvent)=>Press|undefined,
  fromShelf:(button:HTMLButtonElement,touch:boolean)=>Press|undefined,
  failed:(error:unknown)=>void) {
  let current:Gesture|undefined
  let suppress:HTMLElement|undefined
  function end(drop:boolean) {
    const gesture=current
    if(!gesture)return
    current=undefined
    const {owner,pointer,action}=gesture
    // OrbitControls also tracks the first touch for a possible pinch and
    // releases that capture itself. The shelf owns its own pointer.
    if(!gesture.orbit&&owner.hasPointerCapture(pointer))owner.releasePointerCapture(pointer)
    if(action) {
      if(owner!==canvas)suppress=owner
      action.finish(drop)
    } else if(drop)gesture.press.tap?.()
  }
  function cancel(){end(false)}
  function begin(e:PointerEvent, owner:HTMLElement, press?:Press) {
    if(!press||current)return
    current={owner,pointer:e.pointerId,x:e.clientX,y:e.clientY,press,alt:e.altKey,orbit:owner===canvas&&e.pointerType==='touch'}
    owner.setPointerCapture(e.pointerId)
    if(e.pointerType!=='touch'&&owner===canvas) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  }
  window.addEventListener('pointerdown',e=>{
    suppress=undefined
    if(current&&current.pointer!==e.pointerId)cancel()
  },true)
  canvas.addEventListener('pointerdown',e=>{
    if(e.isPrimary&&e.button===0)begin(e,canvas,pick(e))
  },true)
  shelf.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0||!(e.target instanceof Element))return
    if(e.pointerType==='touch'&&!e.target.closest('.build-grip'))return
    const button=e.target.closest<HTMLButtonElement>('button[data-model]')
    if(button)begin(e,button,fromShelf(button,e.pointerType==='touch'))
  })
  shelf.addEventListener('click',e=>{
    if(suppress&&e.detail&&suppress.contains(e.target as Node)){
      e.stopImmediatePropagation()
      e.preventDefault()
      suppress=undefined
    }
  },true)
  function move(e:PointerEvent) {
    const g=current
    if(!g||g.pointer!==e.pointerId)return
    if(e.type==='pointermove')e.stopPropagation()
    if(!g.action&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<(e.pointerType==='touch'?8:5))return
    if(g.action&&g.x===e.clientX&&g.y===e.clientY&&g.alt===e.altKey&&e.type==='pointerup')return
    g.action??=g.press.start()
    g.x=e.clientX;g.y=e.clientY;g.alt=e.altKey
    g.action.move(e)
  }
  function pointer(e:PointerEvent) {
    if(current?.pointer!==e.pointerId)return
    try {
      if(e.type==='pointermove'||e.type==='pointerup')move(e)
      if(e.type!=='pointermove')end(e.type==='pointerup')
    } catch(error) {
      cancel()
      failed(error)
    }
  }
  for(const type of ['pointermove','pointerup','pointercancel','lostpointercapture'] as const)
    window.addEventListener(type,pointer,true)
  window.addEventListener('blur',cancel)
  window.addEventListener('resize',cancel)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()})
  return {cancel,active:()=>!!current,dragging:()=>!!current?.action}
}
