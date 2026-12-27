// A phone's keyboard over the page. Chrome and Firefox make the page smaller (`interactive-widget` in the viewport tag);
// Safari lays the keyboard over it, so the composer stands on `--keyboard` there.
const view = globalThis.visualViewport
const read = () => {
  if (!view) return
  // Pinched in, the seen part is smaller too, and there is no keyboard.
  const under = view.scale > 1.01 ? 0 : Math.max(0, Math.round(innerHeight - view.height - view.offsetTop))
  document.documentElement.style.setProperty("--keyboard", `${under}px`)
}
view?.addEventListener("resize", read)
view?.addEventListener("scroll", read)
export {}
