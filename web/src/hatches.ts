import * as i18n from './i18n/ui.ts'
import { Matrix4, Object3D, Vector3 } from 'three'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { owner, type Frames, type ModuleId, type Port } from './layout'

export function installHatches(
  groups: Record<ModuleId, Object3D>,
  frames: Frames,
  controls: OrbitControls,
  onInspect: (active: boolean) => void,
  resetView: () => void,
) {
  const camera = controls.object
  const notice = document.querySelector<HTMLOutputElement>('#operation')!
  const overview = document.querySelector<HTMLButtonElement>('#overview')!
  const ownPort = document.querySelector<HTMLSelectElement>('#own-port')!
  const savedEye = new Vector3()
  const savedTarget = new Vector3()
  let inspected: Port | null = null

  function clear() {
    inspected = null
    overview.hidden = true
    onInspect(false)
  }

  document.querySelector<HTMLButtonElement>('#inspect')!.onclick = () => {
    const port = ownPort.value as Port
    if (!frames[port]) {
      i18n.text(notice, '请先选择要查看的对接口')
      return
    }
    if (overview.hidden) {
      savedEye.copy(camera.position)
      savedTarget.copy(controls.target)
    }
    overview.hidden = false
    inspected = port
    onInspect(true)
    const module = groups[owner(port)]
    module.updateWorldMatrix(true, false)
    const frame = new Matrix4().multiplyMatrices(module.matrixWorld, frames[port])
    controls.target.setFromMatrixPosition(frame)
    const eye = new Vector3(2.8, 1.45, 4.1).transformDirection(frame).multiplyScalar(5.2)
    camera.position.copy(controls.target).add(eye)
    controls.update()
    i18n.text(notice, '已定位原作对接环。分离并移开舱段后可观察两个端面')
  }
  overview.onclick = () => {
    camera.position.copy(savedEye)
    controls.target.copy(savedTarget)
    controls.update()
    clear()
  }
  return {
    clear,
    finish() { if(inspected){clear();resetView()} },
    updateLayout() {
      if (inspected && !groups[owner(inspected)].visible) {
        clear()
        resetView()
      }
    },
  }
}
