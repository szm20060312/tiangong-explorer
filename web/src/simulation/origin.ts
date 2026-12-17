import {snapshots, type Layout} from '../layout.ts'
import {fromV1, type LayoutV2, type SaveFile} from '../workspace.ts'

export type SimulationOrigin =
  | {kind: 'history'; index: number}
  | {kind: 'preview' | 'direct'; name: string; layout: LayoutV2}

export function previewOrigin(source: Layout): SimulationOrigin {
  const name = source.presetId ? snapshots[source.presetId].title.replace(' · 主舱段', '构型') : '自由拼装'
  return {kind: 'preview', name, layout: fromV1(source)}
}

export function planOrigin(file: SaveFile): SimulationOrigin {
  return {kind: 'direct', name: file.name, layout: structuredClone(file.layout)}
}

export function initialChoices(source: SimulationOrigin | undefined, files: SaveFile[]) {
  const options: string[][] = []
  if (source && source.kind !== 'history') {
    const label = source.kind === 'preview' ? '当前全景' : '当前方案'
    options.push([source.kind, label + ' · ' + source.name])
  }
  options.push(['standard', '标准空间站 · T 字构型'], ['history', '历史节点'], ['blank', '空白工程场景'])
  files.forEach((file, i) => options.push([String(i), '方案 · ' + file.name]))
  return {options, selected: source?.kind ?? 'standard'}
}
