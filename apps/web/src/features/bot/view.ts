import type { BotWithStatus, Message as ChatMessage } from "@nawah/contracts"
import { BotBadge, Button, Icon } from "@nawah/ui"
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
import { BotAvatar } from "../group/photo.ts"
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
    BotAvatar(h, model, b.bot, { size: 48, ring: status.state, dot: status.state }),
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

const CLOSED_BODIES = new Set(["Allowed", "Always allowed", "Denied", "Expired"])

/** Zen: a decided approval leaves the timeline. Before approvals.get answers, the server-rewritten body tells. */
export const approvalClosed = (model: Model, m: ChatMessage) => {
  if (m.kind !== "approval") return false
  const a = m.ref ? model.store.approvals[m.ref] : undefined
  return a ? a.state !== "pending" : CLOSED_BODIES.has(m.body)
}

/** Zen: while a Bot works, one quiet line with its latest step, not a bubble and a steps chip. */
export const WorkingRow = (h: H, model: Model, m: ChatMessage) => {
  const last = model.store.steps[m.id]?.at(-1)
  return h.p
    .attrs({ role: "status", dir: "auto" })
    .class("flex max-w-full min-w-0 items-center gap-2 px-1 py-1 text-sm text-[var(--muted)]")
    .children(
      h.span.class("h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--accent)]"),
      h.span.class("truncate").children(last ? last.title : t("thinking")),
    )
}

/** The approval card, shown only while open. The Bot owner decides; everyone else sees who they wait for. */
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
      "mt-1 max-w-xl overflow-hidden rounded-xl border bg-[var(--surface)] shadow-sm",
      pending ? "border-[color-mix(in_srgb,var(--warn)_45%,transparent)]" : "border-[var(--rule)]",
    )
    .children(
      // Header: status on the start, the tool kind as a badge on the end.
      h.div
        .class("flex items-center gap-2 px-4 pt-3 text-xs font-medium")
        .children(
          h.span
            .class(
              "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5",
              pending ? "bg-[var(--warn-soft)] text-[var(--warn)]" : "text-[var(--muted)]",
            )
            .children(
              Icon(h, "shield", 13),
              pending
                ? mine
                  ? t("inbox.approval")
                  : t("approval.needsOwnersOk", { owner })
                : mine
                  ? t("approval.approval")
                  : t("approval.ownersApproval", { owner }),
            ),
          approval
            ? h.span
                .attr("dir", "ltr")
                .class(
                  "ms-auto rounded-md border border-[var(--rule)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--muted)]",
                )
                .children(approval.tool)
            : null,
        ),
      // Body: who asks, then what, wrapped in a code block so long commands stay inside.
      h.div
        .class("px-4 pt-2 pb-3")
        .children(
          h.p
            .class("text-sm font-medium text-[var(--ink-2)]")
            .children(
              approval
                ? t("approval.wantsTo", { bot: iso(bot.name) })
                : mine
                  ? t("approval.askedYours", { bot: iso(bot.name) })
                  : t("approval.askedOwners", { bot: iso(bot.name), owner: iso(owner) }),
            ),
          approval
            ? h.pre
                .attr("dir", "ltr")
                .class(
                  "mt-2 max-h-40 overflow-auto rounded-lg border border-[var(--rule)] bg-[var(--bg)] px-3 py-2 font-mono text-[13px] leading-relaxed break-all whitespace-pre-wrap text-[var(--ink)]",
                )
                .children(approval.summary)
            : null,
          approval?.detail
            ? h.p
                .attr("dir", "ltr")
                .class("mt-2 font-mono text-xs break-all text-[var(--muted)]")
                .children(approval.detail)
            : null,
        ),
      // Footer: the decision. Deny on the start, the safe default last on the end.
      pending && (approval || !mine)
        ? mine && approval
          ? h.div
              .class(
                "flex flex-wrap items-center gap-2 border-t border-[var(--rule)] bg-[var(--surface-2)] px-4 py-2.5",
              )
              .children(
                Button(h, "danger")
                  .disabled(deciding)
                  .on("click", Message.ClickedDecide({ approvalId: approval.id, decision: "deny" }))
                  .children(Icon(h, "close", 16), t("approval.deny")),
                h.span.class("flex-1"),
                Button(h, "secondary")
                  .disabled(deciding)
                  .on("click", Message.ClickedDecide({ approvalId: approval.id, decision: "always-allow" }))
                  .children(t("approval.alwaysAllow")),
                Button(h, "primary")
                  .disabled(deciding)
                  .on("click", Message.ClickedDecide({ approvalId: approval.id, decision: "allow-once" }))
                  .children(Icon(h, "check", 16), t("approval.allowOnce")),
              )
          : h.p
              .attr("role", "status")
              .class("border-t border-[var(--rule)] bg-[var(--surface-2)] px-4 py-2.5 text-sm text-[var(--ink-2)]")
              .children(t("approval.waiting", { owner }))
        : null,
    )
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
