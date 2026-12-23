// Port of apps/web/src/features/bot/access.ts (SPEC permissions §C, §D): the New Bot template picker, and
// request rows. One component for desktop web, phone web and Android: drawn controls from the kit,
// never platform widgets. The owner's settings are in ./settings.
import {
  BOT_TEMPLATES,
  type Bot,
  type BotRequest,
  type BotTemplate,
  type Message as ChatMessage,
  type RequestAnswer,
} from "@nawah/contracts"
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
import { Button, cn, Icon, type IconName, useRadios, useToast } from "../../ui/index.ts"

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

const SectionTitle = ({ title, hint }: { title: string; hint?: string }) => (
  <div className="flex flex-col gap-0.5">
    <h3 className="text-sm font-semibold">{title}</h3>
    {hint ? <p className="text-xs text-[var(--muted)]">{hint}</p> : null}
  </div>
)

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

// ---- New Bot: templates ----------------------------------------------------------------------------

const TEMPLATE_ICONS: Record<BotTemplate["id"], IconName> = {
  assistant: "chat",
  coder: "terminal",
  reviewer: "shieldCheck",
  writer: "edit",
  blank: "plus",
}

/** The first step of New Bot: five starting points as cards. */
export const TemplatePicker = ({ pick }: { pick: (template: BotTemplate) => void }) => (
  <div role="tabpanel" className="flex flex-col gap-3">
    <SectionTitle title={t("template.pick")} hint={t("template.pickHint")} />
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {BOT_TEMPLATES.map((tpl) => (
        <li key={tpl.id} className={cn(tpl.id === "blank" && "sm:col-span-2")}>
          <button
            type="button"
            data-template={tpl.id}
            className="flex w-full items-start gap-3 rounded-xl border border-[var(--rule)] bg-[var(--surface)] p-3 text-start transition hover:border-[var(--accent)] hover:bg-[var(--hover)] active:scale-[0.99]"
            onClick={() => pick(tpl)}
          >
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
              <Icon name={TEMPLATE_ICONS[tpl.id]} size={18} />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-sm font-semibold">{t(`template.${tpl.id}`)}</span>
              <span className="text-xs text-[var(--muted)]">{t(`template.${tpl.id}.hint`)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  </div>
)

/** Above the New Bot form: the template it started from, and Change. */
export const TemplateChip = ({ template, change }: { template: BotTemplate["id"]; change: () => void }) => (
  <div className="flex items-center gap-2 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-sm">
    <span className="flex text-[var(--accent)]">
      <Icon name={TEMPLATE_ICONS[template]} size={16} />
    </span>
    <span className="min-w-0 flex-1 truncate font-medium">{t(`template.${template}`)}</span>
    <Button variant="ghost" className="h-7 px-2 text-xs" onClick={change}>
      {t("template.change")}
    </Button>
  </div>
)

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
    <div
      role="group"
      aria-label={words}
      className="flex flex-col gap-3 rounded-xl border border-[color-mix(in_srgb,var(--warn)_45%,transparent)] bg-[var(--surface)] p-3 shadow-sm"
    >
      <div className="flex items-center gap-3">
        <PersonAvatar
          person={{ id: r.personId, displayName: name, avatarColor: who.color, photoUpdatedAt: who.photoUpdatedAt }}
          size={32}
        />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-medium">{words}</span>
          <span className="block text-xs text-[var(--muted)]">{`${dayLabel(r.createdAt, Date.now())} · ${timeLabel(r.createdAt)}`}</span>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="danger" className="h-8 px-3 max-md:h-11" disabled={busy} onClick={() => answer("decline")}>
          {t("request.decline")}
        </Button>
        <span className="flex-1" />
        <Button variant="secondary" className="h-8 px-3 max-md:h-11" disabled={busy} onClick={() => answer("always")}>
          {t("request.always")}
        </Button>
        <Button variant="primary" className="h-8 px-3 max-md:h-11" disabled={busy} onClick={() => answer("once")}>
          <Icon name="check" size={15} />
          {t("request.once")}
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
        className={cn(
          "inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium",
          state === "open"
            ? "bg-[var(--warn-soft)] text-[var(--ink)]"
            : state === "allowed"
              ? "bg-[var(--surface-2)] text-[var(--ok)]"
              : "bg-[var(--surface-2)] text-[var(--muted)]",
        )}
      >
        <span className={cn("flex", state === "open" && "text-[var(--warn)]")}>
          <Icon name={NOTICE_ICONS[state]} size={13} />
        </span>
        <span className="truncate">
          {state !== "open"
            ? t(`request.${state}`)
            : owner
              ? t("request.asked", { owner: iso(owner), handle: iso(`@${handle}`) })
              : m.body}
        </span>
      </p>
      {request ? (
        <div className="w-full max-w-md">
          <RequestCard request={request} handle={handle} />
        </div>
      ) : null}
    </div>
  )
}
