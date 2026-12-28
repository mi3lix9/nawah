import { useEffect } from "react"

const PRESSED = "a[href], button, input, textarea, select, [tabindex], [contenteditable=true]"

/** A part that scrolls and has nothing to press in it takes the focus itself, so that the arrow keys scroll it (web). */
export const useKeyScroll = (box: { readonly current: unknown }, when: boolean) => {
  useEffect(() => {
    const e = box.current as HTMLElement | null
    if (process.env.ONE_PLATFORM !== "web" || !when || !e) return
    const read = () => {
      const reached = [...e.querySelectorAll(PRESSED)].some((x) => x.getAttribute("tabindex") !== "-1")
      if (!reached && e.scrollHeight > e.clientHeight + 1) e.setAttribute("tabindex", "0")
      else e.removeAttribute("tabindex")
    }
    const seen = new ResizeObserver(read)
    for (const x of [e, ...e.children]) seen.observe(x)
    return () => seen.disconnect()
  }, [box, when])
}
