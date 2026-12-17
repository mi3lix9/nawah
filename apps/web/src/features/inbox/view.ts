import type { InboxItem } from "@nawah/contracts"
import { Button, Icon, type IconName } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import type { Model } from "../../app/model.ts"
import { directory, rowTime, whoOf } from "../../app/select.ts"
import { t } from "../../i18n.ts"
import { WhoAvatar } from "../group/photo.ts"

type H = Html.H<Message>

const kindIcon: Record<InboxItem["kind"], IconName> = {
  mention: "chat",
  reply: "thread",
  approval: "hand",
  invite: "link",
}

export const InboxView = (h: H, model: Model) => {
  const dir = directory(model.store)
  const items = model.store.inbox
  const unread = items.filter((i) => i.readAt === null).length
  return h.section
    .attr("aria-label", t("tabs.inbox"))
    .class("mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col")
    .children(
      h.header
        .class("flex items-center justify-between px-5 pt-5 pb-3")
        .children(
          h.h1.class("text-2xl font-bold tracking-tight").children(t("tabs.inbox")),
          unread > 0
            ? Button(h, "ghost")
                .class("h-8 text-sm")
                .on("click", Message.ClickedMarkAllRead())
                .children(t("inbox.markAllRead"))
            : null,
        ),
      items.length === 0
        ? h.p.class("px-6 py-16 text-center text-sm text-[var(--muted)]").children(t("inbox.empty"))
        : h.ul.class("min-h-0 flex-1 overflow-y-auto px-2 pb-4").children(
            items.map((item) => {
              const who = whoOf(dir, item.actorId)
              const words = t(`inbox.${item.kind}`)
              return h.li.key(item.id).children(
                h.button
                  .attrs({
                    type: "button",
                    "aria-label": `${t("inboxItem", { who: who.name, what: words, preview: item.preview })}${item.readAt === null ? t("unreadSuffix") : ""}`,
                  })
                  .class(
                    "flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-start hover:bg-[var(--hover)]",
                    item.readAt === null && "bg-[var(--surface)]",
                  )
                  .on("click", Message.ClickedInboxItem({ id: item.id }))
                  .children(
                    h.span
                      .class("relative")
                      .children(
                        WhoAvatar(h, model, who, { size: 40 }),
                        h.span
                          .class(
                            "absolute -inset-e-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--bg)] text-[var(--accent)] ring-1 ring-[var(--rule)]",
                            item.kind === "approval" && "text-[var(--warn)]",
                          )
                          .children(Icon(h, kindIcon[item.kind], 12)),
                      ),
                    h.div
                      .class("min-w-0 flex-1")
                      .children(
                        h.p
                          .class("text-sm")
                          .children(h.span.attr("dir", "auto").class("font-semibold").children(who.name), ` ${words}`),
                        h.p
                          .attr("dir", "auto")
                          .class("mt-0.5 line-clamp-2 text-sm text-[var(--ink-2)]")
                          .children(item.preview),
                      ),
                    h.span
                      .class("flex shrink-0 flex-col items-end gap-1 text-xs text-[var(--muted)]")
                      .children(
                        rowTime(item.createdAt, Date.now()),
                        item.readAt === null
                          ? h.span.class("h-2 w-2 rounded-full bg-[var(--accent)]").attr("aria-hidden", "true")
                          : null,
                      ),
                  ),
              )
            }),
          ),
    )
}
