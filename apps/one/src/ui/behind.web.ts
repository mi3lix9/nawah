// What a sheet, menu or dialog does to the page while it is open: focus goes in, the rest is `inert`, focus comes back.

const open: Array<HTMLElement> = []
/** Where each one gives the focus back to. */
const backs = new WeakMap<Element, HTMLElement | null>()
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

/** What has the focus now; null when nothing does. */
export const focused = (): HTMLElement | null =>
  document.activeElement instanceof HTMLElement && document.activeElement !== document.body
    ? document.activeElement
    : null

/** `el`, or when it stood in a menu or sheet that has closed since, what that one gives the focus back to. */
const standing = (el: HTMLElement | null): HTMLElement | null => {
  const box = el?.closest("[data-surface]")
  return box && backs.has(box) && !open.some((o) => o === box) ? standing(backs.get(box) ?? null) : el
}

/**
 * `opener` gets the focus back, or something in it: Safari doesn't focus a clicked button, so what had the focus can't
 * say it. `had` is what did before the overlay's own content took it.
 */
export const enter = (box: unknown, opener?: unknown, had?: unknown) => {
  if (!(box instanceof HTMLElement)) return () => {}
  const target =
    opener instanceof HTMLElement
      ? opener.matches(CAN_FOCUS)
        ? opener
        : opener.querySelector<HTMLElement>(CAN_FOCUS)
      : null
  backs.set(box, target ?? standing(had instanceof HTMLElement ? had : null))
  open.push(box)
  sync()
  if (!box.contains(document.activeElement))
    (box.querySelector<HTMLElement>("[data-autofocus]") ?? box).focus({ preventScroll: true })
  return () => {
    const i = open.lastIndexOf(box)
    if (i >= 0) open.splice(i, 1)
    sync()
    // Something else took it meanwhile (a sheet opened from this menu): leave it there.
    if (focused() !== null && !box.contains(focused())) return
    const back = standing(backs.get(box) ?? null)
    if (back?.isConnected) back.focus({ preventScroll: true })
  }
}

/** The web marks what is behind itself (`sync`). */
export const useCovered = (_box?: { readonly current: unknown }) => false
