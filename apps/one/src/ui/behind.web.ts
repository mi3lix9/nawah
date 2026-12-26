// What a sheet, menu or dialog does to the page while it is open: focus goes in, the rest is `inert`, focus comes back.

const open: Array<HTMLElement> = []
let marked: Array<HTMLElement> = []

/** The scrim of the open one and the toasts stay in reach. */
const KEEP = "[data-over], script, style"
const CAN_FOCUS = "a[href], button, input, textarea, select, [tabindex]"

/** Everything beside the top overlay, up to the body, is inert. */
const sync = () => {
  for (const el of marked) el.inert = false
  marked = []
  let el: HTMLElement | null = open.at(-1) ?? null
  while (el && el !== document.body) {
    for (const other of el.parentElement?.children ?? [])
      if (other !== el && other instanceof HTMLElement && !other.inert && !other.matches(KEEP)) {
        other.inert = true
        marked.push(other)
      }
    el = el.parentElement
  }
}

/** `opener` gets the focus back; Safari doesn't focus a clicked button, so what had the focus can't say it. */
export const enter = (box: unknown, opener?: unknown) => {
  if (!(box instanceof HTMLElement)) return () => {}
  const active = document.activeElement
  const had = active instanceof HTMLElement && active !== document.body ? active : null
  const inside = had !== null && box.contains(had)
  const back = opener instanceof HTMLElement ? opener : inside ? null : had
  open.push(box)
  sync()
  if (!inside) (box.querySelector<HTMLElement>("[data-autofocus]") ?? box).focus({ preventScroll: true })
  return () => {
    const i = open.lastIndexOf(box)
    if (i >= 0) open.splice(i, 1)
    sync()
    const now = document.activeElement
    // Something else took it meanwhile (a sheet opened from this menu): leave it there.
    if (!back?.isConnected || (now && now !== document.body && !box.contains(now))) return
    const target = back.matches(CAN_FOCUS) ? back : back.querySelector<HTMLElement>(CAN_FOCUS)
    target?.focus({ preventScroll: true })
  }
}
