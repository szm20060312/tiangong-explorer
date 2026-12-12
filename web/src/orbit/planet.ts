import * as T from 'three'
import {earthRadius,polarRadius,DEG,TAU,day} from './earth.ts'

const vertex=`
varying vec2 tex;
varying vec3 surface;
varying vec3 n;
void main(){
  tex=uv;
  vec4 p=modelMatrix*vec4(position,1.);
  surface=p.xyz;
  n=normalize(mat3(modelMatrix)*normal);
  gl_Position=projectionMatrix*viewMatrix*p;
}`
const fragment=`
uniform sampler2D albedo;
uniform sampler2D city;
uniform sampler2D clouds;
uniform vec3 sun;
uniform float drift;
uniform float air;
varying vec2 tex;
varying vec3 surface;
varying vec3 n;
void main(){
  vec3 N=normalize(n);
  vec3 V=normalize(cameraPosition-surface);
  float s=dot(N,sun);
  float daylight=smoothstep(-.114,.055,s);
  vec3 land=texture2D(albedo,tex).rgb;
  vec3 lights=texture2D(city,tex).rgb;
  float sea=smoothstep(.01,.10,land.b-land.r)*smoothstep(.0,.06,land.b-land.g);
  float glare=pow(max(dot(reflect(-sun,N),V),0.),96.)*sea;
  float c=texture2D(clouds,vec2(fract(tex.x+drift),tex.y)).r;
  vec3 cloud=mix(land,vec3(.97,.979,1.),c*.85);
  float edge=pow(1.-clamp(dot(V,N),0.,1.),3.);
  vec3 color=cloud*(.015+daylight*(.09+max(s,0.)*.97))+
    vec3(1.,.91,.70)*glare*(1.-c)*daylight+
    lights*(1.-daylight)*(1.-.7*c);
  color+=air*edge*(.05+.9*daylight)*vec3(.15,.42,.87);
  gl_FragColor=vec4(color,1.);
  #include <colorspace_fragment>
}`
const atmosphere=`
uniform vec3 sun;
varying vec3 surface;
varying vec3 n;
void main(){
  vec3 N=normalize(n),V=normalize(cameraPosition-surface);
  float s=dot(sun,N);
  float h=clamp(-dot(N,V)*5.,0.,1.);
  vec3 blue=vec3(.14,.47,1.);
  vec3 sunset=vec3(1.,.22,.047);
  vec3 tint=mix(blue,sunset,exp(-abs(s)*14.));
  gl_FragColor=vec4(tint,smoothstep(0.,1.,h)*(.07+.85*smoothstep(-.24,.42,s)));
  #include <colorspace_fragment>
}`

const folder=import.meta.env.BASE_URL+'orbit/'
export async function planet(renderer:T.WebGLRenderer,dirty:()=>void,notice:(msg:string)=>void){
  const scene=new T.Scene(),cam=new T.PerspectiveCamera(42,1,.00005,90)
  scene.background=new T.Color(0x00030a)
  const loader=new T.TextureLoader()
  const map=async(path:string,srgb=true)=>{
    const tile=await loader.loadAsync(folder+path+'.jpg')
    tile.wrapS=T.RepeatWrapping
    tile.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy())
    if(srgb)tile.colorSpace=T.SRGBColorSpace
    return tile
  }
  const [daymap,night,cloud]=await Promise.all([map('2k_earth_daymap'),map('2k_earth_nightmap'),map('2k_earth_clouds',false)])
  const earth=new T.Group()
  const uniforms={albedo:{value:daymap},city:{value:night},clouds:{value:cloud},sun:{value:new T.Vector3()},
    drift:{value:0},air:{value:1}}
  const geometry=new T.SphereGeometry(1,192,128)
  const shell=new T.Mesh(geometry,new T.ShaderMaterial({uniforms,vertexShader:vertex,fragmentShader:fragment}))
  shell.scale.y=polarRadius/earthRadius
  const glow=new T.Mesh(geometry,new T.ShaderMaterial({uniforms,vertexShader:vertex,fragmentShader:atmosphere,
    side:T.BackSide,transparent:true,depthWrite:false,blending:T.AdditiveBlending}))
  glow.scale.copy(shell.scale).multiplyScalar(1+95000/earthRadius)
  earth.add(shell,glow)
  earth.rotation.x=Math.PI/2
  scene.add(earth)
  const sky=new T.Group()
  scene.add(sky)
  const solarDisc=new T.Mesh(new T.SphereGeometry(.21,24,16),new T.MeshBasicMaterial({color:0xfff7d0}))
  scene.add(solarDisc)
  async function loadStars(){
    const res=await fetch(folder+'hyg.json')
    if(!res.ok)throw Error('无法加载恒星目录')
    const catalog:number[]=await res.json()
    const positions:number[]=[],colors:number[]=[],sizes:number[]=[]
    for(let k=0;k<catalog.length;k+=4){
      const ra=catalog[k]*TAU/24,d=catalog[k+1]*DEG,m=catalog[k+2],bv=catalog[k+3]
      positions.push(60*Math.cos(d)*Math.cos(ra),60*Math.cos(d)*Math.sin(ra),60*Math.sin(d))
      const color=new T.Color(0xa8c8ff).lerp(new T.Color(0xfff7e5),T.MathUtils.clamp((bv+.3)/.9,0,1))
        .lerp(new T.Color(0xff975e),T.MathUtils.clamp((bv-.6)/1.4,0,1))
      color.multiplyScalar(Math.min(1.15,Math.pow(10,-.18*(m-1))))
      colors.push(...color.toArray());sizes.push(T.MathUtils.clamp(3.6-.52*m,1,5.5))
    }
    const stars=new T.BufferGeometry()
    stars.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    stars.setAttribute('tint',new T.Float32BufferAttribute(colors,3))
    stars.setAttribute('size',new T.Float32BufferAttribute(sizes,1))
    sky.add(new T.Points(stars,new T.ShaderMaterial({
      vertexShader:'attribute float size;attribute vec3 tint;varying vec3 c;void main(){c=tint;gl_PointSize=size;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:'varying vec3 c;void main(){float r=distance(gl_PointCoord,vec2(.5));if(r>.5)discard;gl_FragColor=vec4(c*(1.-r*r*3.),1.);\n#include <colorspace_fragment>\n}'
    })))
    dirty()
  }
  void loadStars().catch(()=>notice('星表暂时不可用，地球视图仍可使用'))
  let high:(typeof daymap)[]|undefined,loading=false,failed=false,latest=false
  function level(near:boolean){
    latest=near&&renderer.capabilities.maxTextureSize>=8192
    if(latest&&!high&&!loading&&!failed){
      loading=true
      void Promise.allSettled([map('8k_earth_daymap'),map('8k_earth_nightmap')]).then(results=>{
        loading=false
        if(results[0].status==='fulfilled'&&results[1].status==='fulfilled')high=[results[0].value,results[1].value]
        else{
          for(const t of results)if(t.status==='fulfilled')t.value.dispose()
          failed=true;notice('8K 纹理不可用，保留 2K 地球')
        }
        level(latest);dirty()
      })
    }
    uniforms.albedo.value=latest&&high?high[0]:daymap
    uniforms.city.value=latest&&high?high[1]:night
    if(!latest&&high){high.forEach(t=>t.dispose());high=undefined}
  }
  const frame=new T.Group()
  scene.add(frame)
  const current=new T.Mesh(new T.SphereGeometry(.022,16,12),new T.MeshBasicMaterial({color:0xffffff}))
  frame.add(current)
  function orbit(points:T.Vector3[],colors:T.Color[]){
    for(const object of [...frame.children])if(object instanceof T.Line){
      object.geometry.dispose();object.material.dispose();object.removeFromParent()
    }
    const path=new T.BufferGeometry().setFromPoints(points.map(p=>p.clone().divideScalar(earthRadius)))
    path.setAttribute('color',new T.Float32BufferAttribute(colors.flatMap(c=>c.toArray()),3))
    const track=new T.Line(path,new T.LineBasicMaterial({vertexColors:true}))
    frame.add(track)
  }
  function draw(eye:T.Vector3,rotation:T.Quaternion,aspect:number,fov:number,offset=0){
    cam.position.copy(eye).divideScalar(earthRadius);cam.quaternion.copy(rotation)
    cam.aspect=aspect;cam.fov=fov;cam.updateProjectionMatrix()
    if(offset){
      cam.projectionMatrix.elements[8]-=offset
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
    }
    sky.position.copy(cam.position)
    solarDisc.position.copy(cam.position).addScaledVector(uniforms.sun.value,45)
    renderer.render(scene,cam)
  }
  function update(utc:number,sun:T.Vector3,itrf:T.Matrix4,position:T.Vector3,visible:boolean,stars:boolean,air:boolean){
    uniforms.drift.value=(utc/day*.016)%1
    uniforms.air.value=Number(air)
    uniforms.sun.value.copy(sun).normalize()
    earth.quaternion.setFromRotationMatrix(itrf).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),Math.PI/2))
    current.position.copy(position).divideScalar(earthRadius)
    earth.visible=visible;sky.visible=stars;glow.visible=air
  }
  return {update,draw,level,orbit,track:frame,retry(){failed=false;level(latest)},farCamera:cam}
}
