import { botStateFor, myRunnerOf } from "@nawah/client"
import type {
  Approval,
  BotWithStatus,
  Message as ChatMessage,
  ModelSelection,
  Question,
  RuntimeMode,
} from "@nawah/contracts"
import { BotBadge, Button, Icon, type IconName, Select } from "@nawah/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Message } from "../../app/messages.ts"
import { Busy, type Model, type Sheet } from "../../app/model.ts"
import {
  answersOf,
  botOwnerId,
  botStateWords,
  directory,
  modelKey,
  noAutoProvider,
  projectDefaultMayLackAuto,
  pendingApprovalsFor,
  QUESTION_BODY,
  RUNTIME_MODES,
  runningTurn,
  timeLabel,
  todoProgress,
  whoOf,
} from "../../app/select.ts"
import { BotAvatar, PhotoError, PhotoMenu } from "../group/photo.ts"
import { ChatModeField } from "./chat.ts"
import { sameId } from "@nawah/client"
import type { ConversationView } from "@nawah/client"
import { iso, t } from "../../i18n.ts"
import { botOfChat } from "./mode.ts"
import { AccessTab, ActivityTab, BotTabs, RecipeTab } from "./access.ts"

type H = Html.H<Message>

const stateColor: Record<string, string> = {
  working: "text-[var(--accent)]",
  "needs-you": "text-[var(--warn)]",
  off: "text-[var(--muted)]",
  idle: "text-[var(--ok)]",
}

/** Where a Bot runs, in words: "Runs on: ali-laptop · nawah". */
export const runsOn = (model: Model, b: BotWithStatus) => {
  // Someone running the Bot on their own computer: theirs, with its project or the Bot's own folder.
  const mine = myRunnerOf(model.store, b.bot.id)
  if (mine)
    return t("runsOn", {
      machine: model.store.connectors.find((c) => c.id === mine.connectorId)?.name ?? t("runner.computer"),
      project: mine.t3ProjectName ?? t("runner.ownFolder"),
    })
  const machine = model.store.connectors.find((c) => c.id === b.bot.connectorId)?.name ?? t("common.ownersComputer")
  return t("runsOn", { machine, project: b.bot.t3ProjectName })
}

/** Bot chat header: the avatar ring is the state; state in words; where it runs; Stop while working. */
export const BotHeader = (h: H, model: Model, view: ConversationView, back: View.Input<Message>) => {
  const b = botOfChat(model, view.conversation.id)
  if (!b) return h.header.class("border-b border-[var(--rule)] px-4 py-3").children(back)
  const status = botStateFor(model.store, b.bot.id) ?? b.status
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
    // A "single" chat starts over (owner only); otherwise a new thread.
    b.bot.chatMode === "single"
      ? mine
        ? Button(h, "secondary")
            .class("h-8 px-3 max-md:px-2")
            .attr("title", t("botChat.newConversation"))
            .disabled(turn !== null)
            .on("click", Message.ClickedNewConversation({ conversationId: view.conversation.id }))
            .children(Icon(h, "edit", 16), h.span.class("max-md:sr-only").children(t("botChat.newConversation")))
        : null
      : Button(h, "secondary")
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
  // The owner, or someone running it on their own computer: their turns' approvals are theirs.
  if (!sameId(b.bot.ownerId, model.store.me?.person.id) && !myRunnerOf(model.store, b.bot.id)) return null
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

const dot = (h: H) => h.span.class("h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--accent)]")

/** Zen: while a Bot works, one quiet line with its latest step, not a bubble and a steps chip. */
export const WorkingRow = (h: H, model: Model, m: ChatMessage) => {
  const todos = model.store.todos[m.id] ?? []
  if (todos.length > 0) return TodoRow(h, todos)
  const last = model.store.steps[m.id]?.at(-1)
  return h.p
    .attrs({ role: "status", dir: "auto" })
    .class("flex max-w-full min-w-0 items-center gap-2 px-1 py-1 text-sm text-[var(--muted)]")
    .children(dot(h), h.span.class("truncate").children(last ? last.title : t("thinking")))
}

/** The working line with a to-do list: "2 of 5 · Run the tests"; opens to the whole checklist. */
const TodoRow = (h: H, todos: ReadonlyArray<{ readonly text: string; readonly status: string }>) => {
  const { done, total, now } = todoProgress(todos)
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
              .children(t("todo.progress", { done, total })),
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

/**
 * Who decides a card when its Bot runs on people's computers: the thread's starter, when that's someone other than the
 * owner (their turn ran on their computer). Null when the owner decides.
 */
const askerOf = (model: Model, m: ChatMessage, ownerId: string | null): string | null => {
  const bot = Object.values(model.store.conversations)
    .flatMap((c) => c.members.bots)
    .find((b) => sameId(b.bot.id, m.authorId))?.bot
  if (!bot || bot.runsOn === "owner" || m.threadRootId === null) return null
  const root =
    model.store.messages[m.conversationId]?.find((x) => x.id === m.threadRootId) ??
    model.store.threads[m.threadRootId]?.find((x) => x.id === m.threadRootId)
  return root && !root.authorId.startsWith("b_") && !sameId(root.authorId, ownerId) ? root.authorId : null
}

/** The approval card, shown only while open. The Bot owner decides; everyone else sees who they wait for. */
export const ApprovalCard = (h: H, model: Model, m: ChatMessage) => {
  const approval = m.ref ? model.store.approvals[m.ref] : undefined
  const dir = directory(model.store)
  const bot = whoOf(dir, m.authorId)
  const ownerId = botOwnerId(model.store, m.authorId)
  // A turn on the asker's own computer is theirs to decide (SPEC permissions §D): an approval I could load is mine.
  const mine =
    (ownerId !== null && sameId(ownerId, model.store.me?.person.id)) ||
    (approval !== undefined && myRunnerOf(model.store, m.authorId) !== null)
  const decider = askerOf(model, m, ownerId) ?? ownerId
  const owner = decider ? whoOf(dir, decider).name.split(" ")[0]! : t("approval.theOwner")
  // Only the owner can read an approval. Everyone else reads the card message, which the
  // server rewrites from "Needs approval" to "Allowed" / "Denied" / "Expired" once it closes.
  const questions = approval?.questions ?? null
  const asks = questions !== null || (approval === undefined && m.body === QUESTION_BODY)
  const openForOthers = approval === undefined && !mine && (m.body === "Needs approval" || m.body === QUESTION_BODY)
  const pending = approval ? approval.state === "pending" : openForOthers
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
              "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5",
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

/**
 * Under a Bot reply: its turn's steps, folded. In a thread they are its replies; a "single" chat's reply has them in
 * the main flow. Old data: a root reply's steps sit in its own thread and have no other turn.
 */
export const StepsDetails = (h: H, model: Model, m: ChatMessage) => {
  const flow = m.threadRootId === null ? (model.store.messages[m.conversationId] ?? []) : []
  const steps = [...(model.store.threads[m.threadRootId ?? m.id] ?? []), ...flow].filter(
    (s) => s.kind === "bot-step" && (s.botTurnId ? s.botTurnId === m.botTurnId : m.threadRootId === null),
  )
  // While the to-do line shows where the Bot is, a second "working" line would repeat it.
  if (steps.length === 0 || (m.streaming && (model.store.todos[m.id]?.length ?? 0) > 0)) return null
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
  const noAuto = noAutoProvider(o.runtimeMode, picked)
  const maybeNoAuto = projectDefaultMayLackAuto(o.runtimeMode, o.model, models)
  return h.div.class("flex flex-col gap-3").children(
    h.div.class("flex flex-col gap-1.5 text-sm font-medium").children(
      h.span.children(t("permissions.title")),
      h.div
        .attrs({ role: "radiogroup", "aria-label": t("permissions.title") })
        .class("grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-2)] p-1 sm:grid-cols-4")
        .children(
          RUNTIME_MODES.map((mode) =>
            h.button
              .key(mode)
              .attrs({ type: "button", role: "radio", "aria-checked": o.runtimeMode === mode ? "true" : "false" })
              .class(
                "flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-[13px]",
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
            .children(t("permissions.noAuto", { provider: noAuto }))
        : maybeNoAuto
          ? h.p
              .attr("role", "note")
              .class("rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-xs font-normal text-[var(--ink)]")
              .children(t("permissions.noAutoDefault"))
          : null,
    ),
    Select(h, {
      key: "bot.model",
      label: t("model.title"),
      value: picked ? modelKey(picked.selection) : DEFAULT,
      options: [
        { value: DEFAULT, label: t("model.projectDefault") },
        ...models.map((x) => ({ value: modelKey(x.selection), label: `${x.label} · ${x.provider}` })),
      ],
      ...selectState(model, "bot.model"),
      onPick: (v) => o.change("model", v === DEFAULT ? "" : v),
    }),
  )
}

/** The Model option for "no model": a Select value can't be empty. */
const DEFAULT = "default"

/** The open state of the Select with this key, and the messages that change it. */
export const selectState = (model: Model, key: string) => ({
  open: model.ui.selectOpen === key,
  onOpen: Message.OpenedSelect({ key }),
  onClose: Message.ClosedSelect(),
})

/** "In Groups, reply when", for New Bot and Bot settings. */
export const ReplyWhenField = (h: H, model: Model, key: string, value: string, change: (value: string) => Message) =>
  Select(h, {
    key,
    label: t("new.replyWhen"),
    value,
    options: [
      { value: "mention", label: t("new.replyMention") },
      { value: "mention-or-reply", label: t("new.replyMentionOrReply") },
    ],
    ...selectState(model, key),
    onPick: change,
  })

const fieldClass =
  "h-9 w-full rounded-md border border-[var(--rule)] bg-transparent px-3 text-sm font-normal shadow-xs outline-none focus-visible:border-[var(--accent)] focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)]"

/**
 * Bot settings: the photo (camera badge, View / Change / Remove) beside the name, how it replies and runs, what it
 * may always do, and Delete. The body scrolls; Cancel / Save stay in a footer at the bottom.
 */
export const BotSettingsDialog = (h: H, model: Model, s: Extract<Sheet, { _tag: "BotSettings" }>) => {
  const bot = model.store.bots.find((b) => b.bot.id === s.botId)?.bot
  const tab = s.tab ?? "general"
  return h.div
    .class("flex flex-col")
    .children(
      BotTabs(h, model, s),
      tab === "general" || !bot
        ? GeneralTab(h, model, s)
        : tab === "recipe"
          ? RecipeTab(h, model, s, bot)
          : tab === "access"
            ? AccessTab(h, model, s, bot)
            : ActivityTab(h, model, s, bot),
    )
}

const GeneralTab = (h: H, model: Model, s: Extract<Sheet, { _tag: "BotSettings" }>) => {
  const rules = model.store.rules[s.botId] ?? []
  const bot = model.store.bots.find((b) => b.bot.id === s.botId)?.bot
  const err = model.ui.photoError
  const hasPhoto = bot?.photoUpdatedAt != null
  return h.form
    .attr("aria-label", t("title.botSettings"))
    .class("flex flex-col")
    .on("submit", Message.SubmittedBotSettings(), { preventDefault: true })
    .children(
      h.div.class("flex flex-col gap-5 p-5").children(
        h.div.class("flex items-center gap-4").children(
          bot
            ? PhotoMenu(h, {
                avatar: BotAvatar(h, model, bot, { size: 72, alt: t("groupPhoto", { name: bot.displayName }) }),
                open: model.ui.photoMenu,
                toggle: Message.ToggledPhotoMenu(),
                close: Message.ClosedPhotoMenu(),
                pick: (files) => Message.PickedAccountPhoto({ botId: bot.id, files }),
                view: hasPhoto ? Message.ClickedViewBotPhoto({ botId: bot.id }) : null,
                remove: hasPhoto ? Message.ClickedRemoveAccountPhoto({ botId: bot.id }) : null,
              })
            : null,
          h.label.class("flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium").children(
            t("new.name"),
            h.input
              .attrs({ maxlength: "60", dir: "auto" })
              .class(fieldClass)
              .value(s.displayName)
              .on("input", ({ value }) => Message.ChangedBotSetting({ field: "displayName", value })),
          ),
        ),
        PhotoError(h, err?.botId === s.botId ? err.reason : null),
        ReplyWhenField(h, model, "bot.replyIn", s.replyIn, (value) =>
          Message.ChangedBotSetting({ field: "replyIn", value }),
        ),
        ChatModeField(h, s.chatMode, (value) => Message.ChangedBotSetting({ field: "chatMode", value })),
        BotRunFields(h, model, {
          connectorId: bot?.connectorId ?? "",
          runtimeMode: s.runtimeMode,
          model: s.model,
          change: (field, value) => Message.ChangedBotSetting({ field, value }),
        }),
        h.section.attr("aria-label", t("approval.alwaysAllowed")).children(
          h.h3.class("mb-1 text-sm font-semibold").children(t("approval.alwaysAllowed")),
          h.p.class("mb-2 text-xs text-[var(--muted)]").children(t("botSettings.alwaysHint")),
          rules.length === 0
            ? h.p.class("text-sm text-[var(--muted)]").children(t("botSettings.nothing"))
            : h.ul.class("flex flex-col divide-y divide-[var(--rule)]").children(
                rules.map((r) =>
                  h.li
                    .key(r.id)
                    .class("flex items-center gap-2 py-2")
                    .children(
                      h.span.class("rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-xs").children(r.tool),
                      r.pattern
                        ? h.code
                            .attr("dir", "ltr")
                            .class("min-w-0 flex-1 truncate text-start font-mono text-xs")
                            .children(r.pattern)
                        : h.span.class("min-w-0 flex-1 text-xs text-[var(--muted)]").children(t("botSettings.any")),
                      Button(h, "danger")
                        .class("h-7 px-2 text-xs")
                        .attr(
                          "aria-label",
                          t("botSettings.removeRule", { tool: r.tool, pattern: r.pattern ?? "" }).trim(),
                        )
                        .on("click", Message.ClickedRemoveRule({ botId: s.botId, ruleId: r.id }))
                        .children(t("common.remove")),
                    ),
                ),
              ),
        ),
        h.div.class("border-t border-[var(--rule)] pt-4").children(
          Button(h, "danger")
            .on("click", Message.ClickedDeleteBot({ botId: s.botId }))
            .children(Icon(h, "trash", 15), t("botSettings.delete")),
        ),
      ),
      h.footer
        .class(
          "sticky bottom-0 z-10 flex justify-end gap-2 border-t border-[var(--rule)] bg-[var(--bg)] px-5 py-3 max-md:pb-[max(12px,env(safe-area-inset-bottom))]",
        )
        .children(
          Button(h, "secondary").on("click", Message.ClosedSheet()).children(t("common.cancel")),
          Button(h, "primary")
            .attr("type", "submit")
            .disabled(s.displayName.trim() === "")
            .children(t("common.save")),
        ),
    )
}
