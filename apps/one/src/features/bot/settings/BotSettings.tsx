// Bot settings, the whole of sheet `BotSettings` (SheetHost only frames it): a side list of sections beside the open
// one; on a phone the list is the first screen and each section its own page. The pop-up has one size, so nothing
// moves when the section changes or loads. Where it is lives in `ui.sheet`, so links and Back work the same way.
import { memoryItems, notesOf, openBotRequests, placesOf } from "@nawah/client"
import type { GroupId, GuestAccess, Initiative } from "@nawah/contracts"
import { useWindowSize } from "one"
import { useEffect, useRef } from "react"
import { type BotSection, type BotTaskView, openSheet, type Sheet } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { cn, Icon, IconButton, type IconName } from "../../../ui/index.ts"
import { loadAutomations, loadGroupNotes, loadModels, loadNotes, useLoad } from "../../agents/data.ts"
import { loadMePage } from "../../settings/data.ts"
import { BotAvatar } from "../../shell/avatars.tsx"
import { loadRequests } from "../access.tsx"
import { Activity } from "./Activity.tsx"
import { General } from "./General.tsx"
import { Groups, loadBotPlaces, OnePlace } from "./Groups.tsx"
import { Instructions } from "./Instructions.tsx"
import { Memory } from "./Memory.tsx"
import { Move } from "./Move.tsx"
import { focusRing, type PageProps } from "./parts.tsx"
import { People } from "./People.tsx"
import { Permissions } from "./Permissions.tsx"
import { useSaveState } from "./save.ts"
import { TaskEditor } from "./TaskEditor.tsx"
import { TaskPicker, Tasks } from "./Tasks.tsx"
import { Team } from "./Team.tsx"

type BotSettingsSheet = Extract<Sheet, { _tag: "BotSettings" }>

const NAV: ReadonlyArray<readonly ["bot" | "work" | "control", ReadonlyArray<readonly [BotSection, IconName]>]> = [
  [
    "bot",
    [
      ["general", "gear"],
      ["instructions", "file"],
      ["memory", "bookmark"],
    ],
  ],
  [
    "work",
    [
      ["tasks", "clock"],
      ["team", "bot"],
      ["activity", "activity"],
    ],
  ],
  [
    "control",
    [
      ["people", "users"],
      ["permissions", "shieldCheck"],
      ["groups", "globe"],
    ],
  ],
]

/** A task's editor opened without a Group is a page of Bot settings, whatever opened it. */
export const asBotSettings = (s: Sheet | null): BotSettingsSheet | null =>
  s?._tag === "BotSettings"
    ? s
    : s?._tag === "EditAutomation" && s.groupId === undefined
      ? {
          _tag: "BotSettings",
          botId: s.botId,
          tab: "tasks",
          task:
            s.automationId === null
              ? { _tag: "edit", id: null, preset: "blank" }
              : { _tag: "edit", id: s.automationId },
        }
      : null

/** One step back: a new task's editor to its starting points, those and a saved task to the tasks, a move to General, a
 *  Group's memory to that Group, a Group to all of them (`oneGroup`: a Bot of one Group has no such list), a section to
 *  the list of sections (a phone's first screen). Null: there is nothing behind, so it closes. */
export const backInBotSettings = (s: BotSettingsSheet, phone: boolean, oneGroup: boolean): BotSettingsSheet | null => {
  const at = { _tag: "BotSettings", botId: s.botId } as const
  if (s.task?._tag === "edit" && s.task.id === null) return { ...at, tab: "tasks", task: { _tag: "pick" } }
  if (s.task) return { ...at, tab: "tasks" }
  if (s.move) return { ...at, tab: "general" }
  if (s.memory && s.groupId) return { ...at, tab: "groups", groupId: s.groupId }
  if (s.groupId && !oneGroup) return { ...at, tab: "groups" }
  return phone && s.tab ? at : null
}

const SaveState = ({ botId }: { botId: string }) => {
  const s = useSaveState(botId)
  return (
    <span
      role="status"
      className={cn(
        "flex shrink-0 items-center gap-1 text-xs",
        s === "failed" ? "font-medium text-[var(--danger)]" : "text-[var(--muted)]",
      )}
    >
      {s === "saved" ? <Icon name="check" size={14} className="text-[var(--ok)]" /> : null}
      {s === "idle" ? null : t(`bs.save.${s}`)}
    </span>
  )
}

export const BotSettings = ({ s }: { s: BotSettingsSheet }) => {
  const session = useSession()
  const { store } = useSessionState()
  const phone = useWindowSize().width < 768
  const bot = store.bots.find((b) => b.bot.id === s.botId)?.bot
  /** The one Group of a Bot made for it: its memory is the one there. */
  const home = bot?.kind === "group" ? bot.homeGroupId : null
  const notes = useLoad(bot ? (home ? `${s.botId} ${home}` : s.botId) : null, home ? loadGroupNotes : loadNotes)
  const places = useLoad(s.botId, loadBotPlaces)
  // What the model's provider can do decides the modes on offer.
  useLoad(bot?.connectorId ?? null, loadModels)
  const automations = useLoad(s.botId, loadAutomations)
  useEffect(() => {
    // The Bot as it is now: another device may have changed it since this app started.
    void loadMePage(session).catch(() => {})
    void loadRequests(session)
  }, [session])
  const lastGuest = useRef<GuestAccess>("contacts")
  const lastInitiative = useRef<Initiative | null>(null)

  // A Bot that is only for me is in no Group.
  const asked = s.tab === "groups" && bot?.kind === "me" ? "general" : s.tab
  const tab: BotSection | null = asked ?? (phone ? null : "general")
  const groupId = s.groupId ?? (tab === "groups" ? home : null)
  // A page that replaced the one the focus was in takes it: on a phone every page, else a task's.
  const titleRef = useRef<HTMLHeadingElement | null>(null)
  const place = `${phone ? (s.tab ?? "") : ""} ${pageKey(s)}`
  const placeBefore = useRef(place)
  useEffect(() => {
    if (placeBefore.current !== place) titleRef.current?.focus?.({ preventScroll: true })
    placeBefore.current = place
  }, [place])

  if (!bot) return null
  const back = backInBotSettings(s, phone, home !== null)
  const go = (next: BotSection) => openSheet({ _tag: "BotSettings", botId: s.botId, tab: next })
  const counts: Partial<Record<BotSection, number>> = {
    memory: memoryItems(notesOf(store, bot.id, home) ?? "").length,
    tasks: (store.automations[bot.id] ?? []).length,
    groups: home ? 0 : (placesOf(store, bot.id) ?? []).length,
  }
  const waiting = openBotRequests(store).filter((r) => r.botId === bot.id).length

  const word = (section: BotSection) => t(section === "groups" && home ? "bs.groupsOne" : `bs.${section}`)

  const side = (
    <nav
      aria-label={t("title.botSettings")}
      className={cn(
        "flex shrink-0 flex-col overflow-y-auto",
        phone
          ? "min-h-0 flex-1 p-3.5 pb-[max(14px,env(safe-area-inset-bottom))]"
          : "w-[196px] border-e border-[var(--rule)] bg-[var(--surface-2)]/50 px-2 py-3",
      )}
    >
      <div className="flex items-center gap-2.5 px-2 pb-3">
        <BotAvatar bot={bot} size={34} />
        <span className="flex min-w-0 flex-col leading-tight">
          <span dir="auto" className="truncate text-sm font-semibold">
            {bot.displayName}
          </span>
          <span className="text-xs text-[var(--muted)]">{t(bot.paused ? "bs.isPaused" : "bs.isWorking")}</span>
        </span>
      </div>
      {NAV.map(([group, items]) => (
        <section key={group} aria-label={t(`bs.group.${group}`)}>
          <h3 className="px-2 pt-2.5 pb-1 text-xs font-medium text-[var(--muted)]">{t(`bs.group.${group}`)}</h3>
          <ul className="flex flex-col">
            {items.map(([section, icon]) => {
              if (section === "groups" && bot.kind === "me") return null
              const on = section === tab
              const count = counts[section] ?? 0
              return (
                <li key={section}>
                  <button
                    type="button"
                    data-section={section}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-start text-sm transition-colors max-md:min-h-[46px]",
                      focusRing,
                      on ? "bg-[var(--accent-soft)] font-semibold" : "text-[var(--ink-2)] hover:bg-[var(--hover)]",
                    )}
                    onClick={() => go(section)}
                  >
                    <Icon name={icon} size={17} className={cn(on && "text-[var(--accent)]")} />
                    <span className="min-w-0 flex-1">{word(section)}</span>
                    {section === "people" && waiting > 0 ? (
                      <span
                        aria-label={t("bs.waiting", { count: waiting })}
                        className="min-w-[18px] rounded-full bg-[var(--warn)] px-1.5 text-center text-[11px] leading-[18px] font-semibold text-[var(--warn-ink)]"
                      >
                        {waiting}
                      </span>
                    ) : count > 0 ? (
                      <span className="text-xs font-normal text-[var(--muted)] tabular-nums">{count}</span>
                    ) : null}
                    {phone ? (
                      <Icon name="chevronRight" size={14} className="text-[var(--muted)] rtl:-scale-x-100" />
                    ) : null}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </nav>
  )

  const page = { bot, titleRef }
  const open = (section: BotSection) => {
    switch (section) {
      case "general":
        return s.move ? <Move {...page} done={() => go("general")} /> : <General {...page} lastGuest={lastGuest} />
      case "instructions":
        return <Instructions {...page} />
      case "memory":
        return <Memory {...page} load={notes} groupId={home} />
      case "tasks":
        return s.task === undefined ? (
          <Tasks {...page} load={automations} lastInitiative={lastInitiative} />
        ) : s.task._tag === "pick" ? (
          <TaskPicker {...page} />
        ) : s.task.id !== null && store.automations[bot.id] === undefined ? (
          // Its saved task isn't here yet (a link straight to it): the list says it loads, or why not.
          <Tasks {...page} load={automations} lastInitiative={lastInitiative} />
        ) : (
          <TaskEditor
            {...page}
            id={s.task.id}
            {...(s.task.id === null ? { preset: s.task.preset } : {})}
            done={() => go("tasks")}
          />
        )
      case "team":
        return <Team {...page} />
      case "activity":
        return <Activity {...page} />
      case "people":
        return <People {...page} />
      case "permissions":
        return <Permissions {...page} places={places} />
      case "groups":
        return groupId === null ? (
          <Groups {...page} load={places} />
        ) : s.memory ? (
          <GroupMemory {...page} groupId={groupId as GroupId} />
        ) : (
          <OnePlace {...page} groupId={groupId} load={places} />
        )
    }
  }

  return (
    <>
      <header className="flex h-[54px] shrink-0 items-center gap-2 border-b border-[var(--rule)] ps-5 pe-3 max-md:px-2">
        {phone && back ? (
          <IconButton
            icon="back"
            label={t("common.back")}
            className="max-md:h-11 max-md:w-11"
            onClick={() => openSheet(back)}
          />
        ) : null}
        <h2 className={cn("min-w-0 flex-1 truncate text-base font-semibold", phone && !back && "ps-3")}>
          {phone && tab ? word(tab) : t("title.botSettings")}
        </h2>
        <SaveState botId={bot.id} />
        <IconButton
          icon="close"
          label={t("common.close")}
          className="max-md:h-11 max-md:w-11"
          onClick={() => openSheet(null)}
        />
      </header>
      <div className="flex min-h-0 flex-1">
        {phone && tab ? null : side}
        {tab ? (
          // Keyed by page: each opens at its top, and one left behind saves what was typed.
          <main key={`${tab} ${pageKey(s)}`} className="flex min-w-0 flex-1 flex-col">
            {!phone && back ? (
              <button
                type="button"
                className={cn(
                  "mx-5 mt-4 -mb-3 flex items-center gap-1 self-start rounded-md py-1 text-[13px] text-[var(--accent)]",
                  focusRing,
                )}
                onClick={() => openSheet(back)}
              >
                <Icon name="back" size={15} />
                {s.memory && groupId
                  ? (placesOf(store, bot.id)?.find((p) => p.groupId === groupId)?.groupName ?? word("groups"))
                  : t(s.groupId ? "bs.allGroups" : s.move ? "bs.general" : back.task ? "bs.allKinds" : "bs.tasks")}
              </button>
            ) : null}
            {open(tab)}
          </main>
        ) : null}
      </div>
    </>
  )
}

/** One Group's memory, loaded when it opens (its page did already, unless a link led straight here). */
const GroupMemory = ({ groupId, ...page }: PageProps & { groupId: GroupId }) => (
  <Memory {...page} groupId={groupId} load={useLoad(`${page.bot.id} ${groupId}`, loadGroupNotes)} />
)

/** The page inside a section. */
const pageKey = (s: BotSettingsSheet) =>
  s.move ? "move" : s.groupId ? `${s.groupId}${s.memory ? " memory" : ""}` : taskKey(s.task)

const taskKey = (task: BotTaskView | undefined) =>
  task === undefined ? "" : task._tag === "pick" ? "pick" : (task.id ?? `new-${task.preset}`)
