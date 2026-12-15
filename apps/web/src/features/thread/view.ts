import { Button, IconButton } from "@nawah/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model } from "../../app/model.ts"
import { botOwnerId } from "../../app/select.ts"
import { sameId } from "../../client/live.ts"
import { Composer, MessageList, MessageRow, PendingRow } from "../conversation/view.ts"
import { pendingIn, threadKey } from "../conversation/update.ts"

type H = Html.H<Message>

/**
 * The thread panel. A Bot answers here: each reply carries its turn's steps, approval cards sit in place.
 * Old data, where the root is a Bot reply with its steps under it, reads as a Task.
 */
export const ThreadPanel = (h: H, model: Model, rootId: string) => {
  const root = Object.values(model.store.messages)
    .flat()
    .find((m) => m.id === rootId)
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
  return h.aside
    .attrs({ "aria-label": isTask ? "Task" : "Thread", "data-pane": "thread" })
    .class("flex min-h-0 w-[380px] shrink-0 flex-col border-l border-[var(--rule)] bg-[var(--bg)]")
    .children(
      h.header.class("flex items-center gap-2 border-b border-[var(--rule)] px-4 py-3").children(
        h.h2.class("flex-1 text-[17px] font-semibold").children(isTask ? "Task" : "Thread"),
        running?.botTurnId
          ? Button(h, "danger")
              .class("h-8 px-3")
              .disabled(model.ui.busy.includes(Busy.stop(running.botTurnId)))
              .on("click", Message.ClickedStop({ botId: running.authorId, turnId: running.botTurnId }))
              .children(h.span.class("h-2.5 w-2.5 rounded-sm bg-[var(--danger)]"), "Stop")
          : null,
        IconButton(h, { label: isTask ? "Close task" : "Close thread", icon: "close" }).on(
          "click",
          Message.ClickedCloseThread(),
        ),
      ),
      !root || !replies
        ? h.p.attr("role", "status").class("p-6 text-sm text-[var(--muted)]").children("Loading…")
        : h.div.class("flex min-h-0 flex-1 flex-col-reverse overflow-y-auto").children(
            h.div.class("pt-3 pb-2").children(
              h.ol
                .attr("aria-label", "Root message")
                .children(MessageRow(h, model, root, { grouped: false, inThread: true })),
              h.div
                .class("flex items-center gap-3 px-4 py-2 text-xs text-[var(--muted)]")
                .children(
                  h.span.class("h-px flex-1 bg-[var(--rule)]"),
                  `${talk.length} ${talk.length === 1 ? "reply" : "replies"}`,
                  h.span.class("h-px flex-1 bg-[var(--rule)]"),
                ),
              h.ol.attr("aria-label", "Replies").children(
                MessageList(h, model, talk, { inThread: true }),
                pendingIn(model, root.conversationId, rootId).map((p) => PendingRow(h, p)),
              ),
            ),
          ),
      root
        ? Composer(h, model, {
            draftKey: threadKey(rootId),
            placeholder: isTask ? "Tell the Bot about this task…" : "Reply in thread…",
            alsoSendLabel: room
              ? "Also send to room"
              : conv?.conversation.kind === "bot-chat"
                ? null
                : "Also send to chat",
          })
        : null,
    )
}
