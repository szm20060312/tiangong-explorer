import * as i18n from '../i18n/ui.ts'
import type {ModelId} from '../catalog.ts'
import type {LayoutV2} from '../workspace.ts'
import {attachmentOptions} from './attach.ts'

export function attachmentPanel(model: HTMLSelectElement) {
  const host = document.querySelector<HTMLSelectElement>('#build-attach-host')!
  const guest = document.querySelector<HTMLSelectElement>('#build-attach-guest')!
  const panel = document.querySelector<HTMLDetailsElement>('#build-attach')!
  const total = document.getElementById('build-free-count')!
  const hint = document.getElementById('build-attach-hint')!
  const action = document.querySelector<HTMLButtonElement>('#build-attach-preview')!
  function refresh(layout: LayoutV2, selected: string) {
    panel.hidden = !layout.instances.length
    if (panel.hidden) return
    const {hosts, guests} = attachmentOptions(layout, model.value as ModelId, selected)
    i18n.text(total, hosts.length + ' 个空闲口')
    host.replaceChildren(...hosts.map(p => i18n.option(p.name, p.key)))
    guest.replaceChildren(...guests.map(p => i18n.option(p.name, p.key)))
    guest.parentElement!.hidden = guests.length < 2
    host.parentElement!.hidden = !hosts.length
    action.disabled = !hosts.length
    i18n.text(hint, hosts.length ? '将上方型号直接接入所选接口。预览会检查占用、滚转角和接近路径。' :
      '已无空闲接口。可分离舱船、增设接口，或在上方独立添加。')
  }
  return {refresh, host, guest}
}
