// Port of apps/web/src/features/bot/access.ts (SPEC permissions §C, §D): Bot settings' Recipe, Access and Activity
// tabs, the New Bot template picker, request rows and the "Run on my computer" card. One component for desktop web,
// phone web and Android: drawn controls from the kit, never platform widgets.
import {
  BOT_TEMPLATES,
  type Bot,
  type BotRequest,
  type BotTemplate,
  type Cap,
  type GrantLevel,
  type GroupId,
  type LevelCaps,
  MAX_INSTRUCTIONS,
  MAX_SOUL,
  type Message as ChatMessage,
  type PersonId,
  type PersonWithStatus,
  type RequestAnswer,
  RUNTIME_MODES,
  type RuntimeMode,
  TOOL_GROUPS,
  type ToolGroup,
} from "@nawah/contracts"
import {
  ACTIVITY_PAGE,
  activityMinutes,
  activityState,
  botActivityOf,
  botGrantsOf,
  botOwnerId,
  dayLabel,
  directory,
  GRANT_LEVELS,
  mayRunOnMyComputer,
  modelKey,
  myRunnerOf,
  openBotRequests,
  recipeCapableConnectors,
  requestNoticeState,
  sameId,
  type Store,
  t3ThreadUrl,
  timeLabel,
  whoOf,
  withActivity,
  withAnswered,
  withGrant,
  withGrants,
  withoutGrant,
  withRequests,
  withRunner,
} from "@nawah/client"
import { type ReactNode, useEffect, useState } from "react"
import { iso, t } from "../../i18n.ts"
import type { Session } from "../../session/session.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, type IconName, Select, Switch, useToast } from "../../ui/index.ts"
import { openUrl } from "../conversation/message/open.ts"
import { GroupAvatar, PersonAvatar } from "../shell/avatars.tsx"

const fieldClass =
  "w-full rounded-md border border-[var(--rule)] bg-transparent px-3 text-sm font-normal text-[var(--ink)] shadow-xs outline-none transition-[border-color,box-shadow] focus-visible:border-[var(--accent)] focus-visible:ring-[3px] focus-visible:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)]"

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

/** A partial `bots.update`, with the fields it always takes as the Bot has them. */
const patchBot = (session: Session, bot: Bot, patch: Partial<Bot>) =>
  session
    .call("bots.update", {
      botId: bot.id,
      displayName: bot.displayName,
      replyIn: bot.replyIn,
      runtimeMode: bot.runtimeMode,
      model: bot.model,
      ...(patch as object),
    } as never)
    .then((next) => {
      session.update((s) => withBot(s, next))
      return next
    })

/** A saved Bot replaces its copies: my list and every loaded conversation's members. */
const withBot = (s: Store, bot: Bot): Store => ({
  ...s,
  bots: s.bots.map((b) => (b.bot.id === bot.id ? { ...b, bot } : b)),
  conversations: Object.fromEntries(
    Object.entries(s.conversations).map(([id, v]) => [
      id,
      { ...v, members: { ...v.members, bots: v.members.bots.map((b) => (b.bot.id === bot.id ? { ...b, bot } : b)) } },
    ]),
  ),
})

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
}) => (
  <div className="flex flex-col gap-1.5 text-sm font-medium">
    <span>{label}</span>
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-lg bg-[var(--surface-2)] p-1">
      {options.map((x) => (
        <button
          key={x.value}
          type="button"
          role="radio"
          aria-checked={value === x.value}
          className={cn(
            "flex min-w-0 flex-1 items-center justify-center rounded-md px-2 py-1.5 text-[13px] transition-colors",
            value === x.value
              ? "bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-sm"
              : "font-normal text-[var(--ink-2)] hover:bg-[var(--hover)]",
          )}
          onClick={() => pick(x.value)}
        >
          <span className="truncate">{x.label}</span>
        </button>
      ))}
    </div>
  </div>
)

const Footer = ({ children, close }: { children?: ReactNode; close: () => void }) => (
  <footer className="sticky bottom-0 z-10 flex justify-end gap-2 border-t border-[var(--rule)] bg-[var(--bg)] px-5 py-3 max-md:pb-[max(12px,env(safe-area-inset-bottom))]">
    <Button variant="secondary" onClick={close}>
      {t("common.close")}
    </Button>
    {children}
  </footer>
)

// ---- Tabs ------------------------------------------------------------------------------------------

export type BotTab = "general" | "recipe" | "access" | "activity"
const TABS: ReadonlyArray<readonly [BotTab, IconName]> = [
  ["general", "gear"],
  ["recipe", "file"],
  ["access", "users"],
  ["activity", "clock"],
]

/** Bot settings' tabs: General · Recipe · Access · Activity; Access counts open requests. */
export const BotTabs = ({ botId, value, change }: { botId: string; value: BotTab; change: (tab: BotTab) => void }) => {
  const { store } = useSessionState()
  const waiting = openBotRequests(store).filter((r) => r.botId === botId).length
  return (
    <div
      role="tablist"
      aria-label={t("title.botSettings")}
      className="flex shrink-0 gap-1 overflow-x-auto overflow-y-hidden border-b border-[var(--rule)] px-3 [scrollbar-width:none] max-sm:gap-0 max-sm:px-1"
    >
      {TABS.map(([tab, icon]) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={value === tab}
          className={cn(
            "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2.5 text-sm transition-colors max-sm:flex-1 max-sm:justify-center max-sm:px-1",
            value === tab
              ? "border-[var(--accent)] font-semibold text-[var(--ink)]"
              : "border-transparent text-[var(--ink-2)] hover:text-[var(--ink)]",
          )}
          onClick={() => change(tab)}
        >
          <span className="flex max-sm:hidden">
            <Icon name={icon} size={15} />
          </span>
          {t(`botTab.${tab}`)}
          {tab === "access" && waiting > 0 ? (
            <span className="min-w-[18px] rounded-full bg-[var(--warn)] px-1.5 text-center text-[11px] leading-[18px] font-semibold text-[var(--warn-ink)]">
              {waiting}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  )
}

// ---- Recipe ----------------------------------------------------------------------------------------

/** Soul and Instructions as two Markdown editors with their limits. New Bot and the Recipe tab. */
export const RecipeFields = ({
  soul,
  instructions,
  change,
  rows,
}: {
  soul: string
  instructions: string
  change: (field: "soul" | "instructions", value: string) => void
  rows?: number
}) => (
  <div className="flex flex-col gap-4">
    {(
      [
        ["soul", soul, MAX_SOUL, 4],
        ["instructions", instructions, MAX_INSTRUCTIONS, 7],
      ] as const
    ).map(([field, value, max, n]) => (
      <div key={field} className="flex flex-col gap-1.5">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-medium">{t(`recipe.${field}`)}</span>
          <span
            className={cn(
              "text-[11px] tabular-nums",
              value.length > max ? "text-[var(--danger)]" : "text-[var(--muted)]",
            )}
          >
            {t("recipe.chars", { count: value.length.toLocaleString(), max: max.toLocaleString() })}
          </span>
        </span>
        <textarea
          aria-label={t(`recipe.${field}`)}
          rows={rows ?? n}
          dir="auto"
          maxLength={max}
          className={cn(fieldClass, "min-h-20 resize-y py-2 font-mono text-[13px] leading-relaxed")}
          value={value}
          onChange={(e) => change(field, e.currentTarget.value)}
        />
        <span className="text-xs text-[var(--muted)]">{t(`recipe.${field}Hint`)}</span>
      </div>
    ))}
  </div>
)

export const RecipeTab = ({ bot, close }: { bot: Bot; close: () => void }) => {
  const session = useSession()
  const toast = useToast()
  const [soul, setSoul] = useState(bot.soul)
  const [instructions, setInstructions] = useState(bot.instructions)
  const [busy, setBusy] = useState(false)
  const changed = soul !== bot.soul || instructions !== bot.instructions
  const save = () => {
    setBusy(true)
    patchBot(session, bot, { soul, instructions })
      .then(
        () => toast(t("recipe.saved")),
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <form
      aria-label={t("botTab.recipe")}
      className="flex flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div className="flex flex-col gap-4 p-5">
        <p className="inline-flex w-fit items-center gap-1.5 rounded-md bg-[var(--surface-2)] px-2 py-1 text-xs text-[var(--ink-2)]">
          <Icon name="file" size={13} />
          {bot.recipeVersion > 0 ? t("recipe.version", { version: bot.recipeVersion }) : t("recipe.none")}
        </p>
        <RecipeFields
          soul={soul}
          instructions={instructions}
          change={(field, value) => (field === "soul" ? setSoul(value) : setInstructions(value))}
        />
      </div>
      <Footer close={close}>
        <Button variant="primary" type="submit" disabled={!changed || busy}>
          {t("common.save")}
        </Button>
      </Footer>
    </form>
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

// ---- Access ----------------------------------------------------------------------------------------

const LEVEL_ICONS: Record<GrantLevel, IconName> = { trusted: "shieldCheck", user: "user", blocked: "shieldOff" }
const TOOL_ICONS: Record<ToolGroup, IconName> = {
  read: "search",
  send: "send",
  threads: "thread",
  content: "file",
  admin: "gear",
}
const RUNS_ON: ReadonlyArray<readonly [Bot["runsOn"], IconName]> = [
  ["owner", "laptop"],
  ["user-then-owner", "users"],
  ["user", "user"],
]

export const AccessTab = ({ bot, close }: { bot: Bot; close: () => void }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  useEffect(() => {
    session.call("bots.grants", { botId: bot.id }).then(
      (grants) => session.update((s) => withGrants(s, bot.id, grants)),
      (e: Error) => toast(e.message),
    )
    void loadRequests(session)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, bot.id])
  // Shown at once; the saved Bot replaces it, and a failure puts the old one back.
  const change = (patch: Partial<Bot>) => {
    session.update((s) => withBot(s, { ...bot, ...patch }))
    patchBot(session, bot, patch).catch((e: Error) => {
      session.update((s) => withBot(s, bot))
      toast(e.message)
    })
  }
  const requests = openBotRequests(store).filter((r) => r.botId === bot.id)
  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-6 p-5">
        {requests.length > 0 ? (
          <section aria-label={t("access.requests")} className="flex flex-col gap-2">
            <SectionTitle title={t("access.requests")} />
            <ul className="flex flex-col gap-2">
              {requests.map((r) => (
                <li key={r.id}>
                  <RequestCard request={r} handle={bot.handle} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <section aria-label={t("access.who")} className="flex flex-col gap-4">
          <SectionTitle title={t("access.who")} />
          <Segmented
            label={t("access.use")}
            value={bot.useAccess}
            options={(["owner", "granted", "members"] as const).map((v) => ({ value: v, label: t(`access.use.${v}`) }))}
            pick={(v) => change({ useAccess: v as Bot["useAccess"] })}
          />
          <Select
            label={t("access.guest")}
            value={bot.guestAccess}
            options={[
              { value: "off", label: t("bot.guestOff") },
              { value: "contacts", label: t("access.guest.contacts") },
              { value: "groups", label: t("bot.guestGroups") },
              { value: "everyone", label: t("bot.guestEveryone") },
            ]}
            onPick={(v) => change({ guestAccess: v as Bot["guestAccess"] })}
          />
          <Segmented
            label={t("access.chat")}
            value={bot.chatAccess}
            options={(["owner", "granted", "everyone"] as const).map((v) => ({
              value: v,
              label: t(`access.chat.${v}`),
            }))}
            pick={(v) => change({ chatAccess: v as Bot["chatAccess"] })}
          />
        </section>
        <Grants bot={bot} />
        <section aria-label={t("access.caps")} className="flex flex-col gap-3">
          <SectionTitle title={t("access.caps")} hint={t("access.capsHint")} />
          <div className="grid gap-3 md:grid-cols-2">
            {(["trusted", "user"] as const).map((level) => (
              <CapCard key={level} bot={bot} level={level} change={(levelCaps) => change({ levelCaps })} />
            ))}
          </div>
        </section>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--rule)] p-3">
          <span className="flex min-w-0 flex-col">
            <span className="text-sm font-medium">{t("access.pause")}</span>
            <span className="text-xs text-[var(--muted)]">{t("access.pauseHint")}</span>
          </span>
          <Switch label={t("access.pause")} checked={bot.paused} onCheckedChange={(paused) => change({ paused })} />
        </div>
        <section aria-label={t("access.where")} className="flex flex-col gap-2">
          <SectionTitle title={t("access.where")} />
          <div role="radiogroup" aria-label={t("access.where")} className="grid gap-2 sm:grid-cols-3">
            {RUNS_ON.map(([value, icon]) => {
              const on = bot.runsOn === value
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={cn(
                    "flex flex-col items-start gap-1.5 rounded-xl border p-3 text-start transition",
                    on
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-[3px] ring-[color-mix(in_srgb,var(--accent)_18%,transparent)]"
                      : "border-[var(--rule)] hover:bg-[var(--hover)]",
                  )}
                  onClick={() => change({ runsOn: value })}
                >
                  <span className="flex w-full items-center justify-between">
                    <span className={cn("flex", on ? "text-[var(--accent)]" : "text-[var(--muted)]")}>
                      <Icon name={icon} size={18} />
                    </span>
                    {on ? (
                      <span className="flex text-[var(--accent)]">
                        <Icon name="check" size={15} />
                      </span>
                    ) : null}
                  </span>
                  <span className="text-sm font-semibold">{t(`runsOn.${value}`)}</span>
                  <span className="text-xs text-[var(--muted)]">{t(`runsOn.${value}.hint`)}</span>
                </button>
              )
            })}
          </div>
        </section>
      </div>
      <Footer close={close} />
    </div>
  )
}

const Grants = ({ bot }: { bot: Bot }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [query, setQuery] = useState("")
  const [people, setPeople] = useState<ReadonlyArray<PersonWithStatus>>([])
  const q = query.trim().toLowerCase()
  useEffect(() => {
    if (q === "") return
    const timer = setTimeout(
      () =>
        session.call("people.search", { query: q, limit: 8 }).then(
          (found) => setPeople(found),
          () => {},
        ),
      150,
    )
    return () => clearTimeout(timer)
  }, [session, q])
  const grants = botGrantsOf(store, bot.id)
  const granted = new Set(grants.map((g) => `${g.subjectKind}:${g.subjectId}`))
  const me = store.me?.person.id
  const shownPeople =
    q === "" ? [] : people.filter((p) => !sameId(p.person.id, me) && !granted.has(`person:${p.person.id}`))
  const groups =
    q === ""
      ? []
      : store.home
          .flatMap((r) => (r.type === "group" ? [r.group] : []))
          .filter((g) => g.name.toLowerCase().includes(q) && !granted.has(`group:${g.id}`))
          .slice(0, 5)
  const dir = directory(store)
  const set = (subjectKind: "person" | "group", subjectId: string, level: GrantLevel) => {
    setQuery("")
    session.call("bots.setGrant", { botId: bot.id, subjectKind, subjectId, level }).then(
      (grant) => session.update((s) => withGrant(s, grant)),
      (e: Error) => toast(e.message),
    )
  }
  const remove = (subjectKind: "person" | "group", subjectId: string) =>
    session.call("bots.removeGrant", { botId: bot.id, subjectKind, subjectId }).then(
      () => session.update((s) => withoutGrant(s, bot.id, subjectKind, subjectId)),
      (e: Error) => toast(e.message),
    )
  const option = (key: string, avatar: ReactNode, name: string, side: string, pick: () => void) => (
    <li key={key}>
      <button
        type="button"
        role="option"
        aria-selected={false}
        className="flex w-full items-center gap-3 px-3 py-2 text-start hover:bg-[var(--hover)]"
        onClick={pick}
      >
        {avatar}
        <span dir="auto" className="min-w-0 flex-1 truncate text-sm">
          {name}
        </span>
        <span className="text-xs text-[var(--muted)]">{side}</span>
        <span className="flex text-[var(--muted)]">
          <Icon name="plus" size={15} />
        </span>
      </button>
    </li>
  )
  return (
    <section aria-label={t("access.people")} className="flex flex-col gap-3">
      <SectionTitle title={t("access.people")} hint={t("access.peopleHint")} />
      <div className="relative">
        <span className="pointer-events-none absolute start-3 top-1/2 flex -translate-y-1/2 text-[var(--muted)]">
          <Icon name="search" size={15} />
        </span>
        <input
          type="search"
          aria-label={t("access.search")}
          placeholder={t("access.add")}
          dir="auto"
          className={cn(fieldClass, "h-9 ps-9")}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
      </div>
      {q !== "" ? (
        <ul
          role="listbox"
          aria-label={t("access.search")}
          className="flex flex-col overflow-hidden rounded-lg border border-[var(--rule)] bg-[var(--surface)]"
        >
          {shownPeople.length === 0 && groups.length === 0 ? (
            <li className="px-3 py-2 text-sm text-[var(--muted)]">{t("access.noMatches")}</li>
          ) : (
            <>
              {shownPeople.map((p) =>
                option(
                  p.person.id,
                  <PersonAvatar person={p.person} size={28} />,
                  p.person.displayName,
                  `@${p.person.handle}`,
                  () => set("person", p.person.id, "user"),
                ),
              )}
              {groups.map((g) =>
                option(g.id, <GroupAvatar group={g} size={28} />, g.name, t("title.group"), () =>
                  set("group", g.id, "user"),
                ),
              )}
            </>
          )}
        </ul>
      ) : null}
      {grants.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[var(--rule)] px-3 py-4 text-center text-sm text-[var(--muted)]">
          {t("access.noGrants")}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-[var(--rule)] rounded-xl border border-[var(--rule)]">
          {grants.map((g) => {
            const who = whoOf(dir, g.subjectId)
            const name = g.subjectName || who.name
            const row = store.home.find((r) => r.type === "group" && r.group.id === g.subjectId)
            return (
              <li key={`${g.subjectKind}:${g.subjectId}`} className="flex items-center gap-3 px-3 py-2">
                {g.subjectKind === "group" ? (
                  <GroupAvatar
                    group={
                      row?.type === "group" ? row.group : { id: g.subjectId as GroupId, name, photoUpdatedAt: null }
                    }
                    size={32}
                  />
                ) : (
                  <PersonAvatar
                    person={{
                      id: g.subjectId as PersonId,
                      displayName: name,
                      avatarColor: who.color,
                      photoUpdatedAt: who.photoUpdatedAt,
                    }}
                    size={32}
                  />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span dir="auto" className="truncate text-sm font-medium">
                    {name}
                  </span>
                  {g.subjectKind === "group" ? (
                    <span className="text-xs text-[var(--muted)]">{t("title.group")}</span>
                  ) : null}
                </span>
                <div className="w-32 shrink-0 [&>div>*:first-child]:sr-only">
                  <Select
                    label={t("access.level", { name })}
                    value={g.level}
                    options={GRANT_LEVELS.map((l) => ({ value: l, label: t(`level.${l}`) }))}
                    onPick={(level) => set(g.subjectKind, g.subjectId, level as GrantLevel)}
                  />
                </div>
                <button
                  type="button"
                  aria-label={t("access.removeGrant", { name })}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                  onClick={() => void remove(g.subjectKind, g.subjectId)}
                >
                  <Icon name="close" size={15} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

const CapCard = ({
  bot,
  level,
  change,
}: {
  bot: Bot
  level: "trusted" | "user"
  change: (caps: LevelCaps) => void
}) => {
  const cap = bot.levelCaps[level]
  const set = (c: Partial<Cap>) => change({ ...bot.levelCaps, [level]: { ...cap, ...c } })
  const [turns, setTurns] = useState(String(cap.turnsPerHour))
  useEffect(() => setTurns(String(cap.turnsPerHour)), [cap.turnsPerHour])
  const commit = () => {
    const n = Math.round(Number(turns))
    if (Number.isFinite(n) && n >= 0 && n <= 10_000 && n !== cap.turnsPerHour) set({ turnsPerHour: n })
    else setTurns(String(cap.turnsPerHour))
  }
  return (
    <div aria-label={t(`level.${level}`)} className="flex flex-col gap-3 rounded-xl border border-[var(--rule)] p-3">
      <p className="flex items-center gap-1.5 text-sm font-semibold">
        <span className="flex text-[var(--accent)]">
          <Icon name={LEVEL_ICONS[level]} size={15} />
        </span>
        {t(`level.${level}`)}
      </p>
      <Select
        label={t("access.mode")}
        value={cap.runtimeMode ?? "bot"}
        options={[
          { value: "bot", label: t("access.botsMode") },
          ...RUNTIME_MODES.map((m) => ({ value: m, label: t(`permissions.${m}`) })),
        ]}
        onPick={(v) => set({ runtimeMode: RUNTIME_MODES.find((m) => m === v) ?? null })}
      />
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t("access.tools")}</span>
        <div role="group" aria-label={t("access.tools")} className="flex flex-wrap gap-1.5">
          {TOOL_GROUPS.map((tool) => {
            const on = cap.tools.includes(tool)
            return (
              <button
                key={tool}
                type="button"
                aria-pressed={on}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors",
                  on
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                    : "border-[var(--rule)] text-[var(--ink-2)] hover:bg-[var(--hover)]",
                )}
                onClick={() =>
                  set({
                    tools: on
                      ? cap.tools.filter((x) => x !== tool)
                      : TOOL_GROUPS.filter((x) => x === tool || cap.tools.includes(x)),
                  })
                }
              >
                <Icon name={on ? "check" : TOOL_ICONS[tool]} size={12} />
                {t(`tool.${tool}`)}
              </button>
            )
          })}
        </div>
      </div>
      <label className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">{t("access.turns")}</span>
        <input
          type="number"
          min={0}
          max={10000}
          inputMode="numeric"
          dir="ltr"
          className={cn(fieldClass, "h-8 w-20 shrink-0 text-end tabular-nums")}
          value={turns}
          onChange={(e) => setTurns(e.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit()
          }}
        />
      </label>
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
        <Button variant="danger" className="h-8 px-3" disabled={busy} onClick={() => answer("decline")}>
          {t("request.decline")}
        </Button>
        <span className="flex-1" />
        <Button variant="secondary" className="h-8 px-3" disabled={busy} onClick={() => answer("always")}>
          {t("request.always")}
        </Button>
        <Button variant="primary" className="h-8 px-3" disabled={busy} onClick={() => answer("once")}>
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

// ---- Activity --------------------------------------------------------------------------------------

const STATE_CLASS = {
  done: "text-[var(--ok)]",
  failed: "text-[var(--danger)]",
  stopped: "text-[var(--muted)]",
  waiting: "text-[var(--warn)]",
  running: "text-[var(--accent)]",
} as const

export const ActivityTab = ({ bot, close }: { bot: Bot; close: () => void }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [end, setEnd] = useState(false)
  const load = (before: number | null) =>
    session.call("bots.activity", { botId: bot.id, before, limit: ACTIVITY_PAGE }).then(
      (page) => {
        session.update((s) => withActivity(s, bot.id, page, before !== null))
        setEnd(page.length < ACTIVITY_PAGE)
      },
      (e: Error) => toast(e.message),
    )
  useEffect(() => {
    void load(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, bot.id])
  const items = botActivityOf(store, bot.id)
  const dir = directory(store)
  const now = Date.now()
  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-3 p-5">
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-[var(--muted)]">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--surface-2)]">
              <Icon name="clock" size={22} />
            </span>
            {t("activity.empty")}
          </div>
        ) : (
          <ol
            aria-label={t("botTab.activity")}
            className="flex flex-col divide-y divide-[var(--rule)] rounded-xl border border-[var(--rule)]"
          >
            {items.map((a) => {
              const who = whoOf(dir, a.personId)
              const name = a.personName || who.name
              const state = activityState(a.state)
              const minutes = activityMinutes(a)
              const theirs = a.ranOn === "asker"
              return (
                <li key={a.turnId} className="flex items-start gap-3 px-3 py-2.5">
                  <PersonAvatar
                    person={{
                      id: a.personId,
                      displayName: name,
                      avatarColor: who.color,
                      photoUpdatedAt: who.photoUpdatedAt,
                    }}
                    size={32}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <p className="flex items-baseline gap-1.5 text-sm">
                      <span dir="auto" className="truncate font-semibold">
                        {name}
                      </span>
                      <span className="text-[var(--muted)]">·</span>
                      <span dir="auto" className="truncate text-[var(--ink-2)]">
                        {a.where}
                      </span>
                    </p>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted)]">
                      <span className={cn("font-medium", STATE_CLASS[state])}>
                        {state === "running" ? t("activity.running") : t(`activity.state.${state}`)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Icon name={theirs ? "user" : "laptop"} size={12} />
                        {theirs ? t("activity.onTheirs") : t("activity.onMine")}
                      </span>
                      <span>{`${dayLabel(a.startedAt, now)} · ${timeLabel(a.startedAt)}`}</span>
                      {minutes !== null ? (
                        <span className="tabular-nums">{t("activity.minutes", { count: minutes })}</span>
                      ) : null}
                    </p>
                    {theirs ? <p className="text-xs text-[var(--muted)] italic">{t("activity.summaryOnly")}</p> : null}
                  </div>
                  {a.t3ThreadId ? (
                    <button
                      type="button"
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-[var(--rule)] px-2.5 text-xs font-medium hover:bg-[var(--hover)]"
                      onClick={() => a.t3ThreadId && void openUrl(t3ThreadUrl(a.t3ThreadId))}
                    >
                      <Icon name="link" size={13} />
                      {t("activity.openT3")}
                    </button>
                  ) : null}
                </li>
              )
            })}
          </ol>
        )}
        {items.length > 0 && !end ? (
          <Button
            variant="secondary"
            className="self-center"
            onClick={() => {
              const last = items.at(-1)
              if (last) void load(last.startedAt)
            }}
          >
            {t("activity.more")}
          </Button>
        ) : null}
      </div>
      <Footer close={close} />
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
  const [mode, setMode] = useState<RuntimeMode>(runner?.runtimeMode ?? bot.runtimeMode)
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
            options={RUNTIME_MODES.map((m) => ({ value: m, label: t(`permissions.${m}`) }))}
            pick={(v) => setMode(RUNTIME_MODES.find((m) => m === v) ?? mode)}
          />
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
