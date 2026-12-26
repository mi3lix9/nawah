// Port of apps/web/src/features/bot/access.ts (SPEC permissions §C, §D): the New Bot template picker, and
// request rows. One component for desktop web, phone web and Android: drawn controls from the kit,
// never platform widgets. The owner's settings are in ./settings.
import { type Bot, type BotRequest, type Message as ChatMessage, type RequestAnswer } from "@nawah/contracts"
import {
  botOwnerId,
  dayLabel,
  directory,
  openBotRequests,
  requestNoticeState,
  type Store,
  timeLabel,
  whoOf,
  withAnswered,
  withGrants,
  withRequests,
} from "@nawah/client"
import { useState } from "react"
import { iso, t } from "../../i18n.ts"
import type { Session } from "../../session/session.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, useRadios, useToast } from "../../ui/index.ts"

import { PersonAvatar } from "../shell/avatars.tsx"

// ---- Data: each call applies its answer with @nawah/client's appliers --------------------------------

/** Loads the owner's open requests; nothing for an account without Bots or an older server. */
export const loadRequests = (session: Session) =>
  session.call("bots.requests", {}).then(
    (requests) => session.update((s) => withRequests(s, requests)),
    () => {},
  )

/** A Bot I can see: one of mine, or one in a loaded conversation. */
export const botById = (store: Store, botId: string): Bot | undefined =>
  store.bots.find((b) => b.bot.id === botId)?.bot ??
  Object.values(store.conversations)
    .flatMap((c) => c.members.bots)
    .find((b) => b.bot.id === botId)?.bot

// ---- Small drawn controls --------------------------------------------------------------------------

/** A segmented choice (shadcn's ToggleGroup). */
export const Segmented = ({
  label,
  value,
  options,
  pick,
}: {
  label: string
  value: string
  options: ReadonlyArray<{ readonly value: string; readonly label: string }>
  pick: (value: string) => void
}) => {
  const radio = useRadios(
    options.map((x) => x.value),
    value,
    pick,
  )
  return (
    <div className="flex flex-col gap-1.5 text-sm font-medium">
      <span>{label}</span>
      <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-lg bg-[var(--surface-2)] p-1">
        {options.map((x, i) => (
          <button
            key={x.value}
            {...radio(i)}
            className={cn(
              "flex min-w-0 flex-1 items-center justify-center rounded-md px-2 py-1.5 text-[13px] transition-colors",
              value === x.value
                ? "bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-sm"
                : "font-normal text-[var(--ink-2)] hover:bg-[var(--hover)]",
            )}
          >
            <span className="truncate">{x.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

// ---- Requests --------------------------------------------------------------------------------------

/** The owner's answer to a request: who asks, when, and Allow once · Always allow · Decline. */
export const RequestCard = ({ request: r, handle }: { request: BotRequest; handle: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const who = whoOf(directory(store), r.personId)
  const name = r.personName || who.name
  const words = t("request.asks", { name: iso(name), handle: iso(`@${handle}`) })
  const answer = (a: RequestAnswer) => {
    setBusy(true)
    session
      .call("bots.answerRequest", { requestId: r.id, answer: a })
      .then(
        (answered) => {
          session.update((s) => withAnswered(s, answered))
          if (answered.state === "always")
            void session.call("bots.grants", { botId: r.botId }).then(
              (g) => session.update((s) => withGrants(s, r.botId, g)),
              () => {},
            )
        },
        (e: Error & { _tag?: string }) => {
          toast(e._tag === "Conflict" ? t("request.answered") : e.message)
          void loadRequests(session)
        },
      )
      .finally(() => setBusy(false))
  }
  return (
    <div role="group" aria-label={words} className="flex flex-col gap-3 rounded-card bg-warn-soft p-4 text-ink">
      <div className="flex items-center gap-3">
        <PersonAvatar
          person={{ id: r.personId, displayName: name, avatarColor: who.color, photoUpdatedAt: who.photoUpdatedAt }}
          size={40}
        />
        <p className="m-0 flex min-w-0 flex-1 flex-col">
          <span className="text-name font-semibold wrap-anywhere">{words}</span>
          <span className="text-meta text-ink-2">{`${dayLabel(r.createdAt, Date.now())} · ${timeLabel(r.createdAt)}`}</span>
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="main" className="flex-auto" disabled={busy} onClick={() => answer("once")}>
          {t("request.once")}
        </Button>
        <Button className="flex-auto" disabled={busy} onClick={() => answer("always")}>
          {t("request.always")}
        </Button>
        <Button className="flex-auto text-danger" disabled={busy} onClick={() => answer("decline")}>
          {t("request.decline")}
        </Button>
      </div>
    </div>
  )
}

const NOTICE_ICONS = { open: "hand", allowed: "check", declined: "close", expired: "clock" } as const

/** A `bot-request` message: a compact system row; its owner answers right there while it is open. */
export const RequestNotice = ({ message: m }: { message: ChatMessage }) => {
  const { store } = useSessionState()
  const state = requestNoticeState(m.body)
  const request = m.ref ? (openBotRequests(store).find((r) => r.id === m.ref) ?? null) : null
  const dir = directory(store)
  const handle = dir.get(m.authorId)?.handle ?? ""
  const ownerId = botOwnerId(store, m.authorId)
  const owner = ownerId ? (dir.get(ownerId)?.name ?? null) : null
  return (
    <div data-notice="bot-request" className="flex flex-col items-center gap-2 px-4 py-1.5">
      <p
        role="status"
        className="glass m-0 inline-flex max-w-full items-center gap-2 rounded-pill px-4 py-1.5 text-meta font-medium text-ink-2"
      >
        <Icon
          name={NOTICE_ICONS[state]}
          size={16}
          className={state === "open" ? "text-warn" : state === "allowed" ? "text-ok" : undefined}
        />
        <span className="min-w-0 wrap-anywhere">
          {state !== "open"
            ? t(`request.${state}`)
            : owner
              ? t("request.asked", { owner: iso(owner), handle: iso(`@${handle}`) })
              : m.body}
        </span>
      </p>
      {request ? (
        <div className="w-full max-w-120">
          <RequestCard request={request} handle={handle} />
        </div>
      ) : null}
    </div>
  )
}
