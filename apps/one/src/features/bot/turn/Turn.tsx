// What is drawn inside a Bot's reply: one line that says where it is, its steps, its text, and how it ended. The line is
// there from the first second and keeps its height, so the bubble only ever grows at its end.
import {
  bodyWords,
  type Store,
  splitBlocks,
  todoProgress,
  toolStepWords,
  turnEnd,
  whoOf,
  directory,
  parseMarkdown,
  QUESTION_BODY,
} from "@nawah/client"
import type { Message, TodoItem } from "@nawah/contracts"
import { memo, type ReactNode, useState } from "react"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { Button, cn, Icon, type IconName, pressRow } from "../../../ui/index.ts"
import { ringInside } from "../../../ui/press.ts"
import { sendText, threadKey } from "../../conversation/composer/send.ts"
import { cardOf, isLatest, ownerOf, stepsOf } from "./steps.ts"

/** Something is going on: a dot that breathes. */
export const Live = () => <span aria-hidden="true" className="turn-live h-2 w-2 shrink-0 rounded-pill bg-bot" />

/** A quiet box inside a bubble with what to do next. */
export const Note = ({ icon = "info", children }: { icon?: IconName; children: ReactNode }) => (
  <div className="flex items-start gap-3 rounded-control bg-warn-soft px-4 py-3 text-sub text-ink">
    <Icon name={icon} size={20} className="mt-px text-warn" />
    <div className="flex min-w-0 flex-1 flex-col gap-0.5 wrap-anywhere">{children}</div>
  </div>
)

const STEP_ICONS: ReadonlyArray<readonly [RegExp, IconName]> = [
  [/^(ran|run|allowed)\b/i, "terminal"],
  [/^(read|opened|edited|wrote)\b/i, "file"],
  [/^search/i, "search"],
]
const stepIcon = (m: Message): IconName =>
  m.ref === "error"
    ? "info"
    : m.ref === "command"
      ? "terminal"
      : m.ref === "file"
        ? "file"
        : m.ref === "search"
          ? "search"
          : (STEP_ICONS.find(([words]) => words.test(m.body))?.[1] ?? "wrench")

const Steps = ({ steps }: { steps: ReadonlyArray<Message> }) => (
  <ol aria-label={t("stepsList")} className="m-0 flex list-none flex-col border-y border-glass-border p-0 py-1">
    {steps.map((s) => (
      <li key={s.id} className="flex min-h-9 items-center gap-3 py-1 text-sub">
        <Icon name={stepIcon(s)} size={18} className={s.ref === "error" ? "text-warn" : "text-muted"} />
        <span dir="auto" className="min-w-0 flex-1 wrap-anywhere">
          {bodyWords(s)}
        </span>
      </li>
    ))}
  </ol>
)

const Todos = ({ todos }: { todos: ReadonlyArray<TodoItem> }) => {
  const { done, total } = todoProgress(todos)
  return (
    <>
      <div aria-hidden="true" className="flex h-1.5 overflow-hidden rounded-pill bg-rule">
        <span className="rounded-pill bg-ok" style={{ width: `${(done / total) * 100}%` }} />
      </div>
      <ol aria-label={t("todo.list")} className="m-0 flex list-none flex-col p-0">
        {todos.map((i, n) => (
          <li key={n} className="flex min-h-9 items-center gap-3 text-sub">
            <span className="flex w-5 shrink-0 justify-center">
              {i.status === "completed" ? (
                <Icon name="check" size={18} className="text-ok" />
              ) : i.status === "running" ? (
                <Live />
              ) : (
                <span className="h-4 w-4 rounded-pill border-2 border-control" />
              )}
            </span>
            <span
              dir="auto"
              className={cn("min-w-0 flex-1 wrap-anywhere", i.status === "completed" && "text-muted line-through")}
            >
              {i.text}
            </span>
          </li>
        ))}
      </ol>
    </>
  )
}

/** Where the turn is: the words, the count at the end, and its picture. null: a finished answer without a step. */
const lineOf = (store: Store, m: Message, steps: number) => {
  const todos = store.todos[m.id] ?? []
  if (m.streaming) {
    const count = todos.length > 0 ? null : steps > 0 ? t("turn.stepsDone", { count: steps }) : null
    const card = cardOf(store, m)
    if (card) {
      const { mine, owner } = ownerOf(store, m.authorId)
      const asks = card.body === QUESTION_BODY || store.approvals[card.ref ?? ""]?.questions != null
      const words = mine ? t(asks ? "turn.waitsAnswer" : "turn.waitsOk") : t("turn.waitsOwner", { owner })
      return { icon: "shield" as const, words, count, strong: true, warn: true }
    }
    if (todos.length > 0) {
      const { done, total, now } = todoProgress(todos)
      const words = now?.text ?? t("turn.writing")
      return { icon: null, words, count: t("turn.progress", { done, total }), strong: true }
    }
    if (m.body !== "") return { icon: null, words: t("turn.writing"), count, strong: true }
    const last = store.steps[m.id]?.at(-1)
    if (last) return { icon: null, words: toolStepWords(last.kind, last.title) ?? last.title, count, strong: true }
    const bot = iso(whoOf(directory(store), m.authorId).name)
    return { icon: null, words: t("turn.starting", { bot }), count, strong: false }
  }
  const { how } = turnEnd(m)
  if (how === "done")
    return steps === 0
      ? null
      : { icon: "checkCheck" as const, words: t("turn.did", { count: steps }), count: null, strong: false }
  if (how === "stopped")
    return {
      icon: "stop" as const,
      words: steps > 0 ? t("turn.stoppedAfter", { count: steps }) : t("turn.stopped"),
      count: null,
      strong: false,
    }
  return {
    icon: "info" as const,
    words: t(how === "not-started" ? "turn.notStarted" : "turn.failed"),
    count: steps > 0 ? t("turn.stepsDone", { count: steps }) : null,
    strong: true,
    warn: true,
  }
}

export const TurnStatus = ({ m, store }: { m: Message; store: Store }) => {
  const [open, setOpen] = useState(false)
  const steps = stepsOf(store, m)
  const todos = store.todos[m.id] ?? []
  const line = lineOf(store, m, steps.length)
  if (!line) return null
  const inner = (
    <>
      {line.icon ? <Icon name={line.icon} size={18} className={line.warn ? "text-warn" : undefined} /> : <Live />}
      <span
        role="status"
        // Its answer is said once it is whole, and what it asks (../../announce): not each step on the way.
        aria-live="off"
        dir="auto"
        className={cn(
          "min-w-0 flex-1 leading-tight wrap-anywhere",
          line.strong ? "font-semibold text-ink" : "font-medium",
        )}
      >
        {line.words}
      </span>
      {line.count ? <span className="shrink-0 tabular-nums">{line.count}</span> : null}
    </>
  )
  const box = "flex min-h-hit w-full items-center gap-2 text-start text-sub text-muted"
  const shows = steps.length > 0 || todos.length > 0
  return (
    <div data-turn="" className="flex flex-col gap-1">
      {/* The same element with and without steps: the first one must not take the focus or the place away. */}
      <button
        type="button"
        disabled={!shows}
        {...(shows ? { "aria-expanded": open } : {})}
        className={cn(box, "rounded-control", pressRow, ringInside)}
        onClick={() => setOpen(!open)}
      >
        {inner}
        {shows ? (
          <Icon
            name="chevronDown"
            size={18}
            className={cn("transition-transform duration-snappy", open && "rotate-180")}
          />
        ) : null}
      </button>
      {open && todos.length > 0 ? <Todos todos={todos} /> : null}
      {open && steps.length > 0 ? <Steps steps={steps} /> : null}
    </div>
  )
}

/** One piece of the text. It is parsed and drawn again only when it changed: while a long answer arrives, the last one. */
const Piece = memo(
  ({ text, names, draw }: PieceProps) => <>{draw(parseMarkdown(text, names))}</>,
  (a, b) => a.text === b.text && a.look === b.look,
)
interface PieceProps {
  readonly text: string
  readonly names: ReadonlyArray<string>
  /** What else the drawing depends on (its mentions), as one string. */
  readonly look: string
  readonly draw: (blocks: ReturnType<typeof parseMarkdown>) => ReactNode
}

/** The Bot's own words, without the server's line about the end. */
export const TurnText = ({
  m,
  names,
  draw,
  waits,
}: {
  m: Message
  /** It waits for an answer: nothing is being written. */
  waits: boolean
} & Pick<PieceProps, "names" | "draw">) => {
  const { said } = turnEnd(m)
  if (said === "") return null
  const look = `${names.join()} ${m.mentions.length}`
  // Stickers are found by their place in the whole text, so that one isn't cut.
  if (m.stickers.length > 0) return <>{draw(parseMarkdown(said, names, m.stickers))}</>
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", m.streaming && !waits && "turn-caret")}>
      {splitBlocks(said).map((text, i) => (
        // Pieces are only added at the end, so their place names them.
        <div key={i} dir="auto" className="flex min-w-0 flex-col gap-1.5">
          <Piece text={text} names={names} look={look} draw={draw} />
        </div>
      ))}
    </div>
  )
}

/** After a turn that didn't finish: what happened, what to do, and the button for it. */
export const TurnEnd = ({ m, store }: { m: Message; store: Store }) => {
  const session = useSession()
  const { how, why } = turnEnd(m)
  if (how === "done") return null
  const { mine, owner, computer } = ownerOf(store, m.authorId)
  const next = {
    stopped: t("turn.stoppedNext"),
    offline: mine ? t("turn.offlineMine", { computer }) : t("turn.offlineTheirs", { owner }),
    restarted: t("turn.restartedNext"),
    deleted: null,
    limit: mine ? t("turn.limitMine") : t("turn.limitTheirs", { owner }),
    failed: mine ? t("turn.failedMine", { computer }) : t("turn.failedTheirs", { owner }),
    "not-started": mine ? t("turn.notStartedMine", { computer }) : t("turn.failedTheirs", { owner }),
  }[how]
  const title = {
    stopped: null,
    offline: t("turn.offline"),
    restarted: t("turn.restarted"),
    deleted: t("turn.deleted"),
    limit: t("turn.limit"),
    failed: null,
    "not-started": null,
  }[how]
  // In its own chat any message starts a turn; elsewhere one would have to call it by name again.
  const inChat = store.conversations[m.conversationId]?.conversation.kind === "bot-chat"
  const again = inChat && how !== "deleted" && isLatest(store, m)
  const say = (text: string) => sendText(session, m.threadRootId ? threadKey(m.threadRootId) : m.conversationId, text)
  const settings = how === "limit" && mine
  return (
    <div className="flex flex-col gap-2 pb-1">
      {how === "stopped" ? (
        <p className="m-0 text-sub">{next}</p>
      ) : (
        <Note>
          {title ? <p className="m-0 font-semibold">{title}</p> : null}
          {why && how !== "limit" ? (
            <p dir="auto" className="m-0 font-semibold">
              {why}
            </p>
          ) : null}
          {next ? <p className="m-0">{next}</p> : null}
        </Note>
      )}
      {again || settings ? (
        <div className="flex flex-wrap gap-2">
          {again ? (
            <Button
              variant={how === "stopped" ? "plain" : "main"}
              className="flex-auto"
              onClick={() => say(t(how === "stopped" ? "turn.continue" : "turn.tryAgain"))}
            >
              {t(how === "stopped" ? "turn.continue" : "turn.tryAgain")}
            </Button>
          ) : null}
          {settings ? (
            <Button
              className="flex-auto"
              onClick={() => openSheet({ _tag: "BotSettings", botId: m.authorId, tab: "general" })}
            >
              {t("turn.settings")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
