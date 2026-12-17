import type { Message as ChatMessage } from "@nawah/contracts"
import { HTML_HEIGHT, HTML_SANDBOX, htmlHeight, pageLoadGuard, sandboxedHtml } from "@nawah/client"
import { Icon } from "@nawah/ui"
import { Effect, Schema, Stream } from "effect"
import { Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import { t } from "../../i18n.ts"
import { schemeOf } from "../settings/theme.ts"

type H = Html.H<Message>

/**
 * Guards a Bot's iframe. Keeps it on its srcdoc: a page that navigates its frame (leaving the CSP behind) is
 * restored once, then emptied. With `fit`, sizes the frame to the height its page reports; only messages whose
 * source is this iframe's own window count. Reports nothing to the Model.
 */
export const GuardPage = Mount.makeStream(
  "GuardPage",
  { args: { fit: Schema.Boolean } },
  (node: HTMLIFrameElement, { fit }) =>
    Stream.callback<never>(
      Effect.fnUntraced(function* () {
        const doc = node.srcdoc
        const guard = pageLoadGuard()
        const onLoad = () => {
          const next = guard()
          if (next === "restore") node.srcdoc = doc
          else if (next === "empty") {
            node.removeEventListener("load", onLoad)
            node.removeAttribute("srcdoc")
            node.src = "about:blank"
          }
        }
        const onMessage = (e: MessageEvent) => {
          if (e.source === null || e.source !== node.contentWindow) return
          const height = htmlHeight(e.data)
          if (height !== null) node.style.height = `${height}px`
        }
        node.addEventListener("load", onLoad)
        if (fit) addEventListener("message", onMessage)
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            node.removeEventListener("load", onLoad)
            removeEventListener("message", onMessage)
          }),
        )
      }),
    ),
)

/**
 * A Bot's page in a sandboxed iframe: scripts only, in an opaque origin (no allow-same-origin), so it can't reach
 * Nawah's cookies, storage, DOM or server; the CSP in its srcdoc blocks its network calls.
 */
export const PageFrame = (h: H, model: Model, m: ChatMessage, full: boolean) => {
  const frame = h.iframe
    .attrs({
      sandbox: HTML_SANDBOX,
      srcdoc: sandboxedHtml(m.body, schemeOf(model)),
      referrerpolicy: "no-referrer",
      loading: "lazy",
      title: m.ref ?? "",
    })
    .class("block w-full border-0 bg-transparent", full && "min-h-0 flex-1")
    .onMount(GuardPage({ fit: !full }).pipe(Mount.map(() => Message.Ignored())))
  return full ? frame : frame.style({ height: `${HTML_HEIGHT.initial}px` })
}

/** A "bot-html" message in the flow: the title and Open full screen over the page. */
export const PageCard = (h: H, model: Model, m: ChatMessage) => {
  const title = m.ref ?? ""
  return h.div
    .attrs({ role: "group", "aria-label": t("page.label", { title }), "data-page": "" })
    .class("w-[36rem] max-w-full overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--bg)]")
    .children(
      h.div.class("flex items-center gap-2 border-b border-[var(--rule)] py-1 ps-3 pe-1 text-[13px]").children(
        h.span.class("shrink-0 text-[var(--muted)]").children(Icon(h, "file", 14)),
        h.span.attr("dir", "auto").class("min-w-0 flex-1 truncate font-medium").children(title),
        h.button
          .attrs({ type: "button", "aria-label": t("page.fullScreen"), title: t("page.fullScreen") })
          .class(
            "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ink-2)] hover:bg-[var(--hover)]",
          )
          .on("click", Message.ClickedOpenPage({ messageId: m.id, title }))
          .children(Icon(h, "expand", 14)),
      ),
      PageFrame(h, model, m, false),
    )
}
