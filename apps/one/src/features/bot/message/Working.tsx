// A Bot reply's working line, to-do list and steps: apps/web/src/features/bot/view.ts WorkingRow, TodoRow, StepsDetails.
import { bodyWords, type Store, todoProgress, toolStepWords } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { useState } from "react"
import { t } from "../../../i18n.ts"
import { cn, Icon } from "../../../ui/index.ts"

const Dot = () => <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--accent)]" />

/** The working line with a to-do list: "2 of 5 · Run the tests"; opens to the whole checklist. */
const TodoRow = ({ todos }: { todos: ReadonlyArray<{ readonly text: string; readonly status: string }> }) => {
  const [open, setOpen] = useState(false)
  const { done, total, now } = todoProgress(todos)
  return (
    <div role="status" dir="auto" className="max-w-full min-w-0 px-1 py-1 text-sm text-[var(--muted)]">
      <button
        type="button"
        aria-expanded={open}
        className="flex cursor-pointer items-center gap-2 rounded-md text-start"
        onClick={() => setOpen(!open)}
      >
        <Dot />
        <span className="shrink-0 font-medium text-[var(--ink-2)] tabular-nums">
          {t("todo.progress", { done, total })}
        </span>
        {now ? <span className="truncate">{now.text}</span> : null}
        <span className={cn("flex transition-transform", open && "rotate-180")}>
          <Icon name="chevronDown" size={14} />
        </span>
      </button>
      {open ? (
        <ol aria-label={t("todo.list")} className="mt-1.5 flex flex-col gap-1 border-s border-[var(--rule)] ps-3">
          {todos.map((i, n) => (
            <li
              key={n}
              className={cn(
                "flex items-start gap-2",
                i.status === "completed" && "text-[var(--muted)] line-through",
                i.status === "running" && "font-medium text-[var(--accent)]",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                  i.status === "completed"
                    ? "border-[var(--ok)] bg-[var(--ok)] text-[var(--bg)]"
                    : i.status === "running"
                      ? "border-[var(--accent)]"
                      : "border-[var(--rule-strong)]",
                )}
              >
                {i.status === "completed" ? (
                  <Icon name="check" size={11} />
                ) : i.status === "running" ? (
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]" />
                ) : null}
              </span>
              <span>{i.text}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  )
}

/** Zen: while a Bot works, one quiet line with its latest step, not a bubble and a steps chip. */
export const WorkingRow = ({ m, store }: { m: Message; store: Store }) => {
  const todos = store.todos[m.id] ?? []
  if (todos.length > 0) return <TodoRow todos={todos} />
  const last = store.steps[m.id]?.at(-1)
  return (
    <p
      role="status"
      dir="auto"
      className="flex max-w-full min-w-0 items-center gap-2 px-1 py-1 text-sm text-[var(--muted)]"
    >
      <Dot />
      <span className="truncate">{last ? (toolStepWords(last.kind, last.title) ?? last.title) : t("thinking")}</span>
    </p>
  )
}

const stepIcon = (body: string) =>
  /^ran|^run/i.test(body) ? "terminal" : /^read/i.test(body) ? "file" : /^search/i.test(body) ? "search" : "wrench"

export const StepRow = ({ m }: { m: Message }) => (
  <li className="flex items-start gap-2.5 px-4 py-1.5 text-sm">
    <span className="mt-0.5 flex text-[var(--muted)]">
      <Icon name={stepIcon(m.body)} size={15} />
    </span>
    <span dir="auto" className="text-[var(--ink-2)]">
      {bodyWords(m)}
    </span>
  </li>
)

/**
 * Under a Bot reply: its turn's steps, folded. In a thread they are its replies; a "single" chat's reply has them in
 * the main flow. Old data: a root reply's steps sit in its own thread and have no other turn.
 */
export const StepsDetails = ({ m, store }: { m: Message; store: Store }) => {
  const [open, setOpen] = useState(false)
  const flow = m.threadRootId === null ? (store.messages[m.conversationId] ?? []) : []
  const steps = [...(store.threads[m.threadRootId ?? m.id] ?? []), ...flow].filter(
    (s) => s.kind === "bot-step" && (s.botTurnId ? s.botTurnId === m.botTurnId : m.threadRootId === null),
  )
  // While the to-do line shows where the Bot is, a second "working" line would repeat it.
  if (steps.length === 0 || (m.streaming && (store.todos[m.id]?.length ?? 0) > 0)) return null
  return (
    <div className="mt-1 rounded-xl border border-[var(--rule)]">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-1.5 px-3 py-1 text-sm font-medium text-[var(--accent)]"
        onClick={() => setOpen(!open)}
      >
        <Icon name="wrench" size={14} />
        <span className="shrink-0 whitespace-nowrap">{t("message.steps", { count: steps.length })}</span>
        {m.streaming ? (
          <span className="shrink-0 whitespace-nowrap text-[var(--muted)]">{t("message.working")}</span>
        ) : null}
      </button>
      {open ? (
        <ol aria-label={t("stepsList")} className="pb-1">
          {steps.map((s) => (
            <StepRow key={s.id} m={s} />
          ))}
        </ol>
      ) : null}
    </div>
  )
}
