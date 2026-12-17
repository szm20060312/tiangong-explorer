import * as i18n from '../i18n/ui.ts'
import {Vector3, type PerspectiveCamera} from 'three'
import type {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import type {exteriorCamera} from '../exterior-camera.ts'
import {drawIcons} from '../interface.ts'
import {properties} from '../physics/properties.ts'
import {isCraft, names, type Frames, type Layout, type ModuleId} from '../layout.ts'
import {modelProfile, targetScale} from './metrics.ts'
import markup from './panel.html?raw'
import './styles.css'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const axes = [new Vector3(1,0,0), new Vector3(0,1,0), new Vector3(0,0,1)]
const directions: Record<string, Vector3 | undefined> = {
  zenith: new Vector3(0,0,-1), nadir: new Vector3(0,0,1), side: new Vector3(1,0,0),
}

export function observation(camera: PerspectiveCamera, controls: OrbitControls,
  navigation: ReturnType<typeof exteriorCamera>, frames: Frames, resize: () => void) {
  const viewport = el('viewport'), canvas = el<HTMLCanvasElement>('view')
  const main = document.querySelector('main')!
  i18n.mount(viewport, markup)
  const tools = el('observer-tools'), data = el('observation-data'), leave = el('leave-clean')
  const open = el<HTMLButtonElement>('data-open'), angle = el('angle-open'), options = el('angle-options')
  const menu = el<HTMLSelectElement>('module-select'), picker = el<HTMLSelectElement>('data-module')
  const summary = el('subject-summary'), scale = el('model-scale')
  const scaleLine = scale.querySelector('div')!, scaleText = scale.querySelector('span')!
  for (const root of [tools, data, leave]) drawIcons(root)
  const arms = [...tools.querySelectorAll('g[data-axis]')].map((g, i) => ({
    point: axes[i].clone(), axis: axes[i], line: g.querySelector('line')!, label: g.querySelector('text')!,
  }))
  let layout: Layout, selected: ModuleId | null = null
  const available = () => main.dataset.mode === 'home' && !main.matches('.inside,.playing')
    && !viewport.classList.contains('orbital-view') && el('assembly').hidden
    && (document.getElementById('orbit-panel')?.hidden ?? true)
  function profile() {
    const info = modelProfile(layout, frames, selected)
    const fragment = document.createDocumentFragment()
    const metric = (label: string, value: string) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd')
      i18n.text(dt, label)
      i18n.text(dd, value)
      fragment.append(dt, dd)
    }
    const length = info.length
    if (length) metric(length.grade === 'A' ? '公开长度' : '估算长度', length.value + ' m')
    else {
      metric('舱船 / 独立组合', layout.present.length + ' / ' + info.groups)
      metric('包围尺寸 · X / Y / Z', info.dimensions.map(x => x.toFixed(1)).join(' × ') + ' m')
    }
    metric('估算质量', (info.kg / 1000).toFixed(2) + ' t')
    metric('太阳翼展开面积约', info.area.toFixed(0) + ' m²')
    metric('空闲接口 / 总数', info.free + ' / ' + info.ports.length)
    el('data-figures').replaceChildren(fragment)
    i18n.text(el('data-method'), (selected ? '' : '尺寸按场景坐标轴的碰撞包围盒计算，含太阳翼及游离舱船。') +
      '质量为干质量加初始推进剂，未计任务消耗品。太阳翼面积按完全展开估算。')
    const link = el<HTMLAnchorElement>('data-source')
    link.hidden = length?.grade !== 'A'
    if (length?.grade === 'A') link.href = length.source
    else link.removeAttribute('href')
    i18n.text(el('data-frame').querySelector('span')!, selected ? '聚焦' : '整站')
    el('data-ports').replaceChildren(...info.ports.map(port => {
      const li = document.createElement('li'), state = document.createElement('span')
      i18n.text(state, port.connected || '空闲')
      if (!port.connected) state.className = 'port-free'
      li.append(i18n.part(port.label), state)
      return li
    }))
    data.querySelector('.profile-content')!.scrollTop = 0
  }
  function showData(show: boolean, focus = false) {
    data.hidden = !show
    open.setAttribute('aria-expanded', String(show))
    if (show) {
      showAngles(false)
      profile()
      picker.focus({preventScroll:true})
    } else if (focus) open.focus({preventScroll:true})
  }
  function showAngles(show: boolean, focus = false) {
    options.hidden = !show
    angle.setAttribute('aria-expanded', String(show))
    if (show) {
      showData(false)
      options.querySelector('button')!.focus({preventScroll:true})
    } else if (focus) angle.focus({preventScroll:true})
  }
  function clean(enabled: boolean) {
    if (enabled) {
      showAngles(false)
      showData(false)
      if (!el('camera-pad').hidden) el('camera-move').click()
    }
    main.classList.toggle('observing', enabled)
    leave.hidden = !enabled
    canvas.focus({preventScroll:true})
  }
  function close() {
    if (!options.hidden) showAngles(false)
    if (!data.hidden) showData(false)
    if (!leave.hidden) clean(false)
  }
  function select(source: Layout, id: ModuleId | null) {
    const changed = layout !== source
    if (!changed && selected === id) return
    layout = source
    selected = id
    if (changed) {
      picker.replaceChildren(i18n.option('全部舱船', ''), ...layout.present.map(key => i18n.option(names[key], key)))
    }
    picker.value = selected ?? ''
    const vessels = layout.present.filter(isCraft).length
    const length = selected && !isCraft(selected) ? '  ·  舱长 ' + properties(selected).length + ' m' : ''
    i18n.text(summary, selected ? names[selected] + length : (layout.present.length - vessels) + ' 个舱段  ·  ' +
      (vessels ? vessels + ' 艘飞船  ·  ' : '') + layout.links.length + ' 处连接')
    summary.hidden = false
    open.disabled = false
    i18n.text(open.querySelector('span')!, selected ? '舱船数据' : '构型数据')
    if (!data.hidden) profile()
  }
  picker.onchange = () => {
    menu.value = picker.value
    menu.dispatchEvent(new Event('change', {bubbles:true}))
  }
  open.onclick = () => showData(!!data.hidden)
  el('data-close').onclick = () => showData(false, true)
  el('data-frame').onclick = () => {
    showData(false)
    resize()
    navigation.frame(selected)
    canvas.focus({preventScroll:true})
  }
  angle.onclick = () => showAngles(!!options.hidden)
  for (const button of tools.querySelectorAll<HTMLButtonElement>('[data-angle]')) {
    button.onclick = () => {
      showAngles(false)
      navigation.frame(null, directions[button.dataset.angle!])
      canvas.focus({preventScroll:true})
    }
  }
  el('clean-view').onclick = () => clean(true)
  leave.onclick = () => clean(false)
  for (const id of ['tools', 'orbit-open', 'camera-move']) el(id).addEventListener('click', close)
  document.addEventListener('pointerdown', e => {
    if (!options.hidden && !tools.contains(e.target as Node)) showAngles(false)
  })
  tools.addEventListener('focusout', e => {
    if (!options.hidden && e.relatedTarget && !tools.contains(e.relatedTarget as Node)) showAngles(false)
  })
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey ||
      document.querySelector('dialog[open]') || !available()) return
    if (e.key === 'Escape') {
      if (!leave.hidden) clean(false)
      else if (!options.hidden) showAngles(false, true)
      else if (!data.hidden) showData(false, true)
      return
    }
    if (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable]')) return
    if (e.code === 'KeyV' && !e.repeat) clean(!!leave.hidden)
    if (e.target !== canvas) return
    if (e.code === 'KeyF' && selected) navigation.frame(selected)
    if (e.key === 'Home') { e.preventDefault(); navigation.frame(null) }
    const direction = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(e.key)
    if (direction !== -1) {
      e.preventDefault()
      const radians = (direction % 2 ? -1 : 1) * Math.PI / (e.shiftKey ? 12 : 36)
      if (direction < 2) controls.rotateLeft(radians)
      else controls.rotateUp(radians)
      controls.update()
    }
  })
  function draw() {
    if (main.dataset.mode !== 'home' || !leave.hidden || viewport.classList.contains('orbital-view')) return
    for (const {point, axis, line, label} of arms) {
      point.copy(axis).transformDirection(camera.matrixWorldInverse)
      const x = point.x * 27, y = -point.y * 27
      line.setAttribute('x2', x.toFixed(2))
      line.setAttribute('y2', y.toFixed(2))
      // The axis aimed straight at the viewer projects to the origin.
      label.setAttribute('x', (x * 1.32).toFixed(2))
      label.setAttribute('y', (y * 1.32).toFixed(2))
      label.style.visibility = x*x + y*y < 95 ? 'hidden' : ''
    }
    const bar = targetScale(camera.position.distanceTo(controls.target), camera.getEffectiveFOV(), canvas.clientHeight)
    if (bar) {
      scaleLine.style.width = bar.pixels.toFixed(2) + 'px'
      const label = bar.metres < 1 ? +(bar.metres * 100).toPrecision(2) + ' cm' : +bar.metres.toPrecision(2) + ' m'
      if (i18n.source(scaleText) !== label) i18n.text(scaleText, label)
    }
  }
  return {select, close, draw}
}
