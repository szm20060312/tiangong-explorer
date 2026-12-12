// Pre-render the lightweight, illustrative view from orbit. Interactive
// orbits still use the time-dependent Earth model in src/orbit.
import {chromium} from 'playwright'
import {writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'

const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined})
try{
  const page=await browser.newPage()
  await page.route('http://localhost/**',route=>{
    const path=new URL(route.request().url()).pathname.slice(1)
    if(!path)return route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'})
    if(!/^(?:three\.(?:core|module)\.js|hyg\.json|[28]k_earth_\w+\.jpg)$/.test(path))return route.abort()
    return route.fulfill({path:resolve(path.endsWith('.js')?'node_modules/three/build':'public/orbit',path)})
  })
  await page.goto('http://localhost/')
  page.on('console',m=>{if(m.type()==='error')console.error(m.text())})
  const data=await page.evaluate(async()=>{
    const T=await import('/three.module.js')
    const width=2560,height=1440
    const renderer=new T.WebGLRenderer({preserveDrawingBuffer:true,antialias:true})
    renderer.setSize(width,height)
    const scene=new T.Scene()
    const camera=new T.PerspectiveCamera(46,width/height,.03,30)
    const loader=new T.TextureLoader()
    const [earth,night,cloud]=await Promise.all(['8k_earth_daymap','8k_earth_nightmap','2k_earth_clouds'].map(async path=>{
      const a=await loader.loadAsync('/'+path+'.jpg')
      a.wrapS=T.RepeatWrapping
      a.anisotropy=8
      return a
    }))
    const stars=await (await fetch('/hyg.json')).json()
    const geometry=new T.BufferGeometry(),positions=[],magnitudes=[],colors=[]
    for(let i=0;i<stars.length;i+=4){
      const ra=stars[i]*Math.PI/12,d=stars[i+1]*Math.PI/180
      positions.push(Math.cos(d)*Math.cos(ra),Math.sin(d),-Math.cos(d)*Math.sin(ra))
      magnitudes.push(stars[i+2])
      colors.push(stars[i+3])
    }
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    geometry.setAttribute('magnitude',new T.Float32BufferAttribute(magnitudes,1))
    geometry.setAttribute('temp',new T.Float32BufferAttribute(colors,1))
    const points=new T.Points(geometry,new T.ShaderMaterial({
      vertexShader:`attribute float magnitude; attribute float temp; varying vec3 c; varying float flux;
        void main(){
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
          flux=clamp(pow(10.,-.12*(magnitude-2.)),.1,1.);
          gl_PointSize=5.+flux*8.;
          c=mix(vec3(.60,.80,1.),vec3(1.,.91,.76),clamp((temp+.02)/1.5,0.,1.));
        }`,
      fragmentShader:`varying vec3 c;varying float flux;
        void main(){
          float r=length(gl_PointCoord-.5);
          vec3 light=c*(exp(-110.*r*r)*1.7+exp(-18.*r*r)*.24)*flux;
          gl_FragColor=vec4(light,1.);
        }`,transparent:true,blending:T.AdditiveBlending,depthWrite:false}))
    points.rotation.set(-.25,1.2,-.63)
    scene.add(points)
    const center=new T.Vector3(.218,-.967,-.139).normalize().multiplyScalar(1.062)
    const axis=new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(.63,1.1,-.27)))
    const screen=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
      uniforms:{earth:{value:earth},night:{value:night},cloud:{value:cloud},center:{value:center},axis:{value:axis}},
      vertexShader:`varying vec2 plane;
      void main(){ plane=position.xy;gl_Position=vec4(position.xy,.9999,1.); }`,
      fragmentShader:`
      uniform sampler2D earth,night,cloud;
      uniform mat3 axis;
      uniform vec3 center;
      varying vec2 plane;
      float hash(vec2 p){
        vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
        p3+=dot(p3,p3.yzx+33.33);
        return fract((p3.x+p3.y)*p3.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p),u=fract(p);
        u=u*u*(3.-2.*u);
        return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);
      }
      float clouds(vec2 p){
        mat2 rot=mat2(1.61,-1.17,1.17,1.61);
        float v=0.,s=.55;
        for(int i=0;i<7;i++){v+=s*noise(p);p=rot*p;s*=.5;}
        return v;
      }
      void main(){
        vec3 ray=normalize(vec3(plane*vec2(.7546,.42447),-1.));
        float b=dot(ray,center);
        float dist=length(cross(ray,center));
        float h=(dist-1.)*6378.;
        float day=smoothstep(-.94,.9,plane.x);
        float dust=clouds(plane*vec2(3.,4.5)+3.);
        vec3 c=vec3(.012,.029,.065)+dust*vec3(.009,.017,.027);
        float stars=pow(hash(gl_FragCoord.xy+51.),2400.);
        c+=vec3(.28,.42,.59)*stars;
        c+=vec3(.015,.055,.13)*exp(-max(h,0.)/170.)*(day*.8+.2);
        if(b>0.){
          if(h>0.){
            c+=vec3(.085,.38,.95)*exp(-h/36.)*(day*.78+.22);
            c+=vec3(.78,.73,.42)*exp(-h/9.)*(day*.84+.16);
          }else{
            float t=b-sqrt(max(0.,1.-dist*dist));
            vec3 surface=normalize(ray*t-center);
            vec3 normal=axis*surface;
            vec2 uv=vec2(atan(normal.y,normal.x)*.15915494+.5,asin(normal.z)*.318309886+.5);
            float mu=max(0.,dot(surface,-ray));
            vec3 color=texture2D(earth,uv).rgb;
            vec3 cities=texture2D(night,uv).rgb;
            vec2 v=normal.xy*426.;
            float a=clouds(v*2.2+clouds(v)*2.);
            float f=texture2D(cloud,uv).r;
            float high=clouds(v*6.);
            f=smoothstep(.14,.91,f*.89+a*.69+high*.13-.27);
            float sun=smoothstep(-.145,.14,surface.x+.119);
            float detail=.60+.37*high+.29*a;
            vec3 cover=mix(color*vec3(.42,.68,1.),vec3(.87,.91,1.)*detail,f);
            vec3 terrain=mix(cities*vec3(1.3,1.,.64)*(.56-.36*f)+cover*vec3(.05,.11,.22),cover*vec3(.52,.67,.86),sun);
            vec3 scatter=vec3(.05,.31,.61)*exp(-mu*4.)+vec3(.52,.73,.95)*exp(-mu*13.);
            c=terrain*(1.-exp(-mu*9.))+scatter*(.28+.78*sun);
            c+=vec3(.5,.73,.96)*exp(-mu*40.)*(.18+sun);
            c*=.64+.36*smoothstep(-1.,-.65,plane.y);
            c+=vec3(.007,.016,.035);
          }
        }
        gl_FragColor=vec4(c,1.);
        gl_FragDepth=h<0.&&b>0.?.24:1.;
      }`,depthTest:true,depthWrite:true}))
    screen.frustumCulled=false;screen.renderOrder=-1;scene.add(screen)
    renderer.render(scene,camera)
    return renderer.domElement.toDataURL('image/webp',.91).split(',')[1]
  })
  const out=Buffer.from(data,'base64')
  console.log('overview.webp',out.length)
  await writeFile('public/orbit/overview.webp',out)
}finally{await browser.close()}
