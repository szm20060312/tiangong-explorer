import * as i18n from './i18n/ui.ts'
import type { WebGLRenderer } from 'three'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'

/** Local, opt-in measurement; opening the regular viewer never records a session. */
export function setupBenchmark(renderer:WebGLRenderer, controls:OrbitControls) {
  if (!new URLSearchParams(location.search).has('benchmark')) return
  const footer=document.querySelector('footer')!
  const button=document.createElement('button')
  i18n.text(button, '测量本机帧时（3 × 30 秒）')
  const result=document.createElement('output')
  result.setAttribute('aria-live','polite')
  const download=document.createElement('a')
  i18n.text(download, '下载测试记录')
  download.download='tiangong-performance.json'
  download.hidden=true
  const hardware=document.createElement('input')
  i18n.attr(hardware, 'placeholder', '设备型号')
  i18n.attr(hardware, 'aria-label', '设备型号')
  const conditions=document.createElement('details')
  const summary=document.createElement('summary')
  i18n.text(summary, '测试条件')
  conditions.append(summary)
  const fields=Object.entries({
    refreshHz:'刷新率（Hz）',power:'电源模式',network:'网络与限速',cache:'缓存状态',revision:'版本号'
  }).map(([key,title])=>{
    const field=document.createElement('input')
    i18n.attr(field, 'placeholder', title)
    i18n.attr(field, 'aria-label', title)
    field.name=key
    if(key==='revision')field.value=new URL(import.meta.url).pathname.split('/').pop()??''
    conditions.append(field)
    return field
  })
  const resourceButton=document.createElement('button')
  i18n.text(resourceButton, '记录资源计数')
  const resourceOutput=document.createElement('output')
  resourceOutput.id='resource-count'
  resourceButton.onclick=()=>{
    const {geometries,textures}=renderer.info.memory
    resourceOutput.value=JSON.stringify({geometries,textures})
  }
  const diagnostics=document.createElement('div')
  diagnostics.className='toolbar'
  diagnostics.id='benchmark'
  diagnostics.append(hardware,conditions,button,resourceButton,resourceOutput,result,download)
  footer.append(diagnostics)
  button.onclick=async()=>{
    button.disabled=true
    conditions.open=false
    download.hidden=true
    if(download.href) URL.revokeObjectURL(download.href)
    const camera=controls.object
    const pos=camera.position.clone(), rotation=camera.quaternion.clone()
    const oldAuto=controls.autoRotate, oldSpeed=controls.autoRotateSpeed
    controls.autoRotate=true
    controls.autoRotateSpeed=2
    const gl=renderer.getContext()
    const debug=gl.getExtension('WEBGL_debug_renderer_info')
    const runs=[]
    let interrupted=false
    function visibility() { if(document.hidden) interrupted=true }
    document.addEventListener('visibilitychange',visibility)
    try {
      for(let round=1;round<=3;round++) {
        i18n.text(result, '第 '+round+' / 3 轮，保持页面在前台')
        const times:number[]=[]
        const start=performance.now()
        let last=start
        while(last-start<30000) {
          const now=await new Promise<number>(resolve=>requestAnimationFrame(resolve))
          if(interrupted) throw new Error('页面进入后台，请重新测试')
          if(now>last) times.push(now-last)
          last=now
        }
        times.sort((a,b)=>a-b)
        runs.push({frames:times.length,p95Ms:times[Math.ceil(times.length*.95)-1],
          draws:renderer.info.render.calls,triangles:renderer.info.render.triangles,
          geometries:renderer.info.memory.geometries,textures:renderer.info.memory.textures})
      }
      const firstFrameMs=performance.getEntriesByName('station-first-frame')[0]?.startTime
      const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming
      const assets=(performance.getEntriesByType('resource') as PerformanceResourceTiming[])
        .filter(entry=>entry.name.startsWith(location.origin+'/'))
        .map(entry=>({path:new URL(entry.name).pathname.replace(new URL('.',location.href).pathname,'/'),transferBytes:entry.transferSize,
          decodedBytes:entry.decodedBodySize,durationMs:entry.duration,startMs:entry.startTime}))
      const startupBytes=navigation.transferSize+assets.filter(entry=>entry.startMs<=firstFrameMs)
        .reduce((sum,entry)=>sum+entry.transferBytes,0)
      const report={schemaVersion:2,date:new Date().toISOString(),device:hardware.value.trim()||null,browser:navigator.userAgent,
        conditions:Object.fromEntries(fields.map(input=>[input.name,input.value.trim()||null])),
        assets,startupBytes,orientation:innerWidth>=innerHeight?'landscape':'portrait',
        quality:document.querySelector<HTMLSelectElement>('#quality')?.value??'high',
        gpu:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):null,
        width:renderer.domElement.clientWidth,height:renderer.domElement.clientHeight,
        pixelRatio:renderer.getPixelRatio(),firstFrameMs,
        detailReadyMs:performance.getEntriesByName('station-detail-ready')[0]?.startTime??null,runs}
      download.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}))
      download.hidden=false
      i18n.text(result, 'P95 帧时 '+runs.map(r=>r.p95Ms.toFixed(1)).join(' / ')+' ms')
    } catch(error) { i18n.text(result, String(error)) }
    finally {
      document.removeEventListener('visibilitychange',visibility)
      controls.autoRotate=oldAuto; controls.autoRotateSpeed=oldSpeed
      camera.position.copy(pos);camera.quaternion.copy(rotation);controls.update()
      button.disabled=false
    }
  }
}
