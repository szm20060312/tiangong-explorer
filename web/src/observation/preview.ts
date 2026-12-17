import {isCraft, names, snapshots, type CraftId, type Frames, type Layout, type PresetId} from '../layout.ts'
import {overviewStatus} from '../interface.ts'
import type {transitionPlayer} from '../player.ts'
import {planCraftChange, type CraftChange} from '../transition.ts'
import {updateVisitorButton} from './visitors.ts'

type PreviewContext = {
  player: ReturnType<typeof transitionPlayer>
  frames: Frames
  basePresets: Partial<Record<PresetId,{date:string}>>
  current(): Layout
  locked(): boolean
  inside(): boolean
  loadCraft(id: CraftId): Promise<void>
  apply(change: CraftChange): void
  select(id: CraftId): void
}

/** Loading a visitor is independent of the transition queue. One cancellation
 * token per craft prevents stale downloads from undoing later intent. */
export function previewControls(ctx: PreviewContext) {
  const {player, frames, basePresets} = ctx
  const presets = document.querySelectorAll<HTMLButtonElement>('button[data-preset]')
  const visitors = document.querySelectorAll<HTMLButtonElement>('button[data-craft]')
  const history = document.querySelector<HTMLSelectElement>('#history-layout')!
  const pending = new Map<CraftId,symbol>()
  let latest: CraftId | null = null, selectionVersion = 0, error = ''

  function caption(layout: Layout) {
    if (pending.size) return (error ? error + '。' : '') + '正在载入来访飞船… ' +
      Array.from(pending.keys(), id => names[id]).join('、')
    if (error) return error
    const id = layout.presetId
    if (id) return (basePresets[id]?.date ?? snapshots[id].date) + ' · ' + snapshots[id].title
    const count = layout.present.filter(isCraft).length
    return count ? '自由拼装 · ' + count + ' 艘来访飞船' : '自由拼装'
  }
  function sync(showStatus = true) {
    const layout = ctx.current(), id = layout.presetId, locked = ctx.locked()
    history.value = !locked && (id === 'beforeArrival' || id === 'afterArrival') ? id : ''
    for (const button of visitors)
      updateVisitorButton(button, layout, pending.has(button.dataset.craft as CraftId), locked)
    for (const button of presets) button.setAttribute('aria-pressed',String(button.dataset.preset === id))
    if (showStatus) overviewStatus(caption(layout))
  }
  function changed() {
    if (!ctx.locked()) {
      error = ''
      player.hideNotice()
    }
    sync()
  }
  function commit(change: CraftChange) {
    ctx.apply(change)
    if (latest && change.after.present.includes(latest) && !ctx.inside()) {
      ctx.select(latest)
      latest = null
    }
  }
  async function toggle(craft: CraftId, button: HTMLButtonElement) {
    player.hideNotice()
    error = ''
    if (pending.delete(craft)) {
      if (latest === craft) latest = null
      sync()
      return
    }
    const visible = !ctx.current().present.includes(craft)
    const token = Symbol(craft), selectedAtClick = selectionVersion
    if (visible) {
      pending.set(craft,token)
      latest = ctx.inside() ? null : craft
      sync()
      try { await ctx.loadCraft(craft) }
      catch {
        if (pending.get(craft) !== token) return
        pending.delete(craft)
        if (latest === craft) latest = null
        error = names[craft] + '加载失败，可再点船名重试'
        sync()
        return
      }
      if (pending.get(craft) !== token) return
      pending.delete(craft)
    }
    try {
      // Plan from the last queued destination so a skip retains all arrivals.
      const change = planCraftChange(player.destination(),craft,visible,frames)
      if (ctx.inside() || !change.step && !player.busy()) commit(change)
      else player.request(change,button,selectedAtClick !== selectionVersion)
    } catch (cause) {
      if (latest === craft) latest = null
      error = names[craft] + (visible ? '未接入。' : '未撤离。') +
        (cause instanceof Error ? cause.message : '请再点船名重试')
    }
    sync()
  }
  function cancel() {
    pending.clear()
    latest = null
    error = ''
  }
  function request(id: PresetId, source: HTMLElement) {
    cancel()
    sync(false)
    player.request(id,source)
  }
  for (const button of presets) {
    button.disabled = false
    button.onclick = () => request(button.dataset.preset as PresetId,button)
  }
  for (const button of visitors) {
    button.disabled = false
    button.onclick = () => void toggle(button.dataset.craft as CraftId,button)
  }
  history.disabled = false
  history.onchange = () => request(history.value.replace('stamp-','') as PresetId,history)
  return {
    changed, commit, sync, cancel,
    cancelSelection() { latest = null; selectionVersion++ },
    ready() {
      if (!pending.size) return true
      overviewStatus('请等待飞船载入完成，或再次点击船名取消载入。')
      return false
    },
  }
}
