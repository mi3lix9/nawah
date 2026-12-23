// Bot settings › People (specs/permissions §C): requests waiting for me, who may use the Bot, the people and Groups I
// allowed and at what level, who may message it, and what each level may do.
import {
  allowedModes,
  botGrantsOf,
  cappedMode,
  directory,
  GRANT_LEVELS,
  kindHas,
  openBotRequests,
  sameId,
  whoOf,
  withGrant,
  withGrants,
  withoutGrant,
} from "@nawah/client"
import {
  type Bot,
  type Cap,
  type GrantLevel,
  type GroupId,
  type PersonId,
  type PersonWithStatus,
  TOOL_GROUPS,
  type ToolGroup,
} from "@nawah/contracts"
import { type ReactNode, useEffect, useState } from "react"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import type { Session } from "../../../session/session.ts"
import { Button, cn, Icon, type IconName, Input, SearchField, useToast } from "../../../ui/index.ts"
import { useLoad } from "../../agents/data.ts"
import { GroupAvatar, PersonAvatar } from "../../shell/avatars.tsx"
import { modeLimitNote } from "../../new/BotFields.tsx"
import { RequestCard } from "../access.tsx"
import { useAskToOpen } from "./modes.tsx"
import {
  KeptNote,
  focusRing,
  Heading,
  List,
  More,
  NoRows,
  Page,
  PageHead,
  type PageProps,
  PickRow,
  RadioRows,
  rowClass,
} from "./parts.tsx"
import { trackSave, useSaveBot, useSavedText } from "./save.ts"

const loadGrants = (session: Session, botId: string) =>
  session
    .call("bots.grants", { botId: botId as never })
    .then((grants) => session.update((s) => withGrants(s, botId, grants)))

const REMOVE = "remove"

export const People = ({ bot, titleRef }: PageProps) => {
  const { store } = useSessionState()
  const requests = openBotRequests(store).filter((r) => r.botId === bot.id)
  return (
    <Page>
      <PageHead titleRef={titleRef} title={t("bs.people")} lead={t("bs.peopleLead", { name: iso(bot.displayName) })} />
      {requests.length > 0 ? (
        <section aria-label={t("access.requests")} className="mb-5">
          <h4 className="mb-2 text-sm font-semibold">{t("access.requests")}</h4>
          <ul className="flex flex-col gap-2">
            {requests.map((r) => (
              <li key={r.id}>
                <RequestCard request={r} handle={bot.handle} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {bot.kind === "me" ? <NoRows load={null} empty={t("bs.peopleMe")} /> : <Access bot={bot} />}
    </Page>
  )
}

const Access = ({ bot }: { bot: Bot }) => {
  const save = useSaveBot(bot)
  const { otherPlaces } = kindHas(bot.kind)
  return (
    <>
      <h4 className="mb-2 text-sm font-semibold">{t("bs.whoUses")}</h4>
      <RadioRows
        label={t("bs.whoUses")}
        value={bot.useAccess}
        options={(["owner", "granted", "members"] as const).map((v) => ({
          value: v,
          title: t(v === "members" && !otherPlaces ? "bs.use.here" : `bs.use.${v}`),
          sub: t(v === "members" && !otherPlaces ? "bs.use.hereHint" : `bs.use.${v}Hint`),
        }))}
        pick={(useAccess) => void save({ useAccess })}
      />
      <Grants bot={bot} />
      {otherPlaces ? (
        <div className="mt-4">
          <List>
            <li>
              <PickRow
                title={t("bs.whoMessages")}
                value={bot.chatAccess}
                options={(["owner", "granted", "everyone"] as const).map((v) => ({
                  value: v,
                  label: t(`access.chat.${v}`),
                }))}
                pick={(v) => void save({ chatAccess: v as Bot["chatAccess"] })}
              />
            </li>
          </List>
        </div>
      ) : (
        <p className="mt-4 px-1 text-[13px] text-[var(--muted)]">{t("bs.noPrivate")}</p>
      )}
      <More title={t("access.caps")}>
        <p className="text-[13px] text-[var(--muted)]">{t("access.capsHint")}</p>
        <LevelCard bot={bot} level="trusted" />
        <LevelCard bot={bot} level="user" />
      </More>
    </>
  )
}

const Grants = ({ bot }: { bot: Bot }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const load = useLoad(bot.id, loadGrants)
  const [adding, setAdding] = useState(false)
  const grants = botGrantsOf(store, bot.id)
  const known = store.botGrants[bot.id] !== undefined
  const dir = directory(store)
  const failed = (e: Error) => toast(e.message)
  const set = (subjectKind: "person" | "group", subjectId: string, level: GrantLevel) =>
    void trackSave(bot.id, session.call("bots.setGrant", { botId: bot.id, subjectKind, subjectId, level })).then(
      (grant) => session.update((s) => withGrant(s, grant)),
      failed,
    )
  const remove = (subjectKind: "person" | "group", subjectId: string) =>
    void trackSave(bot.id, session.call("bots.removeGrant", { botId: bot.id, subjectKind, subjectId })).then(
      () => session.update((s) => withoutGrant(s, bot.id, subjectKind, subjectId)),
      failed,
    )
  return (
    <section aria-label={t("bs.allowed")}>
      <Heading hint={t("access.peopleHint")}>{t("bs.allowed")}</Heading>
      {!known || grants.length === 0 ? (
        <NoRows load={known ? null : load} empty={t("access.noGrants")} />
      ) : (
        <List label={t("bs.allowed")}>
          {grants.map((g) => {
            const who = whoOf(dir, g.subjectId)
            const name = g.subjectName || who.name
            const group = store.home.find((r) => r.type === "group" && r.group.id === g.subjectId)
            return (
              <li key={`${g.subjectKind}:${g.subjectId}`}>
                <PickRow
                  auto
                  title={name}
                  label={t("access.level", { name })}
                  sub={t(g.subjectKind === "group" ? "title.group" : "bs.person")}
                  lead={
                    g.subjectKind === "group" ? (
                      <GroupAvatar
                        group={
                          group?.type === "group"
                            ? group.group
                            : { id: g.subjectId as GroupId, name, photoUpdatedAt: null }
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
                    )
                  }
                  value={g.level}
                  options={[
                    ...GRANT_LEVELS.map((l) => ({ value: l, label: t(`level.${l}`) })),
                    { value: REMOVE, label: t("common.remove"), icon: "trash", danger: true, separated: true },
                  ]}
                  pick={(v) =>
                    v === REMOVE ? remove(g.subjectKind, g.subjectId) : set(g.subjectKind, g.subjectId, v as GrantLevel)
                  }
                />
              </li>
            )
          })}
        </List>
      )}
      <div className="mt-2.5">
        {adding ? (
          <AddGrant
            taken={new Set(grants.map((g) => `${g.subjectKind}:${g.subjectId}`))}
            pick={(kind, id) => {
              setAdding(false)
              set(kind, id, "user")
            }}
          />
        ) : (
          <Button variant="secondary" className="max-md:h-11" onClick={() => setAdding(true)}>
            <Icon name="plus" size={15} />
            {t("access.add")}
          </Button>
        )}
      </div>
    </section>
  )
}

/** Finds a person or one of my Groups to allow. */
const AddGrant = ({
  taken,
  pick,
}: {
  /** "person:<id>" and "group:<id>" already on the list. */
  taken: ReadonlySet<string>
  pick: (kind: "person" | "group", id: string) => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const [query, setQuery] = useState("")
  const [people, setPeople] = useState<ReadonlyArray<PersonWithStatus> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const q = query.trim().toLowerCase()
  useEffect(() => {
    setPeople(null)
    setError(null)
    if (q === "") return
    let live = true
    const timer = setTimeout(
      () =>
        void session.call("people.search", { query: q, limit: 8 }).then(
          (found) => live && setPeople(found),
          (e: Error) => live && setError(e.message),
        ),
      150,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [session, q])
  const me = store.me?.person.id
  const shown = (people ?? []).filter((p) => !sameId(p.person.id, me) && !taken.has(`person:${p.person.id}`))
  const groups =
    q === ""
      ? []
      : store.home
          .flatMap((r) => (r.type === "group" ? [r.group] : []))
          .filter((g) => g.name.toLowerCase().includes(q) && !taken.has(`group:${g.id}`))
          .slice(0, 5)
  const option = (key: string, avatar: ReactNode, name: string, side: string, choose: () => void) => (
    <li key={key}>
      <button type="button" className={cn(rowClass, focusRing, "hover:bg-[var(--hover)]")} onClick={choose}>
        {avatar}
        <span dir="auto" className="min-w-0 flex-1 truncate">
          {name}
        </span>
        <span className="text-xs text-[var(--muted)]">{side}</span>
        <Icon name="plus" size={15} className="text-[var(--muted)]" />
      </button>
    </li>
  )
  return (
    <div className="flex flex-col gap-2">
      <SearchField label={t("access.search")} value={query} onChange={setQuery} autoFocus />
      {q === "" ? null : shown.length === 0 && groups.length === 0 ? (
        <p role="status" className="px-1 text-[13px] text-[var(--muted)]">
          {error ?? t(people === null ? "common.loading" : "access.noMatches")}
        </p>
      ) : (
        <List label={t("access.search")}>
          {shown.map((p) =>
            option(
              p.person.id,
              <PersonAvatar person={p.person} size={28} />,
              p.person.displayName,
              `@${p.person.handle}`,
              () => pick("person", p.person.id),
            ),
          )}
          {groups.map((g) =>
            option(g.id, <GroupAvatar group={g} size={28} />, g.name, t("title.group"), () => pick("group", g.id)),
          )}
        </List>
      )}
    </div>
  )
}

const LEVEL_ICONS = { trusted: "shieldCheck", user: "user" } as const
const TOOL_ICONS: Record<ToolGroup, IconName> = {
  read: "search",
  send: "send",
  threads: "thread",
  content: "file",
  admin: "gear",
}

const LevelCard = ({ bot, level }: { bot: Bot; level: "trusted" | "user" }) => {
  const save = useSaveBot(bot)
  const { store } = useSessionState()
  const modes = allowedModes(store)
  const limit = modeLimitNote(store, "bs.mode")
  const cap = bot.levelCaps[level]
  const { guard, dialog } = useAskToOpen(bot.id)
  const set = (change: (cap: Cap) => Partial<Cap>) =>
    save((b) => ({ levelCaps: { ...b.levelCaps, [level]: { ...b.levelCaps[level], ...change(b.levelCaps[level]) } } }))
  const turns = useSavedText({
    key: `${bot.id}:turns-${level}`,
    saved: String(cap.turnsPerHour),
    save: (v) => set(() => ({ turnsPerHour: Number(v) })),
    clean: (s) => {
      const n = Math.round(Number(s))
      return s.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 10_000 ? String(n) : null
    },
  })
  return (
    <section aria-label={t(`level.${level}`)} className="overflow-hidden rounded-xl border border-[var(--rule)]">
      <h5 className="flex items-center gap-2 bg-[var(--surface-2)] px-3.5 py-2 text-sm font-semibold">
        <Icon name={LEVEL_ICONS[level]} size={15} className="text-[var(--accent)]" />
        {t(`level.${level}`)}
      </h5>
      {dialog}
      <KeptNote field={turns} />
      <PickRow
        title={t("access.mode")}
        label={`${t(`level.${level}`)}, ${t("access.mode")}`}
        value={cap.runtimeMode ? cappedMode(store, cap.runtimeMode) : "bot"}
        options={[
          { value: "bot", label: t("access.botsMode") },
          ...modes.map((m) => ({ value: m, label: t(`bs.mode.${m}`) })),
        ]}
        pick={(v) => {
          const runtimeMode = modes.find((m) => m === v) ?? null
          const levelCaps = { ...bot.levelCaps, [level]: { ...cap, runtimeMode } }
          guard({ bot: { levelCaps } }, () => void set(() => ({ runtimeMode })))
        }}
      />
      {limit ? <p className="px-3.5 pb-2.5 text-xs text-[var(--muted)]">{limit}</p> : null}
      <div className="flex flex-col gap-2 border-t border-[var(--rule)] px-3.5 py-2.5">
        <span className="text-sm font-semibold">{t("access.tools")}</span>
        <div role="group" aria-label={t("access.tools")} className="flex flex-wrap gap-1.5">
          {TOOL_GROUPS.map((tool) => {
            const on = cap.tools.includes(tool)
            return (
              <button
                key={tool}
                type="button"
                aria-pressed={on}
                className={cn(
                  "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] max-md:min-h-11",
                  on
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold"
                    : "border-[var(--rule)] text-[var(--ink-2)] hover:bg-[var(--hover)]",
                )}
                onClick={() =>
                  void set((c) => ({
                    tools: TOOL_GROUPS.filter((x) => (x === tool ? !on : c.tools.includes(x))),
                  }))
                }
              >
                <Icon name={on ? "check" : TOOL_ICONS[tool]} size={13} />
                {t(`tool.${tool}`)}
              </button>
            )
          })}
        </div>
      </div>
      <label className={cn(rowClass, "border-t border-[var(--rule)]")}>
        <span className="flex-1 font-semibold">{t("access.turns")}</span>
        <Input
          type="number"
          min={0}
          max={10000}
          inputMode="numeric"
          dir="ltr"
          className="w-20 shrink-0 text-end tabular-nums max-md:h-11"
          value={turns.value}
          onChange={(e) => turns.set(e.currentTarget.value)}
          onBlur={() => void turns.commit()}
          onKeyDown={(e) => {
            if (e.key === "Enter") void turns.commit()
          }}
        />
      </label>
    </section>
  )
}
