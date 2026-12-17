import type { BotWithStatus, Message as ChatMessage } from "@nawah/contracts"
import { Avatar, BotBadge, Button, Icon } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model } from "../../app/model.ts"
import {
  botOwnerId,
  botStateWords,
  directory,
  pendingApprovalsFor,
  runningTurn,
  timeLabel,
  whoOf,
} from "../../app/select.ts"
import { sameId } from "@nawah/client"
import type { ConversationView } from "@nawah/client"
import { iso, t } from "../../i18n.ts"

type H = Html.H<Message>

const stateColor: Record<string, string> = {
  working: "text-[var(--accent)]",
  "needs-you": "text-[var(--warn)]",
  off: "text-[var(--muted)]",
  idle: "text-[var(--ok)]",
}

/** Where a Bot runs, in words: "Runs on: ali-laptop · nawah". */
export const runsOn = (model: Model, b: BotWithStatus) => {
  const machine = model.store.connectors.find((c) => c.id === b.bot.connectorId)?.name ?? t("common.ownersComputer")
  return t("runsOn", { machine, project: b.bot.t3ProjectName })
}

/** Bot chat header: the avatar ring is the state; state in words; where it runs; Stop while working. */
export const BotHeader = (h: H, model: Model, view: ConversationView, back: View.Input<Message>) => {
  const b = view.members.bots[0]
  if (!b) return h.header.class("border-b border-[var(--rule)] px-4 py-3").children(back)
  const status = model.store.botStatus[b.bot.id] ?? b.status
  // Bot replies live in threads now; old ones in the main flow.
  const list = [
    ...(model.store.messages[view.conversation.id] ?? []),
    ...Object.values(model.store.threads)
      .flat()
      .filter((m) => m.conversationId === view.conversation.id),
  ]
  const turn = runningTurn(list, b.bot.id)
  const mine = sameId(b.bot.ownerId, model.store.me?.person.id)
  return h.header.class("flex items-center gap-3 border-b border-[var(--rule)] px-4 py-3").children(
    back,
    Avatar(h, {
      name: b.bot.displayName,
      color: "#4f46e5",
      bot: true,
      size: 48,
      ring: status.state,
      dot: status.state,
    }),
    h.div
      .class("min-w-0 flex-1")
      .children(
        h.div
          .class("flex items-center gap-2")
          .children(
            h.h2.attr("dir", "auto").class("truncate text-[17px] font-semibold").children(b.bot.displayName),
            BotBadge(h),
          ),
        h.p
          .attrs({ role: "status", "aria-live": "polite" })
          .class("truncate text-sm font-medium", stateColor[status.state])
          .children(botStateWords(status.state, status.detail)),
        h.p
          .class("truncate text-xs text-[var(--muted)]")
          .children(`${mine ? t("header.madeByYou") : t("header.madeByOwner")} · ${runsOn(model, b)}`),
      ),
    Button(h, "secondary")
      .class("h-8 px-3 max-md:px-2")
      .attr("title", t("header.newThread"))
      .on("click", Message.ClickedNewThread())
      .children(Icon(h, "plus", 16), h.span.class("max-md:sr-only").children(t("header.newThread"))),
    turn && mine
      ? Button(h, "danger")
          .class("h-8 px-3")
          .attr("aria-label", t("header.stopNamed", { name: b.bot.displayName }))
          .disabled(model.ui.busy.includes(Busy.stop(turn.botTurnId)))
          .on("click", Message.ClickedStop({ botId: b.bot.id, turnId: turn.botTurnId }))
          .children(h.span.class("h-2.5 w-2.5 rounded-sm bg-[var(--danger)]"), t("header.stop"))
      : null,
  )
}

/** "Atlas needs your OK": stays until every pending approval is decided. Owner only. */
export const NeedsYouStrip = (h: H, model: Model, b: BotWithStatus) => {
  if (!sameId(b.bot.ownerId, model.store.me?.person.id)) return null
  const pending = pendingApprovalsFor(model.store, b.bot.id)
  const first = pending[0]
  if (!first) return null
  return h.div
    .attrs({ role: "region", "aria-label": t("body.needsYou", { name: b.bot.displayName }) })
    .class("flex items-center gap-3 border-b border-[var(--rule)] bg-[var(--warn-soft)] px-4 py-2.5")
    .children(
      h.span.class("text-[var(--warn)]").children(Icon(h, "hand", 22)),
      h.div
        .class("min-w-0 flex-1")
        .children(
          h.p
            .class("text-sm font-semibold")
            .children(
              pending.length > 1
                ? t("body.needsOkCount", { name: b.bot.displayName, count: pending.length })
                : t("body.needsOk", { name: b.bot.displayName }),
            ),
          h.p.attr("dir", "auto").class("truncate text-xs text-[var(--ink-2)]").children(first.summary),
        ),
      Button(h, "warn")
        .class("h-8")
        .on("click", Message.ClickedReview({ approvalId: first.id }))
        .children(t("body.review")),
    )
}

/** The approval card. The Bot owner decides; everyone else sees who they wait for. */
export const ApprovalCard = (h: H, model: Model, m: ChatMessage) => {
  const approval = m.ref ? model.store.approvals[m.ref] : undefined
  const dir = directory(model.store)
  const bot = whoOf(dir, m.authorId)
  const ownerId = botOwnerId(model.store, m.authorId)
  const mine = ownerId !== null && sameId(ownerId, model.store.me?.person.id)
  const owner = ownerId ? whoOf(dir, ownerId).name.split(" ")[0]! : t("approval.theOwner")
  // Only the owner can read an approval. Everyone else reads the card message, which the
  // server rewrites from "Needs approval" to "Allowed" / "Denied" / "Expired" once it closes.
  const openForOthers = approval === undefined && !mine && m.body === "Needs approval"
  const state = approval?.state ?? (openForOthers ? "pending" : null)
  const pending = state === "pending"
  const deciding = approval !== undefined && model.ui.busy.includes(Busy.decide(approval.id))
  const byMe = approval?.decidedBy != null && sameId(approval.decidedBy, model.store.me?.person.id)
  const always = m.body === "Always allowed"
  const decidedWords =
    state === "allowed"
      ? t(
          always
            ? byMe
              ? "approval.alwaysAllowedByYou"
              : "approval.alwaysAllowed"
            : byMe
              ? "approval.allowedByYou"
              : "approval.allowed",
        )
      : state === "denied"
        ? t("approval.denied")
        : state === "expired"
          ? t("approval.expired")
          : m.body
  return h.div
    .attrs({
      id: `approval-${m.ref ?? m.id}`,
      role: "group",
      "aria-label": t("approvalLabel", {
        what: approval?.summary ?? t("fromBot", { name: bot.name }),
        time: timeLabel(m.createdAt),
      }),
    })
    .class(
      "mt-1 max-w-xl rounded-2xl border p-4",
      pending ? "border-[var(--warn)] bg-[var(--warn-soft)]" : "border-[var(--rule)] bg-[var(--surface)]",
    )
    .children(
      h.div
        .class("flex items-center gap-2 text-xs font-medium text-[var(--muted)]")
        .children(
          h.span.class(pending ? "text-[var(--warn)]" : "").children(Icon(h, "shield", 15)),
          pending
            ? mine
              ? t("inbox.approval")
              : t("approval.needsOwnersOk", { owner })
            : state === null && m.body === "Needs approval"
              ? mine
                ? t("approval.approval")
                : t("approval.ownersApproval", { owner })
              : decidedWords,
        ),
      h.p
        .class("mt-1.5 text-[15px] font-semibold")
        .children(
          approval
            ? t("approval.wants", { bot: iso(bot.name), summary: iso(approval.summary) })
            : mine
              ? t("approval.askedYours", { bot: iso(bot.name) })
              : t("approval.askedOwners", { bot: iso(bot.name), owner: iso(owner) }),
        ),
      approval
        ? h.div
            .class("mt-2 flex flex-col gap-1")
            .children(
              h.span
                .attr("dir", "ltr")
                .class("w-fit rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-xs")
                .children(approval.tool),
              approval.detail
                ? h.pre
                    .attr("dir", "ltr")
                    .class("overflow-x-auto rounded-lg bg-[var(--bg)] px-3 py-2 font-mono text-xs text-[var(--ink-2)]")
                    .children(approval.detail)
                : null,
            )
        : null,
      pending && (approval || !mine)
        ? mine && approval
          ? h.div.class("mt-3 flex flex-wrap gap-2").children(
              Button(h, "primary")
                .disabled(deciding)
                .on("click", Message.ClickedDecide({ approvalId: approval.id, decision: "allow-once" }))
                .children(Icon(h, "check", 16), t("approval.allowOnce")),
              Button(h, "secondary")
                .disabled(deciding)
                .on("click", Message.ClickedDecide({ approvalId: approval.id, decision: "always-allow" }))
                .children(t("approval.alwaysAllow")),
              Button(h, "danger")
                .disabled(deciding)
                .on("click", Message.ClickedDecide({ approvalId: approval.id, decision: "deny" }))
                .children(Icon(h, "close", 16), t("approval.deny")),
            )
          : h.p
              .attr("role", "status")
              .class("mt-3 text-sm text-[var(--ink-2)]")
              .children(t("approval.waiting", { owner }))
        : null,
    )
}

/** Under a Bot reply: "3 steps" opens its Task thread. */
export const StepsChip = (h: H, model: Model, m: ChatMessage) => {
  const steps = model.store.steps[m.id]?.length ?? 0
  const count = Math.max(steps, m.replyCount)
  if (count === 0 && !m.streaming) return null
  return h.button
    .attr("type", "button")
    .class(
      "mt-1 inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-sm font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]",
    )
    .on("click", Message.ClickedOpenThread({ rootId: m.id }))
    .children(Icon(h, "wrench", 14), count === 0 ? t("thread.task") : t("steps.taskCount", { count }))
}

/** In a thread, under a Bot reply: its turn's steps, folded. Old data: a root reply's steps have no other turn. */
export const StepsDetails = (h: H, model: Model, m: ChatMessage) => {
  const steps = (model.store.threads[m.threadRootId ?? m.id] ?? []).filter(
    (s) => s.kind === "bot-step" && (s.botTurnId ? s.botTurnId === m.botTurnId : m.threadRootId === null),
  )
  if (steps.length === 0) return null
  return h.details.class("mt-1 rounded-xl border border-[var(--rule)]").children(
    h.summary
      .class("flex cursor-pointer items-center gap-1.5 px-3 py-1 text-sm font-medium text-[var(--accent)]")
      .children(
        Icon(h, "wrench", 14),
        h.span.children(t("message.steps", { count: steps.length })),
        m.streaming ? h.span.class("text-[var(--muted)]").children(t("message.working")) : null,
      ),
    h.ol
      .attr("aria-label", t("stepsList"))
      .class("pb-1")
      .children(steps.map((s) => StepRow(h, s))),
  )
}

export const StepRow = (h: H, m: ChatMessage) =>
  h.li
    .key(m.id)
    .class("flex items-start gap-2.5 px-4 py-1.5 text-sm")
    .children(
      h.span
        .class("mt-0.5 text-[var(--muted)]")
        .children(
          Icon(
            h,
            /^ran|^run/i.test(m.body)
              ? "terminal"
              : /^read/i.test(m.body)
                ? "file"
                : /^search/i.test(m.body)
                  ? "search"
                  : "wrench",
            15,
          ),
        ),
      h.span.attr("dir", "auto").class("text-[var(--ink-2)]").children(m.body),
    )
