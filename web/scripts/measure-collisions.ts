import { writeFile } from 'node:fs/promises'
import { Box3, Object3D, Vector3 } from 'three'
import { craftFiles, type ModuleId } from '../src/layout.ts'
import { forEachVertex, part, readAsset } from './asset-geometry.ts'

// Build module-local box proxies from the exported desktop meshes, offline.
// Slicing a hull along its axis follows its different sections. Wings are
// split at mid-span so that a gap at the mast never becomes a full-width box.
type DockLimit = {axis:'x'|'y'|'z', side:'min'|'max', plane:number}

function measure(module: Object3D, mesh: Object3D, count: number, axis?: 'x'|'y'|'z', limits: DockLimit[] = []) {
  const local = module.matrixWorld.clone().invert()
  const bounds = new Box3()
  forEachVertex(mesh, local, vertex => bounds.expandByPoint(vertex))
  if (bounds.isEmpty()) throw new Error('No vertices in ' + mesh.name)
  const size = bounds.getSize(new Vector3())
  const along = axis ?? (size.x >= size.y && size.x >= size.z ? 'x' : size.y >= size.z ? 'y' : 'z')
  const boxes = Array.from({length: count}, () => new Box3())
  forEachVertex(mesh, local, vertex => {
    const fraction = (vertex[along] - bounds.min[along]) / size[along]
    boxes[Math.min(count-1, Math.floor(fraction * count))].expandByPoint(vertex)
  })
  // Guide petals legitimately extend past a seated mating ring. Only the
  // capture hardware can enter the other port; overlapping hulls must block.
  for (const b of boxes) for (const {axis,side,plane} of limits) {
    if (side === 'min') b.min[axis] = Math.max(b.min[axis], plane)
    else b.max[axis] = Math.min(b.max[axis], plane)
  }
  return boxes.filter(b => !b.isEmpty()).map(b => {
    const centre = b.getCenter(new Vector3())
    const extent = b.getSize(new Vector3())
    // Leave the contact surfaces clear of one another on a correctly mated
    // pair; retain thickness on narrow panels and rails.
    const trimmed = extent.toArray().map(value => Math.max(.01, value - Math.min(.10, value * .04)))
    return [...centre.toArray(), ...trimmed].map(value => +value.toFixed(4))
  })
}

const station = await readAsset('tiangong-t.glb')
const boxes: Partial<Record<ModuleId, number[][]>> = {}
for (const id of ['Tianhe','Wentian','Mengtian'] as const) {
  const root = part(station, id)
  const stem = 'Part_' + id.toLowerCase()
  const hullDock: DockLimit = id === 'Tianhe'
    ? {axis:'y',side:'min',plane:part(root,'Port_Aft').position.y}
    : {axis:'x',side:id === 'Wentian' ? 'max' : 'min',plane:0}
  boxes[id] = [
    ...measure(root, part(root, stem), id === 'Tianhe' ? 12 : 36, id === 'Tianhe' ? 'y' : 'x',[hullDock]),
    ...measure(root, part(root, stem + '_arrays'), 2),
  ]
  if (id === 'Tianhe') boxes[id].push(...measure(root, part(root, 'Part_hub'), 6, 'z',[
    {axis:'x',side:'min',plane:part(root,'Port_WentianSide').position.x},
    {axis:'x',side:'max',plane:part(root,'Port_MengtianSide').position.x},
    {axis:'z',side:'max',plane:part(root,'Port_Nadir').position.z},
    {axis:'y',side:'max',plane:part(root,'Port_Forward').position.y},
  ]))
}
for (const id of Object.keys(craftFiles) as Array<keyof typeof craftFiles>) {
  const root = await readAsset('visitors/' + craftFiles[id])
  const axis = id === 'Shenzhou14' ? 'z' : 'y'
  boxes[id] = [
    ...measure(root, part(root, 'Part_body'), 9, axis,[
      {axis, side:id==='Tianzhou5'?'max':'min',plane:0},
    ]),
    ...measure(root, part(root, 'Part_arrays'), 2),
  ]
}
const rows = Object.entries(boxes).map(([name, entries]) =>
  '  "' + name + '": [\n' + entries.map(b => '    [' + b.join(', ') + ']').join(',\n') + '\n  ]'
)
await writeFile(new URL('../src/collision-bounds.json', import.meta.url), '{\n' + rows.join(',\n') + '\n}\n')
