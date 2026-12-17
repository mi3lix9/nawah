// The top bar's title as a breadcrumb: `# room › thread` while a thread is open beside it.
import { Icon } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import { rootOf, threadName } from "../../app/select.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>

/** The open thread's name, or null when none is open. */
export const openThreadName = (model: Model) => {
  if (model.ui.threadRootId === null) return null
  const root = rootOf(model)
  return (root && threadName(root)) || t("title.thread")
}

const Sep = (h: H) =>
  h.span
    .attr("aria-hidden", "true")
    .class("shrink-0 text-[var(--muted)] rtl:-scale-x-100")
    .children(Icon(h, "chevronRight", 16))

/** "› Release plan", for after a title; null without an open thread. */
export const ThreadCrumb = (h: H, model: Model) => {
  const name = openThreadName(model)
  return name === null
    ? null
    : [
        Sep(h),
        h.span
          .attrs({ dir: "auto", "aria-current": "page", title: name, "data-crumb": "thread" })
          .class("min-w-0 truncate text-[var(--ink-2)]")
          .children(name),
      ]
}

/**
 * The Room's title line: `# founders`, or `# founders › thread` with the room part a link back to the room
 * (it closes the thread). The room name keeps its width; the thread name gives way first.
 */
export const RoomCrumbs = (h: H, model: Model, roomName: string) => {
  const thread = model.ui.threadRootId !== null
  const room = h.span.attr("dir", "auto").class("truncate").children(roomName)
  return h.h2
    .attrs({ "data-crumbs": "" })
    .class("flex min-w-0 items-center gap-1 text-[17px] font-semibold")
    .children(
      thread
        ? h.button
            .attrs({
              type: "button",
              title: t("crumb.backToRoom", { room: roomName }),
              "aria-label": t("crumb.backToRoom", { room: roomName }),
            })
            .class("flex min-w-0 max-w-[60%] shrink-0 items-center rounded-md px-1 -mx-1 hover:bg-[var(--hover)]")
            .on("click", Message.ClickedCloseThread())
            .children(room)
        : room,
      ThreadCrumb(h, model),
    )
}

/**
 * The top bar over the wallpaper: Back (phone), a title capsule and an actions capsule. On a phone the three sit in a
 * grid (auto · 1fr · auto), so the title takes what's left and nothing overlaps in either direction.
 */
export const TopBar = <
  B extends View.Children<Message>,
  T extends View.Children<Message>,
  A extends View.Children<Message>,
>(
  h: H,
  back: B,
  title: T,
  actions: A | null,
) =>
  h.header
    .attr("data-topbar", "")
    .class("glass-top relative flex items-center gap-2 max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)_auto]")
    .children(
      back,
      h.div
        .attr("data-title", "")
        .class("glass-pill flex min-w-0 items-center gap-3 pe-4 max-md:gap-2")
        .children(title),
      actions === null
        ? null
        : h.div
            .attr("data-header-actions", "")
            .class("glass-pill ms-auto flex shrink-0 items-center gap-1 px-1.5")
            .children(actions),
    )

/** Back to `href`, a round capsule of its own on a phone. */
export const BackPill = (h: H, href: string) =>
  h.a
    .attrs({ href, "aria-label": t("common.back") })
    .class("glass-pill flex w-12 shrink-0 items-center justify-center md:hidden")
    .children(Icon(h, "back", 20))
