// Port of apps/web/src/features/bot/access.ts (SPEC permissions §C, §D): the New Bot template picker, request rows and
// the "Run on my computer" card. One component for desktop web, phone web and Android: drawn controls from the kit,
// never platform widgets. The owner's settings are in ./settings.
import {
  BOT_TEMPLATES,
  type Bot,
  type BotRequest,
  type BotTemplate,
  type Message as ChatMessage,
  type RequestAnswer,
  type RuntimeMode,
} from "@nawah/contracts"
import {
  allowedModes,
  botOwnerId,
  cappedMode,
  dayLabel,
  directory,
  mayRunOnMyComputer,
  modelKey,
  myRunnerOf,
  openBotRequests,
  recipeCapableConnectors,
  requestNoticeState,
  type Store,
  timeLabel,
  whoOf,
  withAnswered,
  withGrants,
  withRequests,
  withRunner,
} from "@nawah/client"
import { useEffect, useState } from "react"
import { iso, t } from "../../i18n.ts"
import { modeLimitNote } from "../new/BotFields.tsx"
import type { Session } from "../../session/session.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, type IconName, Select, useRadios, useToast } from "../../ui/index.ts"

import { PersonAvatar } from "../shell/avatars.tsx"

// ---- Data: each call applies its answer with @nawah/client's appliers --------------------------------

/** Loads the owner's open requests; nothing for an account without Bots or an older server. */
export const loadRequests = (session: Session) =>
  session.call("bots.requests", {}).then(
    (requests) => session.update((s) => withRequests(s, requests)),
    () => {},
  )

/** Loads my setup for someone else's Bot (once per Bot). */
export const loadRunner = (session: Session, botId: string) =>
  session.call("bots.myRunner", { botId: botId as never }).then(
    (runner) => session.update((s) => withRunner(s, botId, runner)),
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

// ---- Run on my computer ----------------------------------------------------------------------------

/** "Nothing picked" for a Select, whose value can't be empty. */
const OWN = "own"

/**
 * "Run on my computer", in a Bot's profile and its Bot Chat: my setup or Set up; open, the computer (only those that
 * can run a recipe), the project, model and mode, then Save or Remove.
 */
export const RunnerCard = ({ bot, startOpen = false }: { bot: Bot; startOpen?: boolean }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const runner = myRunnerOf(store, bot.id)
  const [open, setOpen] = useState(startOpen)
  const capable = new Set(recipeCapableConnectors(store).map((c) => c.id as string))
  const [connectorId, setConnectorId] = useState<string>(
    runner?.connectorId ?? recipeCapableConnectors(store)[0]?.id ?? "",
  )
  const [projectId, setProjectId] = useState<string>(runner?.t3ProjectId ?? "")
  const [model, setModel] = useState<string>(runner?.model ? modelKey(runner.model) : "")
  const [mode, setMode] = useState<RuntimeMode>(cappedMode(store, runner?.runtimeMode ?? bot.runtimeMode))
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open || connectorId === "") return
    const s = session.getState().store
    if (!s.projects[connectorId])
      session.call("connectors.projects", { connectorId: connectorId as never }).then(
        (projects) => session.update((x) => ({ ...x, projects: { ...x.projects, [connectorId]: projects } })),
        () => {},
      )
    if (!s.models[connectorId])
      session.call("connectors.models", { connectorId: connectorId as never }).then(
        (models) => session.update((x) => ({ ...x, models: { ...x.models, [connectorId]: models } })),
        () => {},
      )
  }, [session, open, connectorId])
  const computer = runner ? (store.connectors.find((c) => c.id === runner.connectorId)?.name ?? "") : ""
  if (!open)
    return (
      <section
        aria-label={t("runner.title")}
        data-runner={bot.id}
        className="flex items-center gap-3 rounded-xl border border-[var(--rule)] bg-[var(--surface)] p-3"
      >
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
          <Icon name="laptop" size={18} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="text-sm font-semibold">{t("runner.title")}</p>
          <p className={cn("text-xs", runner?.online ? "text-[var(--ok)]" : "text-[var(--muted)]")}>
            {runner
              ? runner.online
                ? t("runner.online", { computer: iso(computer) })
                : t("runner.offline", { computer: iso(computer) })
              : t("runner.hint")}
          </p>
        </div>
        <Button variant={runner ? "secondary" : "primary"} className="h-8 px-3" onClick={() => setOpen(true)}>
          {runner ? t("template.change") : t("runner.setUp")}
        </Button>
      </section>
    )
  const projects = store.projects[connectorId] ?? []
  const models = store.models[connectorId] ?? []
  const save = () => {
    setBusy(true)
    session
      .call("bots.setRunner", {
        botId: bot.id,
        connectorId: connectorId as never,
        projectId: (projectId === "" ? null : projectId) as never,
        model: models.find((x) => modelKey(x.selection) === model)?.selection ?? null,
        runtimeMode: mode,
      })
      .then(
        (saved) => {
          session.update((s) => withRunner(s, bot.id, saved))
          setOpen(false)
          toast(
            t("runner.saved", {
              handle: iso(`@${bot.handle}`),
              computer: iso(store.connectors.find((c) => c.id === connectorId)?.name ?? ""),
            }),
          )
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  const remove = () =>
    session.call("bots.removeRunner", { botId: bot.id }).then(
      () => {
        session.update((s) => withRunner(s, bot.id, null))
        setOpen(false)
      },
      (e: Error) => toast(e.message),
    )
  return (
    <form
      aria-label={t("runner.title")}
      data-runner={bot.id}
      className="flex flex-col gap-4 rounded-xl border border-[var(--accent)] bg-[var(--surface)] p-4 shadow-sm"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div className="flex items-center gap-2">
        <span className="flex text-[var(--accent)]">
          <Icon name="laptop" size={18} />
        </span>
        <h3 className="flex-1 text-sm font-semibold">{t("runner.title")}</h3>
        <button
          type="button"
          aria-label={t("common.close")}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)]"
          onClick={() => setOpen(false)}
        >
          <Icon name="close" size={15} />
        </button>
      </div>
      <p className="-mt-2 text-xs text-[var(--muted)]">{t("runner.hint")}</p>
      {store.connectors.length === 0 ? (
        <p className="rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-sm">{t("runner.noComputers")}</p>
      ) : (
        <div role="radiogroup" aria-label={t("runner.computer")} className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">{t("runner.computer")}</span>
          {store.connectors.map((c) => {
            const ok = capable.has(c.id)
            const on = connectorId === c.id
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-disabled={!ok}
                className={cn(
                  "flex items-center gap-3 rounded-lg border px-3 py-2 text-start transition",
                  on ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--rule)]",
                  ok ? "hover:bg-[var(--hover)]" : "cursor-not-allowed opacity-60",
                )}
                onClick={() => {
                  if (!ok) return
                  setConnectorId(c.id)
                  setProjectId("")
                  setModel("")
                }}
              >
                <span className={cn("flex", c.online ? "text-[var(--ok)]" : "text-[var(--muted)]")}>
                  <Icon name="laptop" size={16} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span dir="auto" className="truncate text-sm font-medium">
                    {c.name}
                  </span>
                  {ok ? null : <span className="text-xs text-[var(--warn)]">{t("runner.update")}</span>}
                </span>
                {on ? (
                  <span className="flex text-[var(--accent)]">
                    <Icon name="check" size={15} />
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      )}
      {connectorId === "" ? null : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label={t("runner.project")}
              value={projectId === "" ? OWN : projectId}
              options={[
                { value: OWN, label: t("runner.ownFolder") },
                ...projects.map((p) => ({ value: p.id, label: p.name })),
              ]}
              onPick={(v) => setProjectId(v === OWN ? "" : v)}
            />
            <Select
              label={t("runner.model")}
              value={model === "" ? OWN : model}
              options={[
                { value: OWN, label: t("runner.botsModel") },
                ...models.map((x) => ({ value: modelKey(x.selection), label: `${x.label} · ${x.provider}` })),
              ]}
              onPick={(v) => setModel(v === OWN ? "" : v)}
            />
          </div>
          <Segmented
            label={t("permissions.title")}
            value={mode}
            options={allowedModes(store).map((m) => ({ value: m, label: t(`permissions.${m}`) }))}
            pick={(v) => setMode(allowedModes(store).find((m) => m === v) ?? mode)}
          />
          {modeLimitNote(store, "permissions") ? (
            <p className="text-xs text-[var(--muted)]">{modeLimitNote(store, "permissions")}</p>
          ) : null}
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {runner ? (
          <Button variant="danger" className="h-8 px-3" onClick={() => void remove()}>
            {t("common.remove")}
          </Button>
        ) : null}
        <span className="flex-1" />
        <Button
          variant="primary"
          type="submit"
          className="h-8 px-3"
          disabled={connectorId === "" || !capable.has(connectorId) || busy}
        >
          {t("runner.save")}
        </Button>
      </div>
    </form>
  )
}

/** "Set up @bot on your computer to use it": the notice with Set up, which opens the card under it. */
export const RunnerSetupNotice = ({ message: m }: { message: ChatMessage }) => {
  const { store } = useSessionState()
  const [open, setOpen] = useState(false)
  const bot = botById(store, m.authorId) ?? null
  return (
    <div data-notice="runner-setup" className="flex flex-col items-center gap-2 px-4 py-1.5">
      <p
        role="status"
        className="inline-flex max-w-full items-center gap-2 rounded-full bg-[var(--surface-2)] py-1 ps-3 pe-1 text-xs font-medium text-[var(--ink-2)]"
      >
        <Icon name="laptop" size={13} />
        <span dir="auto" className="truncate">
          {m.body}
        </span>
        {bot ? (
          <button
            type="button"
            className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent-ink)] hover:opacity-90"
            onClick={() => setOpen(true)}
          >
            {t("runner.setUp")}
          </button>
        ) : null}
      </p>
      {bot && open ? (
        <div className="w-full max-w-md">
          <RunnerCard bot={bot} startOpen />
        </div>
      ) : null}
    </div>
  )
}

/** In someone else's Bot Chat, while I haven't set it up on my computer: the card, once. */
export const BotChatRunner = ({ bot }: { bot: Bot }) => {
  const session = useSession()
  const { store } = useSessionState()
  const me = store.me?.person.id
  const may = mayRunOnMyComputer(bot, me)
  const known = store.runners[bot.id] !== undefined
  useEffect(() => {
    if (may && !known) void loadRunner(session, bot.id)
  }, [session, may, known, bot.id])
  if (!may || store.runners[bot.id] !== null) return null
  return (
    <div className="border-b border-[var(--rule)] px-4 py-3">
      <div className="mx-auto max-w-2xl">
        <RunnerCard bot={bot} />
      </div>
    </div>
  )
}

/** In someone else's Bot profile: loads my setup once, then the card. */
export const ProfileRunner = ({ bot }: { bot: Bot }) => {
  const session = useSession()
  const { store } = useSessionState()
  const known = store.runners[bot.id] !== undefined
  useEffect(() => {
    if (!known) void loadRunner(session, bot.id)
  }, [session, known, bot.id])
  return <RunnerCard key={String(known)} bot={bot} />
}
