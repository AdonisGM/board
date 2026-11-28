import { t } from './i18n'
import { hasCommand, runCommand, SHORTCUTS } from './commands'
import { MENUS, type MenuDef } from './menus'
import { formatShortcut } from './shortcut'
import { createDivider } from './widgets'

const CHECK_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'

export function createMenubar(onOpenChange: (open: boolean) => void): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'ui-menubar-wrap'

  const nav = document.createElement('nav')
  nav.className = 'ui-menubar'
  nav.setAttribute('role', 'menubar')
  nav.setAttribute('aria-label', t.menubar)
  wrap.append(nav)

  const triggers: HTMLButtonElement[] = []
  let openIndex = -1
  let menuEl: HTMLElement | null = null

  MENUS.forEach((menu, i) => {
    if (i > 0) nav.append(createDivider())
    const trigger = document.createElement('button')
    trigger.type = 'button'
    trigger.id = `ui-menu-trigger-${menu.id}`
    trigger.className = 'ui-menubar-item'
    trigger.tabIndex = i === 0 ? 0 : -1
    trigger.textContent = t.menu[menu.id]
    trigger.setAttribute('role', 'menuitem')
    trigger.setAttribute('aria-haspopup', 'menu')
    trigger.setAttribute('aria-expanded', 'false')
    trigger.addEventListener('click', () => (openIndex === i ? close() : open(i)))
    trigger.addEventListener('pointerenter', () => {
      if (openIndex !== -1 && openIndex !== i) open(i)
    })
    trigger.addEventListener('keydown', (e) => onTriggerKey(e, i))
    triggers.push(trigger)
    nav.append(trigger)
  })

  function items(): HTMLElement[] {
    return menuEl ? [...menuEl.querySelectorAll<HTMLElement>('.ui-menu-item')] : []
  }

  function setRoving(i: number) {
    triggers.forEach((trigger, j) => (trigger.tabIndex = j === i ? 0 : -1))
  }

  function open(i: number, focus: 'first' | 'last' | null = null) {
    const wasOpen = openIndex !== -1
    teardown()
    openIndex = i
    setRoving(i)
    const trigger = triggers[i]
    trigger.setAttribute('aria-expanded', 'true')
    menuEl = renderMenu(MENUS[i], trigger)
    wrap.append(menuEl)
    document.addEventListener('pointerdown', onOutside, true)
    if (!wasOpen) onOpenChange(true)
    if (focus) {
      const list = items()
      list[focus === 'first' ? 0 : list.length - 1]?.focus()
    }
  }

  function teardown() {
    if (openIndex === -1) return
    triggers[openIndex].setAttribute('aria-expanded', 'false')
    menuEl?.remove()
    menuEl = null
    openIndex = -1
    document.removeEventListener('pointerdown', onOutside, true)
  }

  function close() {
    if (openIndex === -1) return
    teardown()
    onOpenChange(false)
  }

  function onOutside(e: PointerEvent) {
    if (!wrap.contains(e.target as Node)) close()
  }

  function step(from: number, delta: number, length: number) {
    return (from + delta + length) % length
  }

  function onTriggerKey(e: KeyboardEvent, i: number) {
    switch (e.key) {
      case 'ArrowDown':
        open(i, 'first')
        break
      case 'ArrowUp':
        open(i, 'last')
        break
      case 'ArrowRight':
      case 'ArrowLeft': {
        const next = step(i, e.key === 'ArrowRight' ? 1 : -1, triggers.length)
        setRoving(next)
        triggers[next].focus()
        if (openIndex !== -1) open(next)
        break
      }
      case 'Escape':
        close()
        break
      default:
        return
    }
    e.preventDefault()
  }

  function onMenuKey(e: KeyboardEvent) {
    const list = items()
    const current = list.indexOf(document.activeElement as HTMLElement)
    switch (e.key) {
      case 'ArrowDown':
        list[step(current, 1, list.length)]?.focus()
        break
      case 'ArrowUp':
        list[current === -1 ? list.length - 1 : step(current, -1, list.length)]?.focus()
        break
      case 'Home':
        list[0]?.focus()
        break
      case 'End':
        list[list.length - 1]?.focus()
        break
      case 'ArrowRight':
      case 'ArrowLeft': {
        const next = step(openIndex, e.key === 'ArrowRight' ? 1 : -1, triggers.length)
        triggers[next].focus()
        open(next, 'first')
        break
      }
      case 'Escape': {
        const trigger = triggers[openIndex]
        close()
        trigger.focus()
        break
      }
      case 'Tab':
        close()
        return
      default:
        return
    }
    e.preventDefault()
  }

  function renderMenu(menu: MenuDef, trigger: HTMLElement): HTMLElement {
    const el = document.createElement('div')
    el.className = 'ui-menu'
    el.tabIndex = -1
    el.setAttribute('role', 'menu')
    el.setAttribute('aria-labelledby', trigger.id)
    el.style.left = `${trigger.offsetLeft - 5}px`

    const hasChecks = menu.items.some((entry) => entry !== 'separator' && entry.checked !== undefined)
    if (hasChecks) el.classList.add('ui-menu--checks')

    for (const entry of menu.items) {
      if (entry === 'separator') {
        const sep = document.createElement('div')
        sep.className = 'ui-menu-sep'
        sep.setAttribute('role', 'separator')
        el.append(sep)
        continue
      }
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'ui-menu-item'
      item.tabIndex = -1
      item.dataset.command = entry.command
      const checked = typeof entry.checked === 'function' ? entry.checked() : entry.checked
      if (checked === undefined) {
        item.setAttribute('role', 'menuitem')
      } else {
        item.setAttribute('role', 'menuitemcheckbox')
        item.setAttribute('aria-checked', String(checked))
      }
      if (hasChecks) {
        const check = document.createElement('span')
        check.className = 'ui-menu-check'
        if (checked) check.innerHTML = CHECK_ICON
        item.append(check)
      }
      const label = document.createElement('span')
      label.className = 'ui-menu-label'
      label.textContent = t.commands[entry.command]
      item.append(label)
      // Commands not built yet show greyed out, marked as coming.
      const ready = hasCommand(entry.command)
      if (!ready) {
        item.setAttribute('aria-disabled', 'true')
        const soon = document.createElement('span')
        soon.className = 'ui-menu-shortcut'
        soon.textContent = t.soon
        item.append(soon)
      }
      const keys = ready ? SHORTCUTS[entry.command] : undefined
      if (keys) {
        const shortcut = document.createElement('span')
        shortcut.className = 'ui-menu-shortcut'
        shortcut.textContent = formatShortcut(keys)
        item.append(shortcut)
      }
      item.addEventListener('pointermove', () => {
        if (document.activeElement !== item) item.focus({ preventScroll: true })
      })
      item.addEventListener('click', () => {
        if (!hasCommand(entry.command)) return
        close()
        runCommand(entry.command)
      })
      el.append(item)
    }

    // Leaving the menu clears the highlight, like a native menu.
    el.addEventListener('pointerleave', () => el.focus({ preventScroll: true }))
    el.addEventListener('keydown', onMenuKey)
    return el
  }

  return wrap
}

