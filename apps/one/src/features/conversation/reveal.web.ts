// Port of the web's RevealMessage and ScrollToUnread commands (apps/web/src/app/commands.ts).

/** Waits up to 3 s for a message's row to render, then scrolls to it and flashes it. */
export const revealMessage = async (messageId: string, pane: "main" | "thread") => {
  const find = () =>
    document.querySelector<HTMLElement>(
      `[data-pane=${pane === "main" ? "main" : "side"}] [data-message-id="${CSS.escape(messageId)}"]`,
    )
  for (let i = 0; i < 30 && !find(); i++) await new Promise((r) => setTimeout(r, 100))
  const row = find()
  row?.scrollIntoView({ block: "center", behavior: "smooth" })
  row?.animate([{ backgroundColor: "var(--selected)" }, { backgroundColor: "transparent" }], {
    duration: 1600,
    easing: "ease-out",
  })
}

/** Brings the "N new messages" divider to the top of the list once it's drawn. */
export const scrollToUnread = () =>
  requestAnimationFrame(() => {
    const d = document.getElementById("unread-divider")
    const list = d?.closest<HTMLElement>(".glass-scroll-body")
    // The list alone scrolls: scrollIntoView would also move the page under the shell.
    if (!d || !list) return
    // Clear of the top bar, which floats over the list (app.css).
    const gap = parseFloat(getComputedStyle(d).scrollMarginTop) || 0
    list.scrollTop += d.getBoundingClientRect().top - list.getBoundingClientRect().top - gap
  })

/** Scrolls an element (an approval card: `approval-<id>`) to the middle of its list. */
export const scrollToId = (id: string) =>
  document.getElementById(id)?.scrollIntoView({ block: "center", behavior: "smooth" })
