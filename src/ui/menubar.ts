import { t } from './i18n'
import { hasCommand, runCommand, SHORTCUTS } from './commands'
import { MENUS, type MenuCommand, type MenuDef, type MenuEntry, type SubmenuEntry } from './menus'
import { formatShortcut } from './shortcut'
import { createDivider } from './widgets'

const CHEVRON_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5l4.5 4.5L6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'

const isCommand = (entry: MenuEntry): entry is MenuCommand => entry !== 'separator' && 'command' in entry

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

  // An open submenu (File › Export): the item that opened it, and its list.
  let sub: { item: HTMLElement; el: HTMLElement } | null = null

  function closeSub(focusItem = false) {
    if (!sub) return
    sub.item.setAttribute('aria-expanded', 'false')
    sub.el.remove()
    if (focusItem) sub.item.focus({ preventScroll: true })
    sub = null
  }

  // The items of a list, without those of a submenu inside it.
  const listItems = (list: HTMLElement | null): HTMLElement[] => (list ? [...list.querySelectorAll<HTMLElement>(':scope > .ui-menu-item')] : [])
  const items = () => listItems(menuEl)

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
    closeSub()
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
    // Moving along the menu leaves an open submenu behind.
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) closeSub()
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
    const el = renderList(menu.items, false)
    el.setAttribute('aria-labelledby', trigger.id)
    el.style.left = `${trigger.offsetLeft - 5}px`
    // Leaving the menu clears the highlight, like a native menu.
    el.addEventListener('pointerleave', () => el.focus({ preventScroll: true }))
    // A submenu stays level with its item, so scrolling the menu closes it.
    el.addEventListener('scroll', () => closeSub())
    el.addEventListener('keydown', onMenuKey)
    return el
  }

  function renderList(entries: MenuEntry[], inSub: boolean): HTMLElement {
    const el = document.createElement('div')
    el.className = inSub ? 'ui-menu ui-submenu' : 'ui-menu'
    el.tabIndex = -1
    el.setAttribute('role', 'menu')
    const hasChecks = entries.some((entry) => isCommand(entry) && entry.checked !== undefined)
    if (hasChecks) el.classList.add('ui-menu--checks')
    for (const entry of entries) {
      if (entry === 'separator') {
        const sep = document.createElement('div')
        sep.className = 'ui-menu-sep'
        sep.setAttribute('role', 'separator')
        el.append(sep)
      } else if (isCommand(entry)) el.append(commandItem(entry, hasChecks, inSub))
      else el.append(submenuItem(entry, el))
    }
    return el
  }

  function commandItem(entry: MenuCommand, hasChecks: boolean, inSub: boolean): HTMLElement {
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
    label.textContent = entry.label?.() ?? t.commands[entry.command]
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
      // Another item of the menu takes over from an open submenu.
      if (!inSub) closeSub()
      if (document.activeElement !== item) item.focus({ preventScroll: true })
    })
    item.addEventListener('click', () => {
      if (!hasCommand(entry.command)) return
      close()
      runCommand(entry.command)
    })
    return item
  }

  // An item that opens a list beside the menu: on hover, click, → or Enter.
  function submenuItem(entry: SubmenuEntry, menu: HTMLElement): HTMLElement {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'ui-menu-item ui-menu-item--sub'
    item.tabIndex = -1
    item.dataset.submenu = entry.submenu
    item.setAttribute('role', 'menuitem')
    item.setAttribute('aria-haspopup', 'menu')
    item.setAttribute('aria-expanded', 'false')
    const label = document.createElement('span')
    label.className = 'ui-menu-label'
    label.textContent = t.submenu[entry.submenu]
    const chevron = document.createElement('span')
    chevron.className = 'ui-menu-chevron'
    chevron.innerHTML = CHEVRON_ICON
    item.append(label, chevron)

    const openSub = (focusFirst: boolean) => {
      if (sub?.item !== item) {
        closeSub()
        const el = renderList(entry.items, true)
        el.addEventListener('keydown', onSubKey)
        // Beside the menu, not inside it: a menu taller than the screen scrolls, and
        // would cut off what hangs out of it.
        wrap.append(el)
        // Level with the item (5px padding, 1px border), a small gap beside the menu,
        // and moved up if it would run off the bottom of the screen.
        const top = menu.offsetTop + item.offsetTop - menu.scrollTop - 6
        el.style.left = `${menu.offsetLeft + menu.offsetWidth + 4}px`
        el.style.top = `${top}px`
        const over = el.getBoundingClientRect().bottom - (innerHeight - 8)
        if (over > 0) el.style.top = `${Math.max(menu.offsetTop, top - over)}px`
        item.setAttribute('aria-expanded', 'true')
        sub = { item, el }
      }
      if (focusFirst) listItems(sub!.el)[0]?.focus()
    }
    item.addEventListener('pointermove', () => {
      if (document.activeElement !== item && !sub?.el.contains(document.activeElement)) item.focus({ preventScroll: true })
      openSub(false)
    })
    item.addEventListener('click', () => openSub(true))
    item.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight') return
      e.preventDefault()
      e.stopPropagation()
      openSub(true)
    })
    return item
  }

  function onSubKey(e: KeyboardEvent) {
    if (!sub) return
    const list = listItems(sub.el)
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
      case 'ArrowLeft':
      case 'Escape':
        closeSub(true)
        break
      case 'ArrowRight':
        break
      default:
        // Tab and the rest do what they do in the menu.
        onMenuKey(e)
        return
    }
    e.preventDefault()
    e.stopPropagation()
  }

  return wrap
}

