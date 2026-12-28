// What a sheet, menu or dialog does to the page while it is open: focus goes in, the rest is `inert`, focus comes back.

const open: Array<HTMLElement> = []
/** Where each one gives the focus back to. */
const backs = new WeakMap<Element, HTMLElement | null>()
interface Stood {
  readonly at: DOMRect
  readonly parents: ReadonlyArray<HTMLElement>
}
/** Where such an element stood, and in what, from the inside out, noted while it was in the page: it may be gone by then
 *  (deleted meanwhile, maybe in the same moment as another sheet takes this one's place). */
const around = new WeakMap<Element, Stood>()
let marked: Array<HTMLElement> = []

/** The scrim of the open one and the toasts stay in reach. */
const KEEP = "[data-over], script, style"
const CAN_FOCUS = "a[href], button, input, textarea, select, [tabindex]"
/** Not a field: a phone's keyboard would come up. */
const NEAR = "a[href], button:not(:disabled), [tabindex='0']:not([contenteditable])"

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

const parentsOf = (el: HTMLElement | null): ReadonlyArray<HTMLElement> => {
  const up = el?.parentElement ?? null
  return up ? [up, ...parentsOf(up)] : []
}

/** How far an element is from a place. */
const apart = (el: HTMLElement, at: DOMRect) => {
  const { x, y, width, height } = el.getBoundingClientRect()
  return Math.hypot(x + width / 2 - at.x - at.width / 2, y + height / 2 - at.y - at.height / 2)
}

const nearest = ({ at, parents }: Stood) => {
  for (const el of parents) {
    const all = el.isConnected ? [...el.querySelectorAll<HTMLElement>(NEAR)] : []
    const [near] = all
      .filter((x) => x.checkVisibility() && !x.closest("[inert]"))
      .sort((a, b) => apart(a, at) - apart(b, at))
    if (near) return near
  }
  return null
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
 * What had the focus in `box` can go: another page of the sheet takes its place, or its button is busy. The focus stays
 * in the box, and goes back to that button when it can be pressed again.
 */
const hold = (box: HTMLElement) => {
  let last: HTMLElement | null = null
  let waits = false
  const note = (e: FocusEvent) => {
    waits = false
    if (e.target !== box && e.target instanceof HTMLElement) last = e.target
  }
  const watch = new MutationObserver(() => {
    if (open.at(-1) !== box) return
    const can = last !== null && last.isConnected && !last.matches(":disabled")
    if (waits && can && focused() === box) return last?.focus({ preventScroll: true })
    // The browser lets go of a disabled button only when it draws next.
    if (focused() !== null && !focused()?.matches(":disabled")) return
    box.focus({ preventScroll: true })
    waits = last?.isConnected === true
  })
  box.addEventListener("focusin", note)
  watch.observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] })
  return () => {
    box.removeEventListener("focusin", note)
    watch.disconnect()
  }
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
  const to = target ?? standing(had instanceof HTMLElement ? had : null)
  backs.set(box, to)
  if (to?.isConnected) around.set(to, { at: to.getBoundingClientRect(), parents: parentsOf(to) })
  open.push(box)
  sync()
  if (!box.contains(document.activeElement))
    (box.querySelector<HTMLElement>("[data-autofocus]") ?? box).focus({ preventScroll: true })
  const release = hold(box)
  return () => {
    release()
    const i = open.lastIndexOf(box)
    if (i >= 0) open.splice(i, 1)
    sync()
    // Something else took it meanwhile (a sheet opened from this menu): leave it there.
    if (focused() !== null && !box.contains(focused())) return
    const back = standing(backs.get(box) ?? null)
    if (back?.isConnected) {
      back.focus({ preventScroll: true })
      if (focused() === back) return
    }
    // Gone, or hidden since: what is nearest to where it stood. Once the page is drawn anew: what stands there now may go too (choosing
    // messages makes a checkbox of each), and a list that loses its focused row jumps.
    const stood = back && around.get(back)
    if (!stood) return
    setTimeout(() => {
      // Another sheet took this one's place: that one gives it back.
      if (open.length > 0) return
      // This one may still be fading out, with the focus in it.
      if (focused() === null || box.contains(focused())) nearest(stood)?.focus({ preventScroll: true })
    }, 100)
  }
}

/** The web marks what is behind itself (`sync`). */
export const useCovered = (_box?: { readonly current: unknown }) => false
