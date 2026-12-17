import * as i18n from '../i18n/ui.ts'
import * as T from 'three'
import {DEG,earthFrame,earthRadius,ephemeris,geodetic,period,referenceOrbit,sunlight,type OrbitSample} from './earth.ts'
import {planet} from './planet.ts'
import panel from './panel.html?raw'
import './styles.css'

export type SkyFeed={
  sample:()=>OrbitSample
  predict:(seconds:number)=>OrbitSample
  caption:string
}
export function environment(renderer:T.WebGLRenderer,scene:T.Scene,sun:T.DirectionalLight,ambient:T.HemisphereLight,
  invalidate:()=>void){
  const el=(name:string)=>document.getElementById('sky-'+name)!
  const check=(name:string)=>el(name) as HTMLInputElement
  const viewport=document.querySelector('#viewport')!
  i18n.mount(viewport, panel)
  const ui=document.getElementById('orbit-panel')!,map=el('map') as HTMLCanvasElement,brush=map.getContext('2d')!
  const camera=el('camera') as HTMLSelectElement
  const initial=sun.position.clone(),oldLight=sun.intensity,oldAmbient=ambient.intensity
  const oldBackground=scene.background
  const stamps=new Map<string,HTMLElement>()
  for(const title of ['高度','速度','周期','轨道倾角','星下点纬度','星下点经度','直射光照']){
    const term=document.createElement('dt'),value=document.createElement('dd')
    i18n.text(term, title);stamps.set(title,value);el('data').append(term,value)
  }
  let utc=Date.UTC(2026,10,25,3,56)/1000,playing=false
  let feed:SkyFeed|undefined,world:Awaited<ReturnType<typeof planet>>|undefined
  let loading=false,last=-Infinity,lastMap=-Infinity,frame:OrbitSample=referenceOrbit(utc)
  const globeImage=new Image()
  globeImage.onload=()=>{lastMap=-Infinity;invalidate()}
  let requested=false,wasFar=false
  const windowMap=new T.WebGLRenderTarget(512,512)
  windowMap.texture.colorSpace=T.SRGBColorSpace
  const size=new T.Vector2()
  const windowMaterial=new T.ShaderMaterial({
    uniforms:{tex:{value:windowMap.texture},size:{value:size}},
    vertexShader:'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'uniform vec2 size; uniform sampler2D tex;void main(){gl_FragColor=texture2D(tex,gl_FragCoord.xy/size);\n#include <colorspace_fragment>\n}',
    side:T.DoubleSide
  })
  const discs=new WeakMap<T.Object3D,T.Group>()
  const active=()=>!!world&&check('enabled').checked
  const message=(s:string)=>{i18n.text(el('message'), s);el('retry').hidden=!s}
  function refresh(){lastMap=last=-Infinity;invalidate()}
  const session=()=>feed?.sample()??referenceOrbit(utc)
  function stop(){playing=false;i18n.text(el('play'), '运行')}
  function reset(){
    stop()
    document.querySelector('main')!.classList.remove('space-view')
    el('flat').hidden=false
    renderer.shadowMap.enabled=false
    sun.castShadow=false
    sun.target.position.setScalar(0)
    sun.position.copy(initial);sun.intensity=oldLight;ambient.intensity=oldAmbient
    ambient.position.set(0,1,0);scene.background=oldBackground
    world?.level(false);camera.value='station'
    viewport.classList.remove('orbital-view')
    refresh()
  }
  async function enable(){
    if(!check('enabled').checked){el('settings').hidden=true;reset();return}
    if(loading)return
    if(!world){
      loading=true;i18n.text(el('message'), '正在载入地表、云层和夜景…')
      try{
        world=await planet(renderer,invalidate,message)
        globeImage.src=import.meta.env.BASE_URL+'orbit/2k_earth_daymap.jpg'
        message('')
      }catch{message('环境资源加载失败，保留轻量背景。');return}
      finally{loading=false}
    }
    el('settings').hidden=!active()
    if(!active())return
    document.querySelector('main')!.classList.add('space-view')
    el('flat').hidden=true
    scene.background=null
    sun.shadow.mapSize.setScalar(matchMedia('(pointer:coarse)').matches?1024:2048)
    Object.assign(sun.shadow.camera,{left:-54,right:54,top:54,bottom:-54,near:.5,far:245})
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.normalBias=.024
    sun.shadow.bias=-.00006
    if(!requested){scene.add(sun.target);requested=true}
    renderer.shadowMap.type=T.PCFShadowMap
    refresh()
  }
  function mapTrack(sample:OrbitSample,seconds:number){
    if(!world)return
    const points:T.Vector3[]=[],colors:T.Color[]=[]
    const t0=check('past').checked?-1:0,t1=check('future').checked?1:0
    brush.fillStyle='#071524';brush.fillRect(0,0,720,360)
    if(globeImage.naturalWidth){brush.globalAlpha=.6;brush.drawImage(globeImage,0,0,720,360);brush.globalAlpha=1}
    brush.lineWidth=1;brush.strokeStyle='#a0cbe355'
    for(let k=0;k<720;k+=60){brush.beginPath();brush.moveTo(k,0);brush.lineTo(k,360);brush.stroke()}
    for(let k=0;k<360;k+=60){brush.beginPath();brush.moveTo(0,k);brush.lineTo(720,k);brush.stroke()}
    let prevX=Infinity,prevY=0
    const segments=150
    for(let i=t0*segments;i<=t1*segments;i++){
      const offset=i*seconds/segments
      const s=feed?.predict(offset)??referenceOrbit(sample.utc+offset)
      const shadow=sunlight(s.r,ephemeris(s.utc).sun)<.5
      const color=shadow?'#b39dff':i<0?'#f9cb80':'#5cecff'
      points.push(s.r.clone());colors.push(new T.Color(color))
      const {lon,lat}=geodetic(s.r,s.utc)
      const x=(lon+180)*2,y=(90-lat)*2
      if(Math.abs(x-prevX)<360){
        brush.strokeStyle=color;brush.lineWidth=3;brush.beginPath();brush.moveTo(prevX,prevY);brush.lineTo(x,y);brush.stroke()
      }
      prevX=x;prevY=y
    }
    const {lon,lat}=geodetic(sample.r,sample.utc)
    brush.fillStyle='white';brush.beginPath();brush.arc(360+lon*2,180-lat*2,7,0,Math.PI*2);brush.fill()
    world.orbit(points,colors)
  }
  function advance(dt:number,now:number){
    if(!active()||!world)return
    if(wasFar!==far()||viewport.classList.contains('orbital-view')!==far()){
      wasFar=far()
      viewport.classList.toggle('orbital-view',wasFar)
    }
    if(!feed&&playing&&!document.hidden)utc+=dt*Number(check('rate').value)
    frame=session()
    if(frame.utc!==last||now-lastMap>1000&&!ui.hidden){
      const {r,v,utc:epoch,orientation}=frame
      const solar=ephemeris(epoch).sun,light=sunlight(r,solar),axes=earthFrame(epoch)
      world.update(epoch,solar,axes.itrfToGcrf,r,check('earth').checked,check('stars').checked,check('air').checked)
      const inv=orientation.clone().invert()
      const dir=solar.sub(r).normalize().applyQuaternion(inv)
      sun.target.position.set(0,9,0)
      sun.position.copy(sun.target.position).addScaledVector(dir,115)
      sun.intensity=oldLight*light
      ambient.position.copy(r).normalize().negate().applyQuaternion(inv)
      ambient.intensity=.24+light*.9
      const shadow=check('shadow').checked&&light>0
      renderer.shadowMap.enabled=shadow;sun.castShadow=shadow
      if(shadow)scene.traverseVisible(obj=>{if(obj instanceof T.Mesh&&!obj.material.transparent)obj.castShadow=obj.receiveShadow=true})
      if((!ui.hidden||camera.value!=='station')&&now-lastMap>600){
        const p=period(r,v),location=geodetic(r,epoch)
        const values=[(location.height/1000).toFixed(2)+' km',(v.length()/1000).toFixed(4)+' km/s',
          isFinite(p)?(p/60).toFixed(2)+' 分':'非闭合',
          (r.clone().cross(v).angleTo(new T.Vector3(0,0,1))/DEG).toFixed(3)+'°',
          location.lat.toFixed(3)+'°',location.lon.toFixed(3)+'°',light<=.0001?'地影':(light*100).toFixed(1)+'%']
        let i=0
        for(const node of stamps.values())i18n.text(node, values[i++])
        i18n.text(el('time'), new Date(epoch*1000).toISOString().slice(0,19).replace('T',' ')+' UTC')
        i18n.text(el('accuracy'), (feed?.caption??'示例圆轨道 · 390 km / 41.5°，不代表实时在轨位置')+
          ' · '+axes.quality+'。橙色为过去，青色为未来，紫色为地影。')
        if(Number.isFinite(p)&&p<172800)mapTrack(frame,p)
        lastMap=now
      }
      last=epoch
      invalidate()
    }
  }
  function far(){return active()&&camera.value!=='station'}
  function draw(view:T.PerspectiveCamera|T.OrthographicCamera){
    if(!active()||!world)return false
    const globe=far()
    world.track.visible=globe
    const aspect=renderer.domElement.clientWidth/Math.max(1,renderer.domElement.clientHeight)
    const high=(document.getElementById('quality') as HTMLSelectElement).value
    world.level(!globe&&(high==='high'||high==='auto'&&!matchMedia('(pointer:coarse)').matches))
    if(globe){
      const sunward=ephemeris(frame.utc).sun.normalize()
      const zenith=frame.r.clone().normalize()
      const dot=zenith.dot(sunward)
      const along=T.MathUtils.clamp(.48+.55*dot,-.09,.64)
      const side=zenith.addScaledVector(sunward,-dot)
      if(side.lengthSq()<1e-8)side.copy(frame.v)
      const direction=camera.value==='plane'?frame.r.clone().cross(frame.v).normalize():
        side.setLength(Math.sqrt(1-along*along)).addScaledVector(sunward,along)
      const canvas=renderer.domElement
      const panelEdge=ui.getBoundingClientRect(),area=canvas.getBoundingClientRect()
      const offset=!ui.hidden&&panelEdge.left<area.left+60&&panelEdge.top<area.top+60&&panelEdge.right<area.right-150?
        Math.max(0,(panelEdge.right-area.left)/area.width):0
      const eye=direction.multiplyScalar(3.6*earthRadius/Math.min(1,aspect*(1-offset)))
      const matrix=new T.Matrix4().lookAt(eye,new T.Vector3(),new T.Vector3(0,0,1))
      world.draw(eye,new T.Quaternion().setFromRotationMatrix(matrix),aspect,42,offset)
    }else{
      const eye=view.position.clone().applyQuaternion(frame.orientation).add(frame.r)
      world.draw(eye,frame.orientation.clone().multiply(view.quaternion),aspect,view instanceof T.PerspectiveCamera?view.fov:42)
      renderer.autoClear=false
      try{renderer.clearDepth();renderer.render(scene,view)}finally{renderer.autoClear=true}
    }
    return true
  }
  function throughWindow(room:T.Object3D,model:string,basis:T.Matrix4,view:T.PerspectiveCamera){
    let windows=discs.get(room)
    if(windows)windows.visible=active()
    if(!active()||!world||!['Tianhe','Wentian','Mengzhou'].includes(model))return
    if(!windows){
      windows=new T.Group()
      const positions=model==='Tianhe'?[[-1.5,.12,-3.72],[-1.132,.22,-6.19]]:
        model==='Mengzhou'?[[-1.264,.22,-1.76],[1.264,.22,-1.76]]:[9.5,10.5,11.5].map(s=>[-1.366,.43,-s])
      for(const pos of positions){
        const disc=new T.Mesh(new T.CircleGeometry(model==='Tianhe' ? .18 : model==='Mengzhou' ? .28 : .145,40),windowMaterial)
        disc.position.fromArray(pos);disc.rotation.y=Math.PI/2
        windows.add(disc)
      }
      room.add(windows);discs.set(room,windows)
    }
    world.track.visible=false
    renderer.getDrawingBufferSize(size)
    const scale=Math.min(1,1024/Math.max(size.x,size.y))
    windowMap.setSize(Math.floor(size.x*scale),Math.floor(size.y*scale))
    const rotation=frame.orientation.clone().multiply(new T.Quaternion().setFromRotationMatrix(basis)).multiply(view.quaternion)
    const old=renderer.getRenderTarget()
    const tone=renderer.toneMapping
    renderer.setRenderTarget(windowMap)
    try{renderer.toneMapping=T.NoToneMapping;world.draw(frame.r,rotation,view.aspect,view.fov)}
    finally{renderer.setRenderTarget(old);renderer.toneMapping=tone}
  }
  function follow(){camera.value='station';refresh()}
  el('close').onclick=()=>{ui.hidden=true;refresh()}
  el('retry').onclick=()=>{message('');world?.retry();void enable()}
  check('enabled').onchange=()=>void enable()
  check('backdrop').onchange=()=>{
    document.querySelector('main')!.classList.toggle('plain-view',!check('backdrop').checked)
    refresh()
  }
  for(const id of ['earth','air','stars','shadow','past','future','camera'])el(id).onchange=refresh
  check('epoch').value=new Date(utc*1000).toISOString().slice(0,19)
  check('epoch').onchange=()=>{
    const date=Date.parse(check('epoch').value+'Z')/1000
    if(Number.isFinite(date)&&date>=0&&date<4102444800){utc=date;refresh()}
    else check('epoch').value=new Date(utc*1000).toISOString().slice(0,19)
  }
  el('step').onclick=()=>{stop();utc++;refresh()}
  el('play').onclick=()=>{playing=!playing;i18n.text(el('play'), playing?'暂停':'运行');refresh()}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
  document.getElementById('camera-home')!.addEventListener('click',follow)
  return {draw,far,throughWindow,advance,follow,active,
    toggle(){ui.hidden=!ui.hidden;refresh()},
    showGlobe(){camera.value='globe';refresh()},
    open(){ui.hidden=false;refresh()},
    close(){ui.hidden=true;follow()},
    disable(){check('enabled').checked=false;void enable()},
    setFeed(value?:SkyFeed){feed=value;stop();el('clock').hidden=!!value;refresh()},
    async activate(){check('enabled').checked=true;await enable()}}
}
