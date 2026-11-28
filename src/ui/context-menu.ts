// Right-click belongs to the board. Text fields keep the native menu for copy and paste.
export function disableNativeContextMenu(): void {
  document.addEventListener('contextmenu', (e) => {
    const target = e.target
    if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea'))) return
    e.preventDefault()
  })
}
