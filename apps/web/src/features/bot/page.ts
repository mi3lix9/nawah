import type { Message as ChatMessage } from "@nawah/contracts"
import { HTML_HEIGHT, HTML_SANDBOX, htmlMessage, pageLeaveGuard, sandboxedHtml } from "@nawah/client"
import { Icon } from "@nawah/ui"
import { Effect, Schema, Stream } from "effect"
import { Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import { t } from "../../i18n.ts"
import { schemeOf } from "../settings/theme.ts"

type H = Html.H<Message>

/** Unguessable by a page: part of each frame's leave token, so no other window can empty or reload a frame. */
const SALT = crypto.randomUUID()

/** A frame's leave token: one per page, theme and place (card or full screen). */
export const pageToken = (messageId: string, scheme: string, full: boolean) =>
  `${SALT}:${messageId}:${scheme}:${full ? "full" : "card"}`

/**
 * Guards a Bot's iframe, from what its host script reports: a height only from this iframe's own window, a leave
 * only with this frame's token (it arrives after the page is gone, with no source). A page that leaves (it navigated, out from under its CSP) is shown again from its source once, then emptied
 * for good. With `fit`, sizes the frame to the height the page reports. Reports nothing to the Model.
 */
export const GuardPage = Mount.makeStream(
  "GuardPage",
  { args: { fit: Schema.Boolean, token: Schema.String } },
  (node: HTMLIFrameElement, { fit, token }) =>
    Stream.callback<never>(
      Effect.fnUntraced(function* () {
        const doc = node.srcdoc
        const leave = pageLeaveGuard()
        const onMessage = (e: MessageEvent) => {
          const m = htmlMessage(e.data)
          const own = e.source !== null && e.source === node.contentWindow
          if (m?.type === "height" && own && fit) node.style.height = `${m.height}px`
          else if (m?.type === "leave" && m.token === token && (own || e.source === null)) {
            if (leave() === "restore") node.srcdoc = doc
            else {
              removeEventListener("message", onMessage)
              node.removeAttribute("srcdoc")
              node.src = "about:blank"
            }
          }
        }
        addEventListener("message", onMessage)
        yield* Effect.addFinalizer(() => Effect.sync(() => removeEventListener("message", onMessage)))
      }),
    ),
)

/**
 * A Bot's page in a sandboxed iframe: scripts only, in an opaque origin (no allow-same-origin), so it can't reach
 * Nawah's cookies, storage, DOM or server; the CSP in its srcdoc blocks its network calls.
 */
export const PageFrame = (h: H, model: Model, m: ChatMessage, full: boolean) => {
  const scheme = schemeOf(model)
  const token = pageToken(m.id, scheme, full)
  const frame = h.iframe
    // A theme change makes a new frame (and a new guard), so the guard never sees our own reload as the page leaving.
    .key(`page-${scheme}`)
    .attrs({
      sandbox: HTML_SANDBOX,
      srcdoc: sandboxedHtml(m.body, scheme, "iframe", token),
      referrerpolicy: "no-referrer",
      loading: "lazy",
      title: m.ref ?? "",
    })
    .class("block w-full border-0 bg-transparent", full && "min-h-0 flex-1")
    .onMount(GuardPage({ fit: !full, token }).pipe(Mount.map(() => Message.Ignored())))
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
