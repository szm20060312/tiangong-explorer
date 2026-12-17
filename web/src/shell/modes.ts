import * as i18n from '../i18n/ui.ts'
/** Only a committed workspace may change the visible tools and accessibility state. */
export type WorkspaceMode = 'home' | 'history' | 'build' | 'simulation'

export function workspaceModes() {
  const main = document.querySelector('main')!
  const quality = document.getElementById('quality-tools')!
  const buttons = {
    home: document.querySelector<HTMLButtonElement>('#panorama-mode')!,
    history: document.querySelector<HTMLButtonElement>('#history-mode')!,
    build: document.querySelector<HTMLButtonElement>('#build-mode')!,
    simulation: document.querySelector<HTMLButtonElement>('#sim-mode-open')!,
  }
  const hosts: Record<WorkspaceMode, string> = {
    home: '.scene-meta',
    history: '#time-bar .time-options',
    build: '#build-bar',
    simulation: '#sim-bar',
  }
  // History, construction and simulation install their toolbars on first use.
  function activate(mode: WorkspaceMode) {
    const host = document.querySelector<HTMLElement>(hosts[mode])!
    if (quality.parentElement !== host) host.append(quality)
    main.dataset.mode = mode
    for (const [name, button] of Object.entries(buttons)) {
      const current = mode === name
      button.setAttribute('aria-pressed', String(current))
      i18n.attr(button, 'title', current && mode !== 'home' ? '返回全景' : i18n.source(button)!.trim())
    }
    i18n.attr(buttons.home, 'title', mode === 'home' ? '回到整站' : '返回全景')
  }
  activate('home')
  return {buttons, activate}
}

/** A late import or model load cannot steal focus after newer navigation. */
export function navigationRequests() {
  let revision = 0
  return {
    begin() {
      const token = ++revision
      return () => revision === token
    },
    cancel() { revision++ },
  }
}
