import * as i18n from '../i18n/ui.ts'
import type {SimulationState, WorkerReply, WorkerRequest} from '../physics/contracts.ts'
import type {Frames} from '../layout.ts'
import {comparisonCSV, referenceSample, type ReferenceSample, type Comparison} from '../physics/comparison.ts'
import {structure} from '../physics/mechanics.ts'
import {download} from '../physics/records.ts'
import {utc} from './controls.ts'
import {comparisonPlot, metrics} from './comparison-plot.ts'
import template from './experiment.html?raw'
import './experiment.css'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById('lab-' + id) as T
const field = (id: string) => el<HTMLInputElement>(id)
const btn = (id: string) => el<HTMLButtonElement>(id)
const toggles = ['j2','drag','thirdBody','radiation'] as const
type Reply = Extract<WorkerReply, {type:'comparison'}>

function readings(id: string, rows: [string,string][]) {
  el(id).replaceChildren(...rows.flatMap(([name,value]) => {
    const term = document.createElement('dt'), detail = document.createElement('dd')
    i18n.text(term, name)
    i18n.text(detail, value)
    return [term,detail]
  }))
}

export function experiment(transmit: (m: WorkerRequest) => void, frames: Frames) {
  i18n.mount(document.body, template)
  const dialog = document.querySelector<HTMLDialogElement>('#lab')!
  const graph = document.querySelector<SVGSVGElement>('#lab-plot')!
  const metric = el<HTMLSelectElement>('metric'), time = el<HTMLSelectElement>('time')
  const cursor = field('cursor')
  let request = 0, seed: ReferenceSample, result: Comparison | undefined
  let plot: ReturnType<typeof comparisonPlot> | undefined

  function status(text: string, busy = false) {
    i18n.text(el('status'), text)
    el('result').hidden = !result
    btn('run').disabled = busy
    el('form').setAttribute('aria-busy',String(busy))
  }
  function reset() {
    ++request
    result = undefined
    plot = undefined
    status('条件已改变。点击“计算差异”更新曲线和采样数据。')
  }
  function sample() {
    if (!plot) return
    const point = plot.at(cursor.valueAsNumber)
    i18n.text(el('instant'), 'T+' + point.time)
    i18n.text(el('reading'), point.value)
    i18n.attr(cursor, 'aria-valuetext', point.time + '，' + point.value)
  }
  function render() {
    if (!result) return
    const key = metrics.find(k => k === metric.value) ?? 'distance'
    plot = comparisonPlot(graph, result, key, i18n.source(metric.selectedOptions[0]))
    readings('stats', [['末端差异',plot.last],['最大绝对值',plot.peak]])
    sample()
  }
  function calculate() {
    reset()
    status('正在计算两条轨道…', true)
    const seconds = time.value === 'period' ? seed.period : Number(time.value)
    const forces = {j2:field('j2').checked, drag:field('drag').checked,
      thirdBody:field('thirdBody').checked, radiation:field('radiation').checked}
    transmit({type:'comparison', request, input:{...seed, seconds, forces}})
  }
  function receive(reply: Reply) {
    if (reply.request !== request || !dialog.open) return
    if ('error' in reply) { status(reply.error); return }
    result = reply.result
    cursor.max = String(result.samples.length-1)
    cursor.value = cursor.max
    const active = toggles.filter(key => result!.input.forces[key])
    status((active.length ? '已启用 ' + active.length + ' 项摄动' : '无摄动 · 数值一致性检查') +
      ' · ' + result.samples.length + ' 个采样点')
    render()
    if (dialog.open && matchMedia('(max-width:760px)').matches && document.activeElement === btn('run'))
      el('status').scrollIntoView({block:'start'})
  }
  function open(s: SimulationState) {
    seed = referenceSample(s, structure(s.layout, frames))
    const {initial, surface, period} = seed
    i18n.text(el('summary'), seed.name + ' 所在组合 · 快照 ' + utc(initial.utc).replace('T',' ') +
      ' UTC。实验独立计算，任务保持暂停。')
    const option = time.options[1]
    option.disabled = !Number.isFinite(period) || period > 21600
    i18n.text(option, option.disabled ? '周期超出 6 小时范围' : '一个二体周期 · ' + (period/60).toFixed(2) + ' min')
    if (option.disabled && time.value === 'period') time.value = '600'
    readings('input', [
      ['初始位置 · m',initial.position.map(v => v.toFixed(3)).join(' / ')],
      ['初始速度 · m/s',initial.velocity.map(v => v.toFixed(5)).join(' / ')],
      ['质量 · kg',surface.mass.toFixed(2)],
      ['阻力系数',surface.cd.toFixed(4)],
      ['迎风 / 受光投影 · m²',surface.area.toFixed(2) + ' / ' + surface.pressureArea.toFixed(2)],
    ])
    el<HTMLDetailsElement>('evidence').open = false
    dialog.showModal()
    dialog.querySelector('.lab-scroll')!.scrollTop = 0
    calculate()
  }
  el('form').onchange = reset
  el('form').onsubmit = e => { e.preventDefault(); calculate() }
  for (const id of ['none','all']) btn(id).onclick = () => {
    for (const key of toggles) field(key).checked = id === 'all'
    reset()
  }
  cursor.oninput = sample
  metric.onchange = render
  graph.onclick = e => {
    if (!plot) return
    cursor.value = String(plot.indexAt(e.clientX, e.clientY))
    sample()
  }
  btn('close').onclick = () => dialog.close()
  dialog.onclose = () => { if (!dialog.open) reset() }
  btn('json').onclick = () => { if (result) download(i18n.t('天宫-轨道对照实验'), result) }
  btn('csv').onclick = () => { if (result) download(i18n.t('天宫-轨道对照采样'), comparisonCSV(result), 'csv') }
  return {open, receive, close:() => dialog.close(), fail() {
    if (dialog.open) { reset(); status('计算中断，请返回任务并恢复检查点。') }
  }}
}
