// Port of apps/web/src/features/group/settings.ts: a compact profile (photo, name with a pen to rename, counts, Add
// people or Bots) over two tabs. Members ends with Leave Group; Rooms lists rooms by Section, and owner and admins add
// rooms and Sections, edit and move rooms there. Form state is this sheet's own (the web kept it in `Sheet`).
import {
  botDot,
  botStateWords,
  can,
  type GroupView,
  isRoomName,
  isWorkspace,
  orderedRooms,
  presenceOf,
  roomNameInput,
  shownName,
  statusWords,
  connectionsOn,
  type Store,
} from "@nawah/client"
import { type ConversationMembers, isBotMember } from "@nawah/contracts"
import { dirOf, locale } from "@nawah/ui/i18n"
import { Link } from "one"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { goHome, navigate, roomHref } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  BotBadge,
  Button,
  cn,
  Icon,
  type IconName,
  Menu,
  type MenuItem,
  SearchField,
  useToast,
} from "../../ui/index.ts"
import { BotAvatar, GroupAvatar, PersonAvatar, photoKey } from "../shell/avatars.tsx"
import { reloadGroup } from "./data.ts"
import { openComposer } from "../stories/data.ts"
import { RoomGlyph } from "./header.tsx"
import { pickPhoto } from "./pick.ts"
import { PhotoError, PhotoMenu } from "./PhotoMenu.tsx"
import { SettingsGroup, SettingsRow } from "../settings/parts.tsx"
import { BansTab } from "./roles/BansTab.tsx"
import { GeneralTab } from "./roles/GeneralTab.tsx"
import { InvitesTab } from "./roles/InvitesTab.tsx"
import { MemberRow } from "./roles/MemberRow.tsx"
import { ConnectionsTab } from "../agents/ConnectionsTab.tsx"
import { GroupBotsTab } from "./BotsTab.tsx"
import { GroupAutomationsTab } from "../agents/GroupAutomationsTab.tsx"
import { TemplatesTab } from "../agents/Templates.tsx"
import { GroupStickersTab } from "../stickers/StickersPage.tsx"
import { RolesTab } from "./roles/RolesTab.tsx"
import { useRoles } from "./roles/useRoles.ts"
import { GroupReader } from "../summaries/GroupReader.tsx"

export type Tab =
  | "general"
  | "members"
  | "roles"
  | "bans"
  | "invites"
  | "rooms"
  | "connections"
  | "automations"
  | "templates"
  | "stickers"
  | "bots"
type RoomRow = GroupView["rooms"][number]

const ALL_TABS: ReadonlyArray<{
  readonly tab: Tab
  readonly icon: IconName
  readonly word: () => string
  /** Shown only to members who may use it. */
  readonly shown?: (view: GroupView, store: Store) => boolean
}> = [
  { tab: "general", icon: "info", word: () => t("perm.tab.general") },
  { tab: "members", icon: "users", word: () => t("membersTitle") },
  { tab: "bots", icon: "bot", word: () => t("gb.title"), shown: (v) => can(v.myPermissions, "ManageBots") },
  { tab: "roles", icon: "shield", word: () => t("perm.tab.roles") },
  { tab: "bans", icon: "ban", word: () => t("perm.tab.bans"), shown: (v) => can(v.myPermissions, "BanMembers") },
  {
    tab: "invites",
    icon: "link",
    word: () => t("perm.tab.invites"),
    shown: (v) => can(v.myPermissions, "CreateInvites"),
  },
  { tab: "rooms", icon: "hash", word: () => t("roomsTitle") },
  {
    tab: "stickers",
    icon: "sticker",
    word: () => t("stickers.tab"),
    shown: (v) => can(v.myPermissions, "ManageStickers"),
  },
  { tab: "connections", icon: "link", word: () => t("ag.connections"), shown: (_, store) => connectionsOn(store) },
  {
    tab: "automations",
    icon: "clock",
    word: () => t("ag.automations"),
    shown: (v) => can(v.myPermissions, "ManageGroup"),
  },
  { tab: "templates", icon: "file", word: () => t("ag.templates"), shown: (v) => can(v.myPermissions, "ManageGroup") },
]

const tabsOf = (view: GroupView, store: Store) => ALL_TABS.filter((x) => !x.shown || x.shown(view, store))

/** Arrow keys follow the reading direction and wrap; Home and End jump to the ends. */
const keyTab = (TABS: ReturnType<typeof tabsOf>, from: Tab, key: string): Tab | undefined => {
  const i = TABS.findIndex((x) => x.tab === from)
  const forward = dirOf(locale()) === "rtl" ? "ArrowLeft" : "ArrowRight"
  const backward = forward === "ArrowRight" ? "ArrowLeft" : "ArrowRight"
  const n = TABS.length
  const at =
    key === forward ? (i + 1) % n : key === backward ? (i - 1 + n) % n : key === "Home" ? 0 : key === "End" ? n - 1 : -1
  return at < 0 ? undefined : TABS[at]!.tab
}

/** Escape cancels the inline edit it is in, and stops there: the dialog stays open. */
const onEscape = (f: () => void) => (k: { key: string; preventDefault: () => void; stopPropagation: () => void }) => {
  if (k.key !== "Escape") return
  k.preventDefault()
  k.stopPropagation()
  f()
}

const FIELD =
  "h-8 min-w-0 rounded-md border border-[var(--rule)] bg-[var(--bg)] px-2.5 text-sm text-[var(--ink)] shadow-xs outline-none placeholder:text-[var(--muted)] focus-visible:border-[var(--ink-2)] focus-visible:ring-2 focus-visible:ring-[var(--ring,var(--rule))]"

/** A small square icon button for inline Save / Cancel / … */
const Tool = ({
  label,
  icon,
  submit,
  accent,
  className,
  disabled,
  busy,
  onClick,
}: {
  label: string
  icon: IconName
  submit?: boolean
  accent?: boolean
  className?: string
  disabled?: boolean
  busy?: boolean
  onClick?: () => void
}) => (
  <button
    type={submit ? "submit" : "button"}
    aria-label={label}
    aria-busy={busy || undefined}
    disabled={disabled}
    onClick={onClick}
    className={cn(
      "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--hover)] focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40",
      accent ? "text-[var(--accent)]" : "text-[var(--muted)] hover:text-[var(--ink)]",
      className,
    )}
  >
    <Icon name={icon} size={16} />
  </button>
)

export const RoleTag = ({ role }: { role: "owner" | "admin" | "member" | undefined }) =>
  role ? (
    <span
      className={cn(
        "rounded-md px-1.5 py-0.5 text-xs font-medium",
        role === "member"
          ? "text-[var(--muted)]"
          : "bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-[var(--accent)]",
      )}
    >
      {t(`role.${role}`)}
    </span>
  ) : null

const matches = (q: string, ...words: ReadonlyArray<string>) =>
  q === "" || words.some((w) => w.toLowerCase().includes(q))

/** "6 members · 2 Bots" */
export const memberCount = (people: number, bots: number) =>
  bots > 0
    ? `${t("group.members", { count: people })} · ${t("group.bots", { count: bots })}`
    : t("group.members", { count: people })

/** Where a room lands one step up or down among its Section's rooms: between the next two positions. */
const stepPosition = (siblings: ReadonlyArray<RoomRow>, i: number, by: -1 | 1): number | null => {
  const a = siblings[i + by]
  if (!a) return null
  const b = siblings[i + 2 * by]
  return b ? (a.room.position + b.room.position) / 2 : a.room.position + by
}

/** A form that submits on Enter without a page load (web <form>, native onSubmit). */
const Form = ({
  label,
  className,
  onSubmit,
  onEscape: escape,
  children,
}: {
  label: string
  className: string
  onSubmit: () => void
  onEscape: () => void
  children: ReactNode
}) => (
  <form
    aria-label={label}
    className={className}
    onSubmit={(e) => {
      e.preventDefault()
      onSubmit()
    }}
    onKeyDown={onEscape(escape)}
  >
    {children}
  </form>
)

export const GroupSettings = ({ groupId, tab: initialTab }: { groupId: string; tab?: Tab | undefined }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const view = store.groups[groupId]
  const [tab, setTab] = useState<Tab>(initialTab ?? "members")
  useRoles(groupId)
  const [members, setMembers] = useState<ConversationMembers | null>(null)
  const [query, setQuery] = useState("")
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(view?.group.name ?? "")
  const [error, setError] = useState<string | null>(null)
  const [newSection, setNewSection] = useState<string | null>(null)
  const [roomEdit, setRoomEdit] = useState<{ roomId: string; name: string; topic: string } | null>(null)
  const [busy, setBusy] = useState<"group" | "rooms" | null>(null)
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({})
  const nameRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    let live = true
    session
      .call("groups.members", { groupId: groupId as never })
      .then((m) => live && setMembers(m))
      .catch((e: Error) => live && toast(e.message))
    return () => {
      live = false
    }
  }, [session, groupId])

  // Renaming selects the name, like the web's HtmlCommand.select.
  useEffect(() => {
    if (renaming) nameRef.current?.select?.()
  }, [renaming])

  if (!view)
    return (
      <p role="status" className="p-5 text-sm text-[var(--muted)]">
        {t("common.loading")}
      </p>
    )

  const canEdit = can(view.myPermissions, "ManageGroup")
  const manageRooms = can(view.myPermissions, "ManageRooms")
  const TABS = tabsOf(view, store)
  // A tab I lost the right to (a role changed while open) falls back to Members.
  const shownTab: Tab = TABS.some((x) => x.tab === tab) ? tab : "members"
  const count = members ? members.people.length + members.bots.length : view.members.length
  const bots = members ? members.bots.length : view.members.filter((m) => isBotMember(m.memberId)).length
  const online = members?.people.filter((p) => presenceOf(store, p) === "online").length ?? 0
  const hasPhoto = view.group.photoUpdatedAt !== null

  /** A settings save: failures show inline (a missing photo bucket, say), like the web's FailedGroupSettings. */
  const save = async (kind: "group" | "rooms", f: () => Promise<unknown>) => {
    if (busy) return false
    setBusy(kind)
    setError(null)
    try {
      await f()
      await reloadGroup(session, groupId)
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }

  const setPhoto = (photo: { contentType: "image/jpeg"; data: string } | null) =>
    save("group", () => session.call("groups.setPhoto", { groupId: groupId as never, photo }))

  const pick = () =>
    void pickPhoto().then(
      (photo) => photo && setPhoto(photo),
      (e: Error) => setError(e.message),
    )

  const submitName = async () => {
    const n = name.trim()
    if (n === "" || n.length > 80) return
    if (await save("group", () => session.call("groups.update", { groupId: groupId as never, name: n }))) {
      setRenaming(false)
      setName(n)
    }
  }
  const cancelRename = () => {
    setName(view.group.name)
    setRenaming(false)
    setError(null)
  }

  const selectTab = (next: Tab, focus: boolean) => {
    setTab(next)
    if (focus) tabRefs.current[next]?.focus?.()
  }

  const photo = <GroupAvatar group={view.group} size={64} alt={t("groupPhoto", { name: view.group.name })} />

  return (
    <div className="flex min-h-[calc(100%-61px)] flex-col bg-[var(--bg)]">
      <section aria-label={t("photo")} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 pt-4 pb-4">
        {canEdit ? (
          <PhotoMenu
            avatar={photo}
            rounded="rounded-[18px]"
            side="inline-end"
            pick={pick}
            view={
              hasPhoto
                ? () => {
                    const key = photoKey(view.group)
                    if (key) openSheet({ _tag: "PhotoView", key, name: view.group.name })
                  }
                : null
            }
            remove={hasPhoto ? () => void setPhoto(null) : null}
          />
        ) : (
          <span className="shrink-0">{photo}</span>
        )}
        <div className="min-w-0 flex-1">
          {canEdit && renaming ? (
            <Form
              label={t("renameGroup")}
              className="flex items-center gap-1"
              onSubmit={() => void submitName()}
              onEscape={cancelRename}
            >
              <input
                ref={nameRef}
                aria-label={t("new.groupName")}
                maxLength={80}
                dir="auto"
                autoComplete="off"
                autoFocus
                className={cn(FIELD, "h-9 flex-1 text-base font-semibold")}
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
              />
              <Tool
                label={t("settings.saveName")}
                icon="check"
                submit
                accent
                busy={busy === "group"}
                disabled={
                  name.trim() === "" || name.trim().length > 80 || name.trim() === view.group.name || busy !== null
                }
              />
              <Tool label={t("common.cancel")} icon="close" onClick={cancelRename} />
            </Form>
          ) : (
            <div className="flex min-w-0 items-center gap-1">
              <p dir="auto" className="truncate text-lg leading-tight font-semibold">
                {view.group.name}
              </p>
              {canEdit ? (
                <Tool
                  label={t("renameGroup")}
                  icon="edit"
                  onClick={() => {
                    setName(view.group.name)
                    setError(null)
                    setRenaming(true)
                  }}
                />
              ) : null}
            </div>
          )}
          <p className="mt-0.5 truncate text-sm text-[var(--muted)]">
            {[
              memberCount(count - bots, bots),
              online > 0 ? t("onlineCount", { count: online }) : null,
              t("roomsCount", { count: view.rooms.length }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {can(view.myPermissions, "CreateInvites") || can(view.myPermissions, "AddBots") ? (
          <Button
            variant="secondary"
            className="gap-1.5 text-sm max-sm:w-full max-sm:justify-center"
            onClick={() => openSheet({ _tag: "AddMembers", groupId })}
          >
            <Icon name="plus" size={16} />
            {t("addMembers")}
          </Button>
        ) : null}
        {canEdit && store.server.rules.stories ? (
          <Button
            variant="secondary"
            className="gap-1.5 text-sm max-sm:w-full max-sm:justify-center"
            onClick={() => {
              openSheet(null)
              openComposer(groupId)
            }}
          >
            <Icon name="camera" size={16} />
            {t("story.postGroup")}
          </Button>
        ) : null}
      </section>
      {error ? (
        <div className="px-5 pb-3">
          <PhotoError reason={error} />
        </div>
      ) : null}
      <div className="shrink-0 overflow-x-auto [scrollbar-width:none] bg-[var(--bg)] px-5 pb-3 max-md:sticky max-md:top-[61px] max-md:z-10">
        <div
          role="tablist"
          aria-label={t("groupTabs")}
          className="inline-flex h-9 items-center rounded-lg bg-[var(--surface-2)] p-1 text-[var(--muted)]"
        >
          {TABS.map((x) => {
            const on = x.tab === shownTab
            return (
              <button
                key={x.tab}
                ref={(el) => {
                  tabRefs.current[x.tab] = el
                }}
                type="button"
                role="tab"
                id={`group-tab-${x.tab}`}
                aria-selected={on}
                aria-controls="group-tab-panel"
                tabIndex={on ? 0 : -1}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md border px-3 text-sm font-medium whitespace-nowrap transition-[color,background-color,box-shadow] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
                  on
                    ? "border-[color-mix(in_srgb,var(--rule)_70%,transparent)] bg-[var(--bg)] text-[var(--ink)] shadow-sm"
                    : "border-transparent hover:text-[var(--ink)]",
                )}
                onClick={() => selectTab(x.tab, false)}
                onKeyDown={(k) => {
                  const next = keyTab(TABS, x.tab, k.key)
                  if (!next) return
                  k.preventDefault()
                  selectTab(next, true)
                }}
              >
                <Icon name={x.icon} size={15} />
                {x.word()}
                {x.tab === "members" ? (
                  <span
                    aria-hidden="true"
                    className="rounded-full bg-[color-mix(in_srgb,var(--ink)_8%,transparent)] px-1.5 text-xs leading-5 tabular-nums"
                  >
                    {String(count)}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      </div>
      <div
        role="tabpanel"
        id="group-tab-panel"
        aria-labelledby={`group-tab-${shownTab}`}
        className="flex flex-1 flex-col gap-4 bg-[var(--surface-2)]/40 px-3 pt-4 pb-5 md:px-4"
      >
        {shownTab === "general" ? (
          <GeneralTab view={view} members={members} />
        ) : shownTab === "members" ? (
          <Members view={view} members={members} query={query} setQuery={setQuery} />
        ) : shownTab === "bots" ? (
          <>
            <GroupBotsTab view={view} />
            {members ? <GroupReader view={view} bots={members.bots} /> : null}
          </>
        ) : shownTab === "roles" ? (
          <RolesTab view={view} members={members} />
        ) : shownTab === "bans" ? (
          <BansTab view={view} />
        ) : shownTab === "invites" ? (
          <InvitesTab view={view} />
        ) : shownTab === "stickers" ? (
          <GroupStickersTab groupId={groupId} />
        ) : shownTab === "connections" ? (
          <ConnectionsTab view={view} />
        ) : shownTab === "automations" ? (
          <GroupAutomationsTab view={view} />
        ) : shownTab === "templates" ? (
          <TemplatesTab view={view} />
        ) : (
          <Rooms
            view={view}
            canEdit={manageRooms}
            busy={busy === "rooms"}
            save={save}
            newSection={newSection}
            setNewSection={(v) => {
              setNewSection(v)
              if (v !== null) setRoomEdit(null)
            }}
            roomEdit={roomEdit}
            setRoomEdit={(v) => {
              setRoomEdit(v)
              if (v !== null) setNewSection(null)
            }}
          />
        )}
      </div>
    </div>
  )
}

const Members = ({
  view,
  members,
  query,
  setQuery,
}: {
  view: GroupView
  members: ConversationMembers | null
  query: string
  setQuery: (q: string) => void
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const roleOf = (id: string) => view.members.find((m) => m.memberId === id)?.role
  const q = query.trim().toLowerCase()
  if (!members)
    return (
      <p role="status" className="px-3 text-sm text-[var(--muted)]">
        {t("common.loading")}
      </p>
    )
  const people = members.people.filter((p) => matches(q, shownName(p.person), p.person.handle))
  const bots = members.bots.filter((b) => matches(q, b.bot.displayName, b.bot.handle))
  const leave = () => {
    openSheet(null)
    session
      .call("groups.leave", { groupId: view.group.id as never })
      .then(goHome)
      .catch((e: Error) => toast(e.message))
  }
  return (
    <>
      <SearchField label={t("searchMembers")} value={query} onChange={setQuery} />
      {people.length === 0 && bots.length === 0 ? (
        <p role="status" className="px-3 text-sm text-[var(--muted)]">
          {t("noMembersMatch", { query })}
        </p>
      ) : null}
      {people.length > 0 ? (
        <SettingsGroup title={`${t("new.people")} · ${people.length}`} label={t("membersTitle")}>
          {people.map((p) => (
            <MemberRow
              key={p.person.id}
              view={view}
              memberId={p.person.id}
              name={shownName(p.person)}
              lead={<PersonAvatar person={p.person} size={36} dot={presenceOf(store, p)} />}
              label={
                <span dir="auto" className="font-medium">
                  {shownName(p.person)}
                </span>
              }
              sub={
                <>
                  <span dir="ltr">@{p.person.handle}</span>
                  {` · ${statusWords(store, p, Date.now())}`}
                </>
              }
              tag={roleOf(p.person.id) === "owner" ? <RoleTag role="owner" /> : null}
            />
          ))}
        </SettingsGroup>
      ) : null}
      {bots.length > 0 ? (
        <SettingsGroup title={`${t("bots")} · ${bots.length}`}>
          {bots.map((b) => (
            <MemberRow
              key={b.bot.id}
              view={view}
              memberId={b.bot.id}
              name={b.bot.displayName}
              lead={<BotAvatar bot={b.bot} size={36} dot={botDot(store, b)} />}
              label={<span dir="auto">{b.bot.displayName}</span>}
              tag={<BotBadge />}
              sub={
                <>
                  <span dir="ltr">@{b.bot.handle}</span>
                  {` · ${botStateWords(b.status.state, b.status.detail)}`}
                </>
              }
            />
          ))}
        </SettingsGroup>
      ) : null}
      {q === "" ? <GroupReader view={view} bots={members.bots} /> : null}
      {/* Leaving is about membership, so it closes the member list (WhatsApp's "Exit group"). Owners can't leave, and
          in a workspace nobody does. */}
      {view.me.role !== "owner" && !isWorkspace(store) ? (
        <SettingsGroup label={t("group.leave")}>
          <SettingsRow
            icon="logout"
            label={t("group.leave")}
            ariaLabel={t("group.leave")}
            sub={t("leaveHint")}
            tone="danger"
            onClick={leave}
          />
        </SettingsGroup>
      ) : null}
    </>
  )
}

/** A card like SettingsGroup, but rows may open a menu, so nothing clips; rows round their own corners. */
const RoomsCard = ({
  title,
  label,
  action,
  children,
}: {
  title?: string | undefined
  label: string
  action?: ReactNode
  children: ReactNode
}) => (
  <section aria-label={label}>
    {title ? (
      <div className="flex items-center gap-1 px-1 pb-2">
        <h3 dir="auto" className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--muted)]">
          {title}
        </h3>
        {action}
      </div>
    ) : null}
    <ul className="rounded-xl border border-[var(--rule)] bg-[var(--bg)] shadow-xs [&>li]:border-b [&>li]:border-[var(--rule)] [&>li:last-child]:border-b-0 [&>li:first-child]:rounded-t-xl [&>li:last-child]:rounded-b-xl [&>li>*]:rounded-[inherit]">
      {children}
    </ul>
  </section>
)

type Save = (kind: "group" | "rooms", f: () => Promise<unknown>) => Promise<boolean>

const RoomMenu = ({
  view,
  siblings,
  i,
  canEdit,
  save,
  onEdit,
}: {
  view: GroupView
  siblings: ReadonlyArray<RoomRow>
  i: number
  /** ManageRooms: edit, move and delete. Permissions shows on its own with ManageRoles. */
  canEdit: boolean
  save: Save
  onEdit: () => void
}) => {
  const session = useSession()
  const room = siblings[i]!.room
  const [open, setOpen] = useState(false)
  const endOf = (sectionId: string | null) =>
    Math.max(-1, ...view.rooms.filter((r) => r.room.sectionId === sectionId).map((r) => r.room.position)) + 1
  const up = stepPosition(siblings, i, -1)
  const down = stepPosition(siblings, i, 1)
  const targets = [
    ...(room.sectionId !== null ? [{ id: null as string | null, name: t("noSection") }] : []),
    ...[...view.sections]
      .sort((a, b) => a.position - b.position)
      .filter((x) => x.id !== room.sectionId)
      .map((x) => ({ id: x.id as string | null, name: x.name })),
  ]
  const move = (sectionId: string | null, position: number) =>
    void save("rooms", () =>
      session.call("groups.moveRoom", { roomId: room.id as never, sectionId: sectionId as never, position }),
    )
  const manageRoles = can(view.myPermissions, "ManageRoles")
  const editItems: Array<MenuItem> = [
    { value: "edit", label: t("roomEditTitle"), icon: "edit" },
    { value: "settings", label: t("roomSettings"), icon: "gear" },
  ]
  const moveItems: Array<MenuItem> = [
    ...(up !== null ? [{ value: "up", label: t("moveUp") }] : []),
    ...(down !== null ? [{ value: "down", label: t("moveDown") }] : []),
    ...targets.map((x, n) => ({
      value: `to:${x.id ?? ""}`,
      label: x.name,
      ...(n === 0 && { separated: true, heading: t("moveToSection") }),
    })),
    // The last room stays: a Group always has one.
    ...(view.rooms.length > 1
      ? [{ value: "delete", label: t("deleteRoom"), icon: "trash" as const, danger: true, separated: true }]
      : []),
  ]
  const items: Array<MenuItem> = [
    ...(canEdit ? editItems : []),
    ...(manageRoles ? [{ value: "permissions", label: t("perm.tab.permissions"), icon: "shield" as const }] : []),
    ...(canEdit ? moveItems : []),
  ]
  const pick = (v: string) => {
    if (v === "edit") onEdit()
    else if (v === "settings")
      openSheet({ _tag: "RoomSettings", groupId: view.group.id, roomId: room.id, fromGroup: true })
    else if (v === "permissions")
      openSheet({ _tag: "RoomSettings", groupId: view.group.id, roomId: room.id, fromGroup: true, tab: "permissions" })
    else if (v === "up" && up !== null) move(room.sectionId, up)
    else if (v === "down" && down !== null) move(room.sectionId, down)
    else if (v === "delete") openSheet({ _tag: "DeleteRoom", groupId: view.group.id, roomId: room.id, name: room.name })
    else if (v.startsWith("to:")) {
      const id = v.slice(3) || null
      move(id, endOf(id))
    }
  }
  return (
    <div className="relative shrink-0 pe-1.5">
      <Menu
        label={t("roomOptions", { name: room.name })}
        items={items}
        onPick={pick}
        open={open}
        onOpenChange={setOpen}
        trigger={
          <button
            type="button"
            aria-label={t("roomOptions", { name: room.name })}
            className={cn(
              "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)] focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:outline-none",
              !open && "md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100",
            )}
          >
            <Icon name="more" size={16} />
          </button>
        }
      />
    </div>
  )
}

const RoomEditRow = ({
  room,
  edit,
  setEdit,
  busy,
  save,
}: {
  room: RoomRow["room"]
  edit: { roomId: string; name: string; topic: string }
  setEdit: (v: { roomId: string; name: string; topic: string } | null) => void
  busy: boolean
  save: Save
}) => {
  const session = useSession()
  const unchanged = edit.name === room.name && edit.topic.trim() === (room.topic ?? "")
  const ref = useRef<HTMLInputElement | null>(null)
  useEffect(() => ref.current?.select?.(), [])
  const submit = async () => {
    if (!isRoomName(edit.name)) return
    const ok = await save("rooms", () =>
      session.call("groups.updateRoom", {
        roomId: edit.roomId as never,
        name: edit.name.trim(),
        topic: edit.topic.trim() || null,
      }),
    )
    if (ok) setEdit(null)
  }
  return (
    <li>
      <Form
        label={t("roomEditTitle")}
        className="flex flex-wrap items-center gap-2 bg-[var(--surface-2)]/50 px-3.5 py-2.5"
        onSubmit={() => void submit()}
        onEscape={() => setEdit(null)}
      >
        <span className="text-[var(--muted)]">
          <RoomGlyph icon={room.icon} kind={room.kind} size={16} />
        </span>
        <input
          ref={ref}
          aria-label={t("roomName")}
          maxLength={40}
          dir="ltr"
          autoComplete="off"
          autoFocus
          className={cn(FIELD, "w-36 flex-none")}
          value={edit.name}
          onChange={(e) => setEdit({ ...edit, name: roomNameInput(e.currentTarget.value) })}
        />
        <input
          aria-label={t("roomTopic")}
          placeholder={t("roomTopic")}
          maxLength={250}
          dir="auto"
          className={cn(FIELD, "flex-1 basis-40")}
          value={edit.topic}
          onChange={(e) => setEdit({ ...edit, topic: e.currentTarget.value.slice(0, 250) })}
        />
        <span className="flex items-center">
          <Tool
            label={t("saveRoom")}
            icon="check"
            submit
            accent
            busy={busy}
            disabled={!isRoomName(edit.name) || unchanged || busy}
          />
          <Tool label={t("common.cancel")} icon="close" onClick={() => setEdit(null)} />
        </span>
      </Form>
    </li>
  )
}

const RoomLink = ({
  view,
  siblings,
  i,
  canEdit,
  save,
  onEdit,
}: {
  view: GroupView
  siblings: ReadonlyArray<RoomRow>
  i: number
  canEdit: boolean
  save: Save
  onEdit: () => void
}) => {
  const r = siblings[i]!
  return (
    <li className="group relative flex items-center transition-colors hover:bg-[var(--hover)] focus-within:bg-[var(--hover)]">
      <Link
        href={roomHref(view.group.id, r.room.id) as never}
        aria-label={`#${r.room.name}`}
        className="flex min-h-12 min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 text-sm focus-visible:outline-none"
        onClick={() => openSheet(null)}
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)]">
          <RoomGlyph icon={r.room.icon} kind={r.room.kind} size={16} />
        </span>
        <span className="min-w-0 flex-1">
          <span dir="auto" className="block truncate font-medium">
            {r.room.name}
          </span>
          {r.room.topic ? (
            <span dir="auto" className="block truncate text-xs text-[var(--muted)]">
              {r.room.topic}
            </span>
          ) : null}
        </span>
      </Link>
      {canEdit || can(view.myPermissions, "ManageRoles") ? (
        <RoomMenu view={view} siblings={siblings} i={i} canEdit={canEdit} save={save} onEdit={onEdit} />
      ) : null}
    </li>
  )
}

const AddSectionRow = ({
  groupId,
  value,
  set,
  busy,
  save,
}: {
  groupId: string
  value: string | null
  set: (v: string | null) => void
  busy: boolean
  save: Save
}) => {
  const session = useSession()
  const name = (value ?? "").trim()
  if (value === null) return <SettingsRow icon="plus" label={t("addSection")} tone="accent" onClick={() => set("")} />
  const submit = async () => {
    if (name === "") return
    if (await save("rooms", () => session.call("groups.createSection", { groupId: groupId as never, name }))) set(null)
  }
  return (
    <li>
      <Form
        label={t("addSection")}
        className="flex items-center gap-2 px-3.5 py-2.5"
        onSubmit={() => void submit()}
        onEscape={() => set(null)}
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-[var(--accent)]">
          <Icon name="plus" size={16} />
        </span>
        <input
          aria-label={t("sectionName")}
          placeholder={t("sectionName")}
          maxLength={40}
          dir="auto"
          autoComplete="off"
          autoFocus
          className={cn(FIELD, "flex-1")}
          value={value}
          onChange={(e) => set(e.currentTarget.value.slice(0, 40))}
        />
        <Tool label={t("saveSection")} icon="check" submit accent busy={busy} disabled={name === "" || busy} />
        <Tool label={t("common.cancel")} icon="close" onClick={() => set(null)} />
      </Form>
    </li>
  )
}

/** Rooms under their Sections, in sidebar order; rooms with no Section first. Owner and admins add, edit and move. */
const Rooms = ({
  view,
  canEdit,
  busy,
  save,
  newSection,
  setNewSection,
  roomEdit,
  setRoomEdit,
}: {
  view: GroupView
  canEdit: boolean
  busy: boolean
  save: Save
  newSection: string | null
  setNewSection: (v: string | null) => void
  roomEdit: { roomId: string; name: string; topic: string } | null
  setRoomEdit: (v: { roomId: string; name: string; topic: string } | null) => void
}) => {
  const rooms = orderedRooms(view)
  const manageRoles = can(view.myPermissions, "ManageRoles")
  const sections = [
    { id: null as string | null, name: null as string | null },
    ...[...view.sections].sort((a, b) => a.position - b.position).map((x) => ({ id: x.id as string, name: x.name })),
  ]
  const groups = sections
    .map((sec) => ({ sec, rooms: rooms.filter((r) => r.room.sectionId === sec.id) }))
    // An empty Section shows to those who can fill it; the no-Section bucket only with rooms in it.
    .filter((g) => g.rooms.length > 0 || (canEdit && g.sec.id !== null))
  return (
    <>
      {groups.map(({ sec, rooms }) => (
        <RoomsCard
          key={sec.id ?? "none"}
          title={sec.name ? `${sec.name} · ${rooms.length}` : undefined}
          label={sec.name ?? t("roomsTitle")}
          action={
            // Rename or delete a Section in its own dialog; its Permissions open on their own tab.
            (canEdit || manageRoles) && sec.id !== null && sec.name !== null ? (
              <span className="flex items-center">
                {manageRoles ? (
                  <button
                    type="button"
                    aria-label={`${t("perm.tab.permissions")} · ${sec.name}`}
                    className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                    onClick={() =>
                      openSheet({
                        _tag: "SectionSettings",
                        groupId: view.group.id,
                        sectionId: sec.id,
                        fromGroup: true,
                        tab: "permissions",
                      })
                    }
                  >
                    <Icon name="shield" size={13} />
                  </button>
                ) : null}
                {canEdit ? (
                  <button
                    type="button"
                    aria-label={t("editSection", { name: sec.name })}
                    className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                    onClick={() =>
                      openSheet({ _tag: "SectionSettings", groupId: view.group.id, sectionId: sec.id, fromGroup: true })
                    }
                  >
                    <Icon name="edit" size={13} />
                  </button>
                ) : null}
              </span>
            ) : null
          }
        >
          {rooms.length === 0 ? (
            <li className="px-3.5 py-3 text-sm text-[var(--muted)]">{t("emptySection")}</li>
          ) : (
            rooms.map((r, i) =>
              roomEdit?.roomId === r.room.id ? (
                <RoomEditRow
                  key={r.room.id}
                  room={r.room}
                  edit={roomEdit}
                  setEdit={setRoomEdit}
                  busy={busy}
                  save={save}
                />
              ) : (
                <RoomLink
                  key={r.room.id}
                  view={view}
                  siblings={rooms}
                  i={i}
                  canEdit={canEdit}
                  save={save}
                  onEdit={() => setRoomEdit({ roomId: r.room.id, name: r.room.name, topic: r.room.topic ?? "" })}
                />
              ),
            )
          )}
        </RoomsCard>
      ))}
      {canEdit ? (
        <RoomsCard label={t("group.addRoom")}>
          <SettingsRow
            icon="plus"
            label={t("group.addRoom")}
            tone="accent"
            onClick={() => openSheet({ _tag: "AddRoom", groupId: view.group.id })}
          />
          <AddSectionRow groupId={view.group.id} value={newSection} set={setNewSection} busy={busy} save={save} />
        </RoomsCard>
      ) : null}
    </>
  )
}
