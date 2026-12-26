// Web commands from apps/web/src/app/commands.ts that touch the DOM.

/** Scrolls a pane to a loaded message and flashes it; nothing when it isn't loaded (web `ShowMessage`). */
export const showMessage = (messageId: string, pane: "main" | "thread") => {
  const row = document.querySelector<HTMLElement>(
    `[data-pane=${pane === "main" ? "main" : "side"}] [data-message-id="${CSS.escape(messageId)}"]`,
  )
  row?.scrollIntoView({ block: "center", behavior: "smooth" })
  row?.animate([{ backgroundColor: "var(--selected)" }, { backgroundColor: "transparent" }], {
    duration: 1600,
    easing: "ease-out",
  })
}

/** The pane's composer, ready to type (web `FocusComposer`). */
export const focusComposer = (pane: "main" | "thread") =>
  document
    .querySelector<HTMLElement>(
      `[data-pane=${pane === "main" ? "main" : "side"}] form :is([contenteditable], textarea)`,
    )
    ?.focus()
