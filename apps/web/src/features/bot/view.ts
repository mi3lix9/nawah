import type {
  Approval,
  BotWithStatus,
  Message as ChatMessage,
  ModelSelection,
  Question,
  RuntimeMode,
} from "@nawah/contracts"
import { BotBadge, Button, Icon, type IconName } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model } from "../../app/model.ts"
import {
  answersOf,
  botOwnerId,
  botStateWords,
  directory,
  modelKey,
  pendingApprovalsFor,
  RUNTIME_MODES,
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

const CLOSED_BODIES = new Set(["Allowed", "Always allowed", "Denied", "Expired", "Answered"])
/** The card message's body while a question waits (the server hides the questions from everyone but the owner). */
const QUESTION_BODY = "Asks a question"

/** Zen: a decided approval leaves the timeline. Before approvals.get answers, the server-rewritten body tells. */
export const approvalClosed = (model: Model, m: ChatMessage) => {
  if (m.kind !== "approval") return false
  const a = m.ref ? model.store.approvals[m.ref] : undefined
  return a ? a.state !== "pending" : CLOSED_BODIES.has(m.body)
}

/** Zen: while a Bot works, one quiet line with its latest step, not a bubble and a steps chip. */
export const WorkingRow = (h: H, model: Model, m: ChatMessage) => {
  const todos = model.store.todos[m.id] ?? []
  if (todos.length > 0) return TodoRow(h, todos)
  const last = model.store.steps[m.id]?.at(-1)
  return h.p
    .attrs({ role: "status", dir: "auto" })
    .class("flex max-w-full min-w-0 items-center gap-2 px-1 py-1 text-sm text-[var(--muted)]")
    .children(
      h.span.class("h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--accent)]"),
      h.span.class("truncate").children(last ? last.title : t("thinking")),
    )
}

const dot = (h: H) => h.span.class("h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--accent)]")

/** The working line with a to-do list: "2 of 5 · Run the tests"; opens to the whole checklist. */
const TodoRow = (h: H, todos: ReadonlyArray<{ readonly text: string; readonly status: string }>) => {
  const done = todos.filter((i) => i.status === "completed").length
  const now = todos.find((i) => i.status === "running") ?? todos.find((i) => i.status === "pending")
  return h.div
    .attrs({ role: "status", dir: "auto" })
    .class("max-w-full min-w-0 px-1 py-1 text-sm text-[var(--muted)]")
    .children(
      h.details.class("group").children(
        h.summary
          .class("flex cursor-pointer list-none items-center gap-2 rounded-md [&::-webkit-details-marker]:hidden")
          .children(
            dot(h),
            h.span
              .class("shrink-0 font-medium text-[var(--ink-2)] tabular-nums")
              .children(t("todo.progress", { done, total: todos.length })),
            now ? h.span.class("truncate").children(now.text) : null,
            h.span.class("transition-transform group-open:rotate-180").children(Icon(h, "chevronDown", 14)),
          ),
        h.ol
          .attr("aria-label", t("todo.list"))
          .class("mt-1.5 flex flex-col gap-1 border-s border-[var(--rule)] ps-3")
          .children(
            todos.map((i, n) =>
              h.li
                .key(String(n))
                .class(
                  "flex items-start gap-2",
                  i.status === "completed" && "text-[var(--muted)] line-through",
                  i.status === "running" && "font-medium text-[var(--accent)]",
                )
                .children(
                  h.span
                    .class(
                      "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                      i.status === "completed"
                        ? "border-[var(--ok)] bg-[var(--ok)] text-[var(--bg)]"
                        : i.status === "running"
                          ? "border-[var(--accent)]"
                          : "border-[var(--rule-strong)]",
                    )
                    .children(
                      i.status === "completed"
                        ? Icon(h, "check", 11)
                        : i.status === "running"
                          ? h.span.class("h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]")
                          : null,
                    ),
                  h.span.children(i.text),
                ),
            ),
          ),
      ),
    )
}

/** The owner's answer form: each question's options as radios (or checkboxes), and free text when allowed. */
const QuestionForm = (h: H, model: Model, approval: Approval, questions: ReadonlyArray<Question>, mine: boolean) => {
  const draft = model.ui.answering[approval.id] ?? {}
  const busy = model.ui.busy.includes(Busy.decide(approval.id))
  return questions.map((q) => {
    const d = draft[q.id]
    return h.div
      .key(q.id)
      .attrs({ role: "group", "aria-label": q.question })
      .class("mt-3 first:mt-2")
      .children(
        h.p
          .attr("dir", "auto")
          .class("text-[11px] font-semibold tracking-wide text-[var(--muted)] uppercase")
          .children(q.header),
        h.p.attr("dir", "auto").class("mt-0.5 text-sm font-medium text-[var(--ink)]").children(q.question),
        mine
          ? h.div
              .attr("role", q.multiSelect ? "group" : "radiogroup")
              .attr("aria-label", q.header)
              .class("mt-2 flex flex-col gap-1.5")
              .children(
                q.options.map((o) => {
                  const value = o.value ?? o.label
                  const on = d?.picked.includes(value) ?? false
                  return h.button
                    .key(value)
                    .attrs({
                      type: "button",
                      role: q.multiSelect ? "checkbox" : "radio",
                      "aria-checked": on ? "true" : "false",
                    })
                    .disabled(busy)
                    .class(
                      "flex items-start gap-2.5 rounded-lg border px-3 py-2 text-start text-sm",
                      on
                        ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                        : "border-[var(--rule)] hover:bg-[var(--hover)]",
                    )
                    .on("click", Message.PickedAnswer({ approvalId: approval.id, questionId: q.id, value }))
                    .children(
                      h.span
                        .class(
                          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border",
                          q.multiSelect ? "rounded" : "rounded-full",
                          on
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--bg)]"
                            : "border-[var(--rule-strong)]",
                        )
                        .children(
                          on
                            ? q.multiSelect
                              ? Icon(h, "check", 11)
                              : h.span.class("h-1.5 w-1.5 rounded-full bg-[var(--bg)]")
                            : null,
                        ),
                      h.span
                        .attr("dir", "auto")
                        .class("min-w-0")
                        .children(
                          h.span.class("block font-medium").children(o.label),
                          o.description
                            ? h.span.class("block text-xs text-[var(--muted)]").children(o.description)
                            : null,
                        ),
                    )
                }),
                q.allowCustomAnswer
                  ? h.input
                      .attrs({ "aria-label": t("question.custom"), placeholder: t("question.custom"), dir: "auto" })
                      .disabled(busy)
                      .class(
                        "h-9 rounded-lg border border-[var(--rule)] bg-[var(--bg)] px-3 text-sm outline-none focus:border-[var(--accent)]",
                      )
                      .value(d?.custom ?? "")
                      .on("input", ({ value }) =>
                        Message.TypedAnswer({ approvalId: approval.id, questionId: q.id, text: value }),
                      )
                  : null,
              )
          : null,
      )
  })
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
  const questions = approval?.questions ?? null
  const asks = questions !== null || (approval === undefined && m.body === QUESTION_BODY)
  const openForOthers = approval === undefined && !mine && (m.body === "Needs approval" || m.body === QUESTION_BODY)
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
                  ? asks
                    ? t("question.question")
                    : t("inbox.approval")
                  : asks
                    ? t("question.ownersQuestion", { owner })
                    : t("approval.needsOwnersOk", { owner })
                : mine
                  ? t("approval.approval")
                  : t("approval.ownersApproval", { owner }),
            ),
          approval && !asks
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
              asks
                ? approval || mine
                  ? t("question.asks", { bot: iso(bot.name) })
                  : t("question.asked", { bot: iso(bot.name), owner: iso(owner) })
                : approval
                  ? t("approval.wantsTo", { bot: iso(bot.name) })
                  : mine
                    ? t("approval.askedYours", { bot: iso(bot.name) })
                    : t("approval.askedOwners", { bot: iso(bot.name), owner: iso(owner) }),
            ),
          approval && questions ? QuestionForm(h, model, approval, questions, mine) : null,
          approval && !questions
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
                questions
                  ? [
                      h.span.class("flex-1"),
                      Button(h, "primary")
                        .disabled(deciding || answersOf(questions, model.ui.answering[approval.id]) === null)
                        .on("click", Message.SubmittedAnswers({ approvalId: approval.id }))
                        .children(Icon(h, "send", 16), t("question.submit")),
                    ]
                  : [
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
                    ],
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

const MODE_ICONS: Record<RuntimeMode, IconName> = {
  "approval-required": "lock",
  "auto-accept-edits": "edit",
  auto: "shieldCheck",
  "full-access": "shieldOff",
}

/**
 * Permissions and model, for New Bot and Bot settings. The note mirrors the connector's rule:
 * a provider without "auto" runs an Auto Bot with full access.
 */
export const BotRunFields = (
  h: H,
  model: Model,
  o: {
    readonly connectorId: string
    readonly runtimeMode: RuntimeMode
    readonly model: ModelSelection | null
    readonly change: (field: "runtimeMode" | "model", value: string) => Message
  },
) => {
  const models = model.store.models[o.connectorId] ?? []
  const picked = models.find((x) => modelKey(x.selection) === modelKey(o.model))
  const noAuto =
    o.runtimeMode === "auto" &&
    picked !== undefined &&
    picked.runtimeModes.length > 0 &&
    !picked.runtimeModes.includes("auto")
  return h.div.class("flex flex-col gap-3").children(
    h.div.class("flex flex-col gap-1.5 text-sm font-medium").children(
      h.span.children(t("permissions.title")),
      h.div
        .attrs({ role: "radiogroup", "aria-label": t("permissions.title") })
        .class("grid grid-cols-2 gap-1 rounded-xl bg-[var(--surface-2)] p-1 sm:grid-cols-4")
        .children(
          RUNTIME_MODES.map((mode) =>
            h.button
              .key(mode)
              .attrs({ type: "button", role: "radio", "aria-checked": o.runtimeMode === mode ? "true" : "false" })
              .class(
                "flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[13px]",
                o.runtimeMode === mode
                  ? "bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-sm"
                  : "text-[var(--ink-2)] hover:bg-[var(--hover)]",
              )
              .on("click", o.change("runtimeMode", mode))
              .children(Icon(h, MODE_ICONS[mode], 15), t(`permissions.${mode}`)),
          ),
        ),
      h.p.class("text-xs font-normal text-[var(--muted)]").children(t(`permissions.${o.runtimeMode}.hint`)),
      noAuto
        ? h.p
            .attr("role", "note")
            .class("rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-xs font-normal text-[var(--ink)]")
            .children(t("permissions.noAuto", { provider: picked.provider }))
        : null,
    ),
    h.label.class("flex flex-col gap-1 text-sm font-medium").children(
      t("model.title"),
      h.select
        .attr("aria-label", t("model.title"))
        .class(
          "h-10 w-full rounded-xl border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]",
        )
        .on("change", ({ value }) => o.change("model", value))
        .children(
          h.option
            .attr("value", "")
            .selected(o.model === null)
            .children(t("model.projectDefault")),
          models.map((x) =>
            h.option
              .attr("value", modelKey(x.selection))
              .selected(picked === x)
              .children(`${x.label} · ${x.provider}`),
          ),
        ),
    ),
  )
}
