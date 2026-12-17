import { Button, dirOf, IconButton, locale } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model } from "../../app/model.ts"
import { botOwnerId, fitThreadWidth, rootOf, threadName } from "../../app/select.ts"
import { sameId } from "@nawah/client"
import { Composer, MessageList, MessageRow, PendingRow } from "../conversation/view.ts"
import { pendingIn, threadKey } from "../conversation/update.ts"
import { t } from "../../i18n.ts"

type H = Html.H<Message>

/**
 * The thread panel. A Bot answers here: each reply carries its turn's steps, approval cards sit in place.
 * Old data, where the root is a Bot reply with its steps under it, reads as a Task.
 */
export const ThreadPanel = (h: H, model: Model, rootId: string) => {
  const root = rootOf(model)
  const replies = model.store.threads[rootId]
  const isTask = root?.kind === "bot-reply"
  const conv = root ? model.store.conversations[root.conversationId] : undefined
  const room = conv?.conversation.kind === "room"
  const talk = (replies ?? []).filter((m) => m.kind !== "bot-step")
  // Stop: the newest reply still streaming here from a Bot I own.
  const running = [...(root ? [root] : []), ...talk]
    .reverse()
    .find(
      (m) =>
        m.kind === "bot-reply" &&
        m.streaming &&
        m.botTurnId !== null &&
        sameId(botOwnerId(model.store, m.authorId), model.store.me?.person.id),
    )
  // Fitted again here: opening a Group's rooms or widening the list takes space after the width was set.
  const width = fitThreadWidth(model, model.ui.threadWidth)
  // The panel sits at the inline end: in RTL it is on the left, so x and the arrow keys mirror.
  const rtl = dirOf(locale()) === "rtl"
  return h.aside
    .attrs({ "aria-label": isTask ? t("thread.task") : t("title.thread"), "data-pane": "thread" })
    .class("enter-end relative flex min-h-0 shrink-0 flex-col border-s border-[var(--rule)] bg-[var(--bg)]")
    .style({ width: `${width}px` })
    .children(
      h.div
        .attrs({
          role: "separator",
          tabindex: "0",
          "aria-orientation": "vertical",
          "aria-label": t("resizeThread"),
          "aria-valuenow": String(width),
          "aria-valuemin": "320",
        })
        .class(
          "absolute inset-y-0 -inset-s-1 z-10 w-2 cursor-col-resize hover:bg-[var(--accent-soft)] max-md:hidden",
          model.ui.threadDrag && "bg-[var(--accent-soft)]",
        )
        .on("pointerdown", ({ x }) => Message.StartedThreadDrag({ x: rtl ? model.windowWidth - x : x }))
        .on("keydown", (k) =>
          k.key === "ArrowLeft" || k.key === "ArrowRight"
            ? Message.NudgedThreadEdge({ by: (k.key === "ArrowLeft") === !rtl ? 20 : -20 })
            : undefined,
        ),
      h.header.class("flex items-center gap-2 border-b border-[var(--rule)] px-4 py-3").children(
        model.ui.threadRename !== null && root
          ? h.form
              .class("flex min-w-0 flex-1 items-center gap-1")
              .on("submit", Message.SubmittedThreadTitle(), { preventDefault: true })
              .children(
                h.input
                  .attrs({ "aria-label": t("thread.name"), maxlength: "120", dir: "auto" })
                  .class(
                    "h-8 min-w-0 flex-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--bg)] px-2 text-[15px] outline-none focus:border-[var(--accent)]",
                  )
                  .value(model.ui.threadRename)
                  .on("input", ({ value }) => Message.ChangedThreadTitle({ value })),
                IconButton(h, { label: t("settings.saveName"), icon: "check" })
                  .attr("type", "submit")
                  .disabled(model.ui.threadRename.trim().length > 120),
              )
          : [
              h.h2
                .class("min-w-0 flex-1 truncate text-[17px] font-semibold")
                .attrs({ title: root ? threadName(root) : undefined, dir: "auto" })
                .children((root && threadName(root)) || (isTask ? t("thread.task") : t("title.thread"))),
              root
                ? IconButton(h, { label: t("thread.rename"), icon: "edit" }).on("click", Message.ClickedRenameThread())
                : null,
            ],
        running?.botTurnId
          ? Button(h, "danger")
              .class("h-8 px-3")
              .disabled(model.ui.busy.includes(Busy.stop(running.botTurnId)))
              .on("click", Message.ClickedStop({ botId: running.authorId, turnId: running.botTurnId }))
              .children(h.span.class("h-2.5 w-2.5 rounded-sm bg-[var(--danger)]"), t("header.stop"))
          : null,
        IconButton(h, { label: isTask ? t("closeTask") : t("closeThread"), icon: "close" }).on(
          "click",
          Message.ClickedCloseThread(),
        ),
      ),
      !root || !replies
        ? h.p.attr("role", "status").class("p-6 text-sm text-[var(--muted)]").children(t("common.loading"))
        : h.div.class("flex min-h-0 flex-1 flex-col-reverse overflow-y-auto").children(
            h.div.class("pt-3 pb-2").children(
              h.ol
                .attr("aria-label", t("rootMessage"))
                .children(MessageRow(h, model, root, { grouped: false, inThread: true })),
              h.div
                .class("flex items-center gap-3 px-4 py-2 text-xs text-[var(--muted)]")
                .children(
                  h.span.class("h-px flex-1 bg-[var(--rule)]"),
                  t("replies.count", { count: talk.length }),
                  h.span.class("h-px flex-1 bg-[var(--rule)]"),
                ),
              h.ol.attr("aria-label", t("repliesList")).children(
                MessageList(h, model, talk, { inThread: true }),
                pendingIn(model, root.conversationId, rootId).map((p) => PendingRow(h, model, p)),
              ),
            ),
          ),
      root
        ? Composer(h, model, {
            draftKey: threadKey(rootId),
            placeholder: isTask ? t("body.taskPlaceholder") : t("body.replyPlaceholder"),
            alsoSendLabel: room ? t("also.room") : conv?.conversation.kind === "bot-chat" ? null : t("also.chat"),
          })
        : null,
    )
}
