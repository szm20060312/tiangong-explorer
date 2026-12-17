import * as i18n from '../i18n/ui.ts'
import type {Comparison, Difference} from '../physics/comparison.ts'
import {span} from './controls.ts'

export const metrics = ['distance','velocity','crossTrack','alongTrack','nadir'] as const
type Metric = typeof metrics[number]
const ns = 'http://www.w3.org/2000/svg'
const colors = {distance:'#79d1ff', velocity:'#79e7ca', crossTrack:'#ffbb91', alongTrack:'#79e7ca', nadir:'#9bc5ff'}

/** Select one display scale per series. Exports always retain the original SI values. */
export function series(samples: Difference[], key: Metric) {
  const values = samples.map(sample => sample[key])
  const peak = Math.max(...values.map(Math.abs))
  const scale = peak >= 1000 ? .001 : peak > 0 && peak < .001 ? 1e6 : peak > 0 && peak < 1 ? 1e3 : 1
  const unit = (scale === .001 ? 'km' : scale === 1e6 ? 'µm' : scale === 1e3 ? 'mm' : 'm') + (key === 'velocity' ? '/s' : '')
  const max = Math.max(0,...values), min = Math.min(0,...values)
  const step = 10 ** Math.floor(Math.log10((max - min || 1) * scale / 4))
  const tick = [1,2,2.5,5,10].map(n => n * step).find(t => t * 4 >= (max - min) * scale) ?? step * 10
  const low = Math.floor(min * scale / tick) * tick
  const high = Math.ceil(max * scale / tick) * tick || (min < 0 ? 0 : tick)
  return {values, peak, unit, scale, tick, low, high}
}

export function comparisonPlot(svg: SVGSVGElement, run: Comparison, metric: Metric, label: string) {
  const {values, peak, unit, scale, tick, low, high} = series(run.samples, metric)
  const left = 70, right = 461, top = 34, bottom = 184, color = colors[metric]
  const x = (i: number) => left + (right-left) * i/(values.length-1)
  const y = (v: number) => bottom - (bottom-top) * (v-low) / (high-low)
  const fmt = (v: number) => Number((v*scale).toPrecision(4)) + ' ' + unit
  const make = (tag: string, attrs: Record<string, string | number>, text?: string) => {
    const node = document.createElementNS(ns, tag)
    for (const [key,value] of Object.entries(attrs)) node.setAttribute(key, String(value))
    if (text !== undefined) i18n.text(node, text)
    svg.append(node)
    return node
  }
  svg.replaceChildren()
  i18n.attr(svg, 'aria-label', label + '，采样最大绝对值 ' + fmt(peak) + '，使用下方滑块逐点查看')
  make('text',{x:left-10,y:15,'text-anchor':'end'},unit)
  for (let i=0; i <= Math.round((high-low)/tick); i++) {
    const v = low + tick * i, yy = y(v)
    make('line',{x1:left,x2:right,y1:yy,y2:yy,stroke:Math.abs(v) < tick * 1e-5 ? '#5a718a' : '#273a50'})
    make('text',{x:left-10,y:yy+4,'text-anchor':'end'},String(+v.toPrecision(4)))
  }
  for (let i=0; i<=4; i++) {
    const xx = x(i*(values.length-1)/4)
    make('text',{x:xx,y:209,'text-anchor':i===4?'end':i===0?'start':'middle'},
      +(run.input.seconds/60*i/4).toFixed(1) + (i===4 ? ' min' : ''))
  }
  make('polyline',{points:values.map((v,i) => x(i).toFixed(2)+','+y(v*scale).toFixed(2)).join(' '),
    fill:'none',stroke:color,'stroke-width':2.5,'stroke-linejoin':'round'})
  const line = make('line',{y1:top,y2:bottom,stroke:color,'stroke-dasharray':'3 3'})
  const dot = make('circle',{r:4.5,fill:color,stroke:'#081320','stroke-width':1.5})
  return {
    peak:fmt(peak),
    last:fmt(values.at(-1)!),
    at(i:number) {
      line.setAttribute('x1', String(x(i)))
      line.setAttribute('x2', String(x(i)))
      dot.setAttribute('cx', String(x(i)))
      dot.setAttribute('cy', String(y(values[i]*scale)))
      return {time:span(run.samples[i].seconds), value:fmt(values[i])}
    },
    indexAt(clientX:number, clientY:number) {
      const matrix = svg.getScreenCTM()
      if (!matrix) return values.length-1
      const {x:xx} = new DOMPoint(clientX,clientY).matrixTransform(matrix.inverse())
      return Math.round(Math.max(0,Math.min(1,(xx-left)/(right-left)))*(values.length-1))
    },
  }
}
