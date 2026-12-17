import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { unzipSync } from 'three/addons/libs/fflate.module.js'
import { Box3, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { forEachVertex, part, readAsset } from '../scripts/asset-geometry.ts'
import { craftFiles, moduleIds, type ModuleId } from '../src/layout.ts'
import { correctTianzhouHullLighting } from '../src/visitor-materials.ts'

interface Document {
  scene?: number
  scenes: { nodes: number[] }[]
  nodes: {
    name?: string
    children?: number[]
    mesh?: number
    extensions?: { EXT_mesh_gpu_instancing?: { attributes: Record<string, number> } }
  }[]
  meshes: {
    primitives: { mode?: number; indices?: number; material: number; attributes: Record<string, number> }[]
  }[]
  accessors: { count: number }[]
  materials: { name: string; pbrMetallicRoughness?: { baseColorTexture?: { index: number; texCoord?: number } } }[]
  textures?: { source: number }[]
  images?: { uri?: string; bufferView?: number }[]
  bufferViews: { byteOffset?: number; byteLength: number }[]
}

const archive = readFileSync(new URL('../../免费学习素材/tianGong-sketchfab.zip', import.meta.url))
const files = unzipSync(archive, { filter: file => file.name.endsWith('.gltf') || file.name.endsWith('.png') })
const source: Document = JSON.parse(Buffer.from(files['scene.gltf']).toString('utf8'))
const expectedFlag = files['textures/flag.001_baseColor.png']
const publicAssets = new URL('../public/tiangong/', import.meta.url)
const stationModules: ModuleId[] = ['Tianhe', 'Wentian', 'Mengtian']

// Mesh order belongs to the pinned Sketchfab archive. The silver bracket at
// index 326 stands at Mengtian's outer end, despite following Tianzhou's group.
function sourceOwner(mesh: number): ModuleId {
  if (mesh <= 126 || mesh === 326) return 'Mengtian'
  if (mesh <= 275) return 'Wentian'
  if (mesh <= 325) return 'Tianzhou5'
  if (mesh <= 401) return 'Shenzhou14'
  if (mesh <= 476) return 'Shenzhou15'
  return 'Tianhe'
}

type Inventory = Map<string, number>
function tally(doc: Document, mesh: number, owner: ModuleId, instances: number, counts: Inventory) {
  for (const primitive of doc.meshes[mesh].primitives) {
    assert.equal(primitive.mode ?? 4, 4, 'Expected a triangle primitive')
    const stream = doc.accessors[primitive.indices ?? primitive.attributes.POSITION]
    const key = owner + '/' + doc.materials[primitive.material].name
    counts.set(key, (counts.get(key) ?? 0) + instances * stream.count / 3)
  }
}

function readGlb(file: string) {
  const bytes = readFileSync(new URL(file, publicAssets))
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF')
  const jsonEnd = 20 + bytes.readUInt32LE(12)
  const doc: Document = JSON.parse(bytes.toString('utf8', 20, jsonEnd))
  return { doc, binary: bytes.subarray(jsonEnd + 8) }
}

test('三舱三船逐材质保留原作的全部三角面及旗帜贴图', () => {
  assert.equal(createHash('sha256').update(archive).digest('hex'),
    '58363f779689bcf3ab9b8ea8c5be824dcc5235558f076a77a138e4149e5f3b7a')
  const reference: Inventory = new Map()
  for (const node of source.nodes) {
    if (node.mesh !== undefined) tally(source, node.mesh, sourceOwner(node.mesh), 1, reference)
  }
  assert.equal([...reference.values()].reduce((sum, count) => sum + count, 0), 4_425_408)

  const delivered: Inventory = new Map()
  const flags = new Set<string>()
  function inspect(file: string, vessel?: ModuleId) {
    const { doc, binary } = readGlb(file)
    for (const material of doc.materials) {
      assert.deepEqual(material, source.materials.find(original => original.name === material.name),
        'Changed original material in ' + file + ': ' + material.name)
    }
    function visit(index: number, owner?: ModuleId) {
      const node = doc.nodes[index]
      const cabin = stationModules.find(name => name === node.name)
      owner = cabin ?? owner
      if (node.mesh !== undefined) {
        assert.ok(owner, file + ' contains geometry outside a vessel')
        const transform = node.extensions?.EXT_mesh_gpu_instancing?.attributes
        const instances = transform ? doc.accessors[Object.values(transform)[0]].count : 1
        tally(doc, node.mesh, owner, instances, delivered)
        for (const primitive of doc.meshes[node.mesh].primitives) {
          const material = doc.materials[primitive.material]
          if (!/^flag(?:\.\d+)?$/.test(material.name)) continue
          const texture = material.pbrMetallicRoughness?.baseColorTexture
          assert.ok(texture, 'Missing decal texture for ' + material.name)
          const uv = primitive.attributes['TEXCOORD_' + (texture.texCoord ?? 0)]
          assert.equal(doc.accessors[uv]?.count, doc.accessors[primitive.attributes.POSITION].count)
          const image = doc.images?.[doc.textures![texture.index].source]
          assert.ok(image?.bufferView !== undefined, 'Missing embedded decal image')
          const view = doc.bufferViews[image.bufferView]
          const offset = view.byteOffset ?? 0
          assert.ok(binary.subarray(offset, offset + view.byteLength).equals(expectedFlag),
            'The decal must retain the original flag and agency artwork')
          flags.add(owner + '/' + material.name)
        }
      }
      for (const child of node.children ?? []) visit(child, owner)
    }
    for (const root of doc.scenes[doc.scene ?? 0].nodes) visit(root, vessel)
  }

  inspect('tiangong-t.glb')
  for (const [id, file] of Object.entries(craftFiles)) inspect('visitors/' + file, id as ModuleId)
  assert.deepEqual(delivered, reference)
  assert.deepEqual(flags, new Set(['Tianhe/flag', 'Mengtian/flag.001', 'Wentian/flag.002']))

  // Verify the compressed meshes actually used by the high quality viewer.
  delivered.clear()
  flags.clear()
  for (const id of moduleIds) inspect('detail/' + id + '.glb', id)
  assert.deepEqual(delivered, reference)
  assert.deepEqual(flags, new Set(['Tianhe/flag', 'Mengtian/flag.001', 'Wentian/flag.002']))
})

test('天舟五号只关闭两种船身材质的白色自发光，其余材质参数原样保留', async () => {
  const model=await readAsset('visitors/'+craftFiles.Tianzhou5)
  const materials=new Set<MeshStandardMaterial>()
  model.traverse(node=>{
    if(node instanceof Mesh)for(const m of Array.isArray(node.material)?node.material:[node.material])
      if(m instanceof MeshStandardMaterial)materials.add(m)
  })
  const before=[...materials].map(m=>[m,m.toJSON()] as const)
  const corrected=new Set<string>()
  correctTianzhouHullLighting(model)
  for(const [material,original] of before){
    if(material.name==='Material.003' || material.name==='Material'){
      assert.equal(original.emissive,0xffffff)
      assert.deepEqual(material.toJSON(),{...original,emissive:0})
      corrected.add(material.name)
    } else assert.deepEqual(material.toJSON(),original)
  }
  assert.deepEqual(corrected,new Set(['Material.003','Material']))
})

type Axis = 'x' | 'y' | 'z'
interface Gauge {
  vessel: ModuleId
  axis: Axis
  length: number
  diameter: number
  skin: string
  band: [number, number]
}

// Sample the painted skin at a cylindrical section of the real exported
// mesh. Whole-vessel widths also include antennas, handrails and arms.
// Axial bands run from the negative end to the positive end of each hull.
const gauges: Gauge[] = [
  { vessel: 'Tianhe', axis: 'y', length: 16.6, diameter: 4.2, skin: 'skin_outer', band: [.35, .4] },
  { vessel: 'Wentian', axis: 'x', length: 17.9, diameter: 4.2, skin: 'skin_outter.001', band: [.90, .95] },
  { vessel: 'Mengtian', axis: 'x', length: 17.88, diameter: 4.2, skin: 'skin_outter', band: [.2, .45] },
  { vessel: 'Shenzhou14', axis: 'z', length: 9, diameter: 2.8, skin: 'jet_port_silver', band: [.7, .89] },
  { vessel: 'Shenzhou15', axis: 'y', length: 9, diameter: 2.8, skin: 'jet_port_silver', band: [.7, .89] },
  { vessel: 'Tianzhou5', axis: 'y', length: 10.6, diameter: 3.35, skin: 'Material.003', band: [.55, .65] },
]

function closeTo(actual: number, target: number, label: string, tolerance = .001) {
  assert.ok(Math.abs(actual - target) <= tolerance, label + ': ' + actual + ' m, expected ' + target + ' m')
}

test('逐舱测量舱体长度、圆筒直径和独立翼展', async () => {
  const station = await readAsset('tiangong-t.glb')
  const axes: Axis[] = ['x', 'y', 'z']
  for (const { vessel, axis, length, diameter, skin, band } of gauges) {
    const shipFile = Object.hasOwn(craftFiles, vessel) ? craftFiles[vessel as keyof typeof craftFiles] : null
    const root = shipFile ? await readAsset('visitors/' + shipFile) : part(station, vessel)
    const frame = root.matrixWorld.clone().invert()
    const body = part(root, shipFile ? 'Part_body' : 'Part_' + vessel.toLowerCase())
    const hulls = vessel === 'Tianhe' ? [body, part(root, 'Part_hub')] : [body]
    const bounds = new Box3()
    for (const hull of hulls) forEachVertex(hull, frame, point => bounds.expandByPoint(point))
    closeTo(bounds.max[axis] - bounds.min[axis], length, vessel + ' length')

    const sample = new Box3()
    for (const hull of hulls) hull.traverse(node => {
      if (!(node instanceof Mesh) || node.material.name !== skin) return
      forEachVertex(node, frame, point => {
        const fraction = (point[axis] - bounds.min[axis]) / length
        if (fraction >= band[0] && fraction < band[1]) sample.expandByPoint(point)
      })
    })
    const section = sample.getSize(new Vector3())
    for (const cross of axes.filter(candidate => candidate !== axis)) {
      closeTo(section[cross], diameter, vessel + ' cylindrical diameter ' + cross)
    }

    if (vessel === 'Tianhe') continue // Original core wing span has no sourced target.
    const wings = part(root, shipFile ? 'Part_arrays' : 'Part_' + vessel.toLowerCase() + '_arrays')
    const wingBox = new Box3()
    forEachVertex(wings, frame, point => wingBox.expandByPoint(point))
    if (shipFile) {
      closeTo(wingBox.max.x - wingBox.min.x, vessel === 'Tianzhou5' ? 14.9 : 16.91, vessel + ' wing span')
    } else {
      // Each laboratory wing reaches 27 m from its own hinge. The physical
      // root bracket extends a few millimetres inboard of that centre plane.
      const middle = wingBox.getCenter(new Vector3()).y
      const halves = [new Box3(), new Box3()]
      forEachVertex(wings, frame, point => halves[Number(point.y > middle)].expandByPoint(point))
      for (const wing of halves) closeTo(wing.max.y - wing.min.y, 27, vessel + ' wing length', .01)
    }
  }
})
