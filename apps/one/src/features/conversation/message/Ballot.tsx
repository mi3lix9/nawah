// A poll and a to-do list in a message.
import {
  canClose,
  canMark,
  canVote,
  checklistProgress,
  directory,
  nextVotes,
  type PollContent,
  type TodoContent,
  whoOf,
} from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { use, useState } from "react"
import { t } from "../../../i18n.ts"
import { haptic } from "../../../motion/index.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { cn, Confirm, Icon, useToast } from "../../../ui/index.ts"
import { WhoAvatar } from "../../shell/avatars.tsx"
import { applyLive } from "@nawah/client"
import { useContentWidth } from "./room.ts"
import { ContentButton } from "./ContentButton.tsx"
import { filled, Mine } from "./mine.ts"
import { RADIOS } from "../../../ui/radio.ts"

/** Runs a poll or to-do call and puts the answer in the store (the live stream brings it too); false when it failed. */
const useUpdate = () => {
  const session = useSession()
  const toast = useToast()
  return (p: Promise<Message>) =>
    p.then(
      (message) => {
        session.update((s) =>
          applyLive(s, { _tag: "MessageUpserted", message }, { openConversationId: message.conversationId }),
        )
        return true
      },
      (e: Error) => {
        toast(e.message || t("common.error"))
        return false
      },
    )
}

/** Round for one of many, square for several. */
const Mark = ({ on, square }: { on: boolean; square: boolean }) => (
  <span
    aria-hidden="true"
    className={cn(
      "relative flex h-6.5 w-6.5 shrink-0 items-center justify-center",
      square ? "rounded-tight" : "rounded-pill",
      on && filled(use(Mine)),
    )}
  >
    {on ? (
      <Icon name="check" size={17} />
    ) : (
      <span
        className={cn("absolute inset-0 border-2 border-current opacity-55", square ? "rounded-tight" : "rounded-pill")}
      />
    )}
  </span>
)

const optionRow = "flex min-h-hit w-full items-center gap-2.5 rounded-tight text-start focus-visible:-outline-offset-2"

export const Poll = ({ m, c, me }: { m: Message; c: PollContent; me: string }) => {
  const { store } = useSessionState()
  const update = useUpdate()
  const session = useSession()
  const width = useContentWidth(310)
  const [picked, setPicked] = useState<ReadonlyArray<string>>([])
  const [asking, setAsking] = useState(false)
  const mine = use(Mine)
  const dir = directory(store)
  const voted = c.mine.length > 0
  const results = voted || c.closed
  const several = c.poll.multiple
  const votes = c.tallies.reduce((n, x) => n + x.count, 0)
  const vote = (optionIds: ReadonlyArray<string>) => {
    haptic("select")
    return update(session.call("polls.vote", { messageId: m.id as never, optionIds: optionIds as never }))
  }
  const choose = (id: string) => {
    // Several at once go together, with Vote; one goes as it is tapped. After voting a tap changes it.
    if (several && !voted) return setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])
    void vote(nextVotes(c, id as never))
  }
  const kind = c.closed
    ? t("vote.final")
    : `${t(several ? "vote.many" : "vote.one")} · ${t(c.poll.anonymous ? "vote.hidden" : "vote.shown")}`
  return (
    <div data-poll="" className="flex max-w-full flex-col" style={{ width }}>
      <h3 dir="auto" className="m-0 text-name font-semibold wrap-anywhere">
        {c.poll.question}
      </h3>
      <span className="text-meta opacity-70">{kind}</span>
      <div role={several ? "group" : RADIOS} aria-label={c.poll.question} className="flex flex-col py-1">
        {c.poll.options.map((o) => {
          const tally = c.tallies.find((x) => x.optionId === o.id)
          const count = tally?.count ?? 0
          const on = results ? c.mine.includes(o.id) : picked.includes(o.id)
          const share = votes === 0 ? 0 : Math.round((count / votes) * 100)
          const inner = (
            <>
              {c.closed && !on ? <span className="w-6.5 shrink-0" /> : <Mark on={on} square={several} />}
              <span dir="auto" className="min-w-0 flex-1 wrap-anywhere">
                {o.text}
              </span>
              {results && !c.poll.anonymous && tally && tally.memberIds.length > 0 ? (
                <span className="flex -space-x-1.5 rtl:space-x-reverse">
                  {tally.memberIds.slice(0, 3).map((id) => (
                    <WhoAvatar key={id} who={whoOf(dir, id)} size={20} />
                  ))}
                </span>
              ) : null}
              {results ? <b className="font-semibold tabular-nums">{formatNumber(count)}</b> : null}
            </>
          )
          return (
            <div key={o.id} className="flex flex-col pb-1">
              {c.closed ? (
                <div className={optionRow}>{inner}</div>
              ) : (
                <button
                  type="button"
                  role={several ? "checkbox" : "radio"}
                  aria-checked={on}
                  className={optionRow}
                  onClick={() => choose(o.id)}
                >
                  {inner}
                </button>
              )}
              {results ? (
                <div
                  role="img"
                  aria-label={`${formatNumber(share)}%`}
                  className="relative h-1.5 overflow-hidden rounded-pill"
                >
                  <div className="absolute inset-0 bg-current opacity-12" />
                  <div className={cn("relative h-full rounded-pill", filled(mine))} style={{ width: `${share}%` }} />
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
      <span className="text-meta opacity-70">{t("vote.count", { count: votes })}</span>
      {!c.closed && ((several && !voted) || voted || canClose(m, c, me)) ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {several && !voted ? (
            <ContentButton
              disabled={picked.length === 0}
              onClick={() => void vote(picked).then((ok) => ok && setPicked([]))}
            >
              {t("vote.send")}
            </ContentButton>
          ) : null}
          {voted && canVote(c) ? (
            <ContentButton onClick={() => void vote([])}>{t("vote.takeBack")}</ContentButton>
          ) : null}
          {canClose(m, c, me) ? <ContentButton onClick={() => setAsking(true)}>{t("vote.close")}</ContentButton> : null}
        </div>
      ) : null}
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t("vote.closeTitle")}
        text={t("vote.closeText")}
        action={t("vote.close")}
        onConfirm={() => void update(session.call("polls.close", { messageId: m.id as never }))}
      />
    </div>
  )
}

export const Todo = ({ m, c, me }: { m: Message; c: TodoContent; me: string }) => {
  const { store } = useSessionState()
  const session = useSession()
  const update = useUpdate()
  const width = useContentWidth(310)
  const dir = directory(store)
  const can = canMark(m, c, me)
  const progress = checklistProgress(c)
  return (
    <div data-todo="" className="flex max-w-full flex-col" style={{ width }}>
      <h3 dir="auto" className="m-0 text-name font-semibold wrap-anywhere">
        {c.todo.title}
      </h3>
      <span className="text-meta opacity-70">
        {t("tick.progress", { done: formatNumber(progress.done), total: formatNumber(progress.total) })}
      </span>
      <div role="group" aria-label={c.todo.title} className="flex flex-col pt-1">
        {c.todo.items.map((item) => {
          const mark = c.done.find((d) => d.itemId === item.id)
          return (
            <button
              key={item.id}
              type="button"
              role="checkbox"
              aria-checked={mark !== undefined}
              disabled={!can}
              className={optionRow}
              onClick={() => {
                haptic("select")
                void update(
                  session.call("todos.mark", { messageId: m.id as never, itemId: item.id as never, done: !mark }),
                )
              }}
            >
              <Mark on={mark !== undefined} square />
              <span className="flex min-w-0 flex-1 flex-col">
                <span dir="auto" className={cn("wrap-anywhere", mark && "line-through opacity-70")}>
                  {item.text}
                </span>
                {mark ? (
                  <span className="text-meta opacity-70">{t("tick.by", { name: whoOf(dir, mark.by).name })}</span>
                ) : null}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
