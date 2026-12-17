import * as i18n from '../i18n/ui.ts'
import {homePorts, names, owner, portNames, type CraftId, type Layout} from '../layout.ts'

export function visitorState(layout: Layout, craft: CraftId, pending: boolean) {
  if (pending) return {label:'取消载入', title:'取消载入' + names[craft], pressed:true}
  if (!layout.present.includes(craft)) {
    const label = portNames[homePorts[craft]]
    return {label, title:'对接到天和' + label, pressed:false}
  }
  const link = layout.links.find(l => owner(l.guest) === craft || owner(l.host) === craft)
  if (!link) return {label:'游离中', title:'收起游离的' + names[craft], pressed:true}
  const other = owner(link.host) === craft ? link.guest : link.host
  const port = portNames[other]
  const label = owner(other)==='Tianhe' ? port : names[owner(other)]
  return {label, title:'已连接' + names[owner(other)] + '的' + port + '，点击撤离', pressed:true}
}

export function updateVisitorButton(button: HTMLButtonElement, layout: Layout, pending: boolean, locked: boolean) {
  const state = visitorState(layout, button.dataset.craft as CraftId, pending)
  button.setAttribute('aria-pressed',String(state.pressed))
  button.setAttribute('aria-busy',String(pending))
  i18n.attr(button, 'aria-description', state.title)
  i18n.attr(button, 'title', state.title)
  i18n.attr(button.querySelector('small')!, 'data-port', state.label)
  button.disabled = locked && !pending
}
