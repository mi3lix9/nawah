import type { Mount } from "effect/ui"
import { Locator } from "effect/ui/testing"
import type { Model } from "../../app/model.ts"
import { openConversationId } from "../../app/select.ts"
import { isBotThreads } from "../bot/chat.ts"
import { LiveEditor } from "./editor.ts"
import { threadKey } from "./update.ts"

type Steps = {
  readonly current: { readonly query: (l: Locator.Locator) => unknown }
  given(model: Model): unknown
  expectMount(l: Locator.Locator, m: Mount.Any): unknown
}

/** Test helper: `given(model)`, then acknowledges the composers' editor mounts, for scenes about something else. */
export const ackComposers = <S extends Steps>(s: S, model: Model): S => {
  s.given(model)
  const root = model.ui.threadRootId
  const open = openConversationId(model)
  // A threads-mode Bot chat shows its open thread in the main pane.
  const full = isBotThreads(model, open) && root
  const panes = [
    ["main", full ? threadKey(root) : open],
    ["thread", root && !full ? threadKey(root) : null],
  ] as const
  for (const [pane, key] of panes) {
    const at = Locator.inside(Locator.attr("data-pane", pane), Locator.attr("contenteditable"))
    if (!key || !s.current.query(at)) continue
    const sel = model.ui.selection?.key === key ? model.ui.selection : null
    s.expectMount(
      at,
      LiveEditor({
        key,
        text: model.ui.drafts[key] ?? "",
        sel: sel && { start: sel.start, end: sel.end },
        picking: false,
        multiline: model.ui.fullEditor === key,
      }),
    )
  }
  return s
}
