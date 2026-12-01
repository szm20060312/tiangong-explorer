import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { InstancedMesh, Matrix4, Mesh, Object3D, Texture, Vector3 } from 'three'

// Measurements use the same normalized accessors, scene hierarchy and
// instancing as the viewer, without decoding the embedded images in Node.
export async function readAsset(file: string) {
  const bytes = await readFile(new URL('../public/tiangong/' + file, import.meta.url))
  const loader = new GLTFLoader()
  loader.register(() => ({name: 'GeometryTestTextures', loadTexture: async () => new Texture()}))
  const {scene} = await loader.parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ''
  )
  scene.updateMatrixWorld(true)
  return scene
}

export function part(root: Object3D, name: string) {
  const result = root.getObjectByName(name)
  if (!result) throw new Error('Missing asset node ' + name)
  return result
}

export function forEachVertex(root: Object3D, frame: Matrix4, visit: (point: Vector3) => void) {
  const point = new Vector3()
  const instance = new Matrix4()
  root.traverse(object => {
    if (!(object instanceof Mesh)) return
    const position = object.geometry.getAttribute('position')
    const local = frame.clone().multiply(object.matrixWorld)
    const count = object instanceof InstancedMesh ? object.count : 1
    for (let i = 0; i < count; i++) {
      const transform = local.clone()
      if (object instanceof InstancedMesh) {
        object.getMatrixAt(i, instance)
        transform.multiply(instance)
      }
      for (let vertex = 0; vertex < position.count; vertex++) {
        visit(point.fromBufferAttribute(position, vertex).applyMatrix4(transform))
      }
    }
  })
}
