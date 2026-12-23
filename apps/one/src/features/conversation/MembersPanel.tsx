// Port of apps/web/src/features/conversation/members.ts: a Room's "who's here" panel (people by role and presence,
// Bots with their run state), a context menu and a card per member, and the sender card a message's photo or name
// shows on hover (`hoverSender` / `leaveSender`). Docked beside the messages on a wide screen, over the page on a
// phone; native has no panel (members live in Group settings).
import {
  botDot,
  botStateWords,
  canActOn,
  customOf,
  hoistedBlocks,
  presenceOf,
  presenceWords,
  rolesOf,
  mayOpenBotChat,
  sameId,
  shownName,
  statusWords,
  type Store,
} from "@nawah/client"
import type { BotWithStatus, GroupRole, PersonWithStatus, Presence } from "@nawah/contracts"
import { One, useWindowSize } from "one"
import { useLayoutEffect, useState } from "react"
import { useMobile } from "../../app/mobile.ts"
import { besideMain } from "../../app/panes"
import { conversationHref, navigate } from "../../app/nav.ts"
import { getUi, openSheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  BotBadge,
  Button,
  cn,
  ContextMenu,
  type ContextMenuItem,
  IconButton,
  StatusDot,
  useToast,
} from "../../ui/index.ts"
import { homePlace } from "../bot/home.ts"
import { useEscape } from "../auth/story.ts"
import { BOT_COLOR, BotAvatar, GroupAvatar, PersonAvatar } from "../shell/avatars.tsx"
import { mentionInDraft } from "./composer/send.ts"

export const MEMBERS_WIDTH = 240

type MemberRow =
  | { readonly kind: "person"; readonly p: PersonWithStatus; readonly role: GroupRole; readonly presence: Presence }
  | { readonly kind: "bot"; readonly b: BotWithStatus }
type Section = {
  readonly key: "owner" | "admins" | "online" | "away" | "offline" | "bots" | `role:${string}`
  /** A hoisted role's block: its name (the other keys have their own words). */
  readonly title?: string
  readonly rows: ReadonlyArray<MemberRow>
}

const roomOf = (store: Store, conversationId: string) => {
  const view = store.conversations[conversationId]
  return view?.conversation.kind === "room" ? view : undefined
}

/**
 * Discord's grouping, by role then presence: among those who are here, the owner, the admins, then each role shown
 * separately (highest first, under a member's highest one); everyone else as Online (Do not disturb included: they
 * are at their desk), Away and Offline, then Bots. Empty sections are left out; names sort within one.
 */
const memberSections = (store: Store, conversationId: string): ReadonlyArray<Section> => {
  const view = store.conversations[conversationId]
  if (!view) return []
  const roles = view.conversation.groupId ? (store.groups[view.conversation.groupId]?.members ?? []) : []
  const roleOf = (id: string): GroupRole => roles.find((r) => sameId(r.memberId, id))?.role ?? "member"
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" })
  const people = view.members.people
    .map((p): MemberRow & { kind: "person" } => ({
      kind: "person",
      p,
      role: roleOf(p.person.id),
      presence: presenceOf(store, p),
    }))
    .sort((a, b) => byName(shownName(a.p.person), shownName(b.p.person)))
  const here = people.filter((r) => r.presence !== "offline")
  const groupId = view.conversation.groupId
  const hoisted = groupId
    ? hoistedBlocks(
        rolesOf(store, groupId),
        here
          .filter((r) => r.role === "member")
          .map((r) => ({ row: r, roleIds: roles.find((m) => sameId(m.memberId, r.p.person.id))?.roleIds ?? [] })),
      ).blocks
    : []
  const lead: Array<Section> = [
    { key: "owner", rows: here.filter((r) => r.role === "owner") },
    { key: "admins", rows: here.filter((r) => r.role === "admin") },
    ...hoisted.map((b) => ({
      key: `role:${b.role.id}` as const,
      title: b.role.name,
      rows: b.members.map((m) => m.row),
    })),
  ]
  const placed = new Set(lead.flatMap((x) => x.rows))
  const rest = people.filter((r) => !placed.has(r))
  const sections: Array<Section> = [
    ...lead,
    { key: "online", rows: rest.filter((r) => r.presence === "online" || r.presence === "dnd") },
    { key: "away", rows: rest.filter((r) => r.presence === "away") },
    { key: "offline", rows: rest.filter((r) => r.presence === "offline") },
    {
      key: "bots",
      rows: [...view.members.bots]
        .sort((a, b) => byName(a.bot.displayName, b.bot.displayName))
        .map((b) => ({ kind: "bot", b })),
    },
  ]
  return sections.filter((s) => s.rows.length > 0)
}

/** A member of this Room (or any loaded conversation, or my Bots) by id; the role is this Room's Group's. */
const memberRow = (store: Store, conversationId: string, id: string): MemberRow | null => {
  const room = roomOf(store, conversationId)
  const groupId = room?.conversation.groupId
  const roles = groupId ? (store.groups[groupId]?.members ?? []) : []
  for (const view of [...(room ? [room] : []), ...Object.values(store.conversations)]) {
    const p = view.members.people.find((m) => sameId(m.person.id, id))
    if (p) {
      const role = roles.find((r) => sameId(r.memberId, id))?.role ?? "member"
      return { kind: "person", p, role, presence: presenceOf(store, p) }
    }
    const b = view.members.bots.find((m) => sameId(m.bot.id, id))
    if (b) return { kind: "bot", b }
  }
  const b = store.bots.find((m) => sameId(m.bot.id, id))
  return b ? { kind: "bot", b } : null
}

/** RemoveMembers, and their top role below mine; never the owner or me (server: GroupService). */
const canRemoveMember = (store: Store, groupId: string, memberId: string) =>
  canActOn(store, groupId, memberId, "RemoveMembers")

const idOf = (row: MemberRow) => (row.kind === "person" ? row.p.person.id : row.b.bot.id)
const nameOf = (row: MemberRow) => (row.kind === "person" ? shownName(row.p.person) : row.b.bot.displayName)
const handleOf = (row: MemberRow) => (row.kind === "person" ? row.p.person.handle : row.b.bot.handle)

// ---- the sender hover card: a delay before it shows and before it hides, so the pointer can reach it ----------

let hoverToken = 0
/** A message's sender photo or name was hovered at (x, y): show their card after a moment. */
export const hoverSender = (memberId: string, x: number, y: number) => {
  const token = ++hoverToken
  const card = getUi().memberCard
  if (card?.id === memberId && card.x !== undefined) return
  setTimeout(() => token === hoverToken && setUi({ memberCard: { id: memberId, x, y } }), 450)
}
/** The pointer left the sender (or the card): hide it after a moment unless it comes back. */
export const leaveSender = () => {
  const token = ++hoverToken
  setTimeout(() => token === hoverToken && getUi().memberCard?.x !== undefined && setUi({ memberCard: null }), 250)
}
const enterCard = () => void ++hoverToken
const closeCard = () => setUi({ memberCard: null })

/** "Message": a chat with a person who isn't me, or with a Bot I own; null otherwise. */
const useMessage = (store: Store, row: MemberRow) => {
  const session = useSession()
  const toast = useToast()
  const me = store.me?.person.id
  const open = (f: () => Promise<{ readonly id: string }>) => () => {
    setUi({ memberCard: null, membersPeek: false })
    void f().then(
      (c) => void navigate(conversationHref(c.id)),
      (e: Error) => toast(e.message),
    )
  }
  if (row.kind === "person")
    return sameId(row.p.person.id, me) ? null : open(() => session.call("chats.open", { personId: row.p.person.id }))
  return sameId(row.b.bot.ownerId, me) && mayOpenBotChat(row.b.bot, me)
    ? open(() => session.call("bots.openChat", { botId: row.b.bot.id }))
    : null
}

/** The full profile, closing (and cancelling) any card. */
export const openMemberProfile = (id: string) => {
  ++hoverToken
  setUi({ memberCard: null, sheet: { _tag: "Profile", id } })
}

/**
 * Name, @handle, presence and status, and Message; beside the panel when docked, under the row when over the page,
 * at the pointer when opened from a message's sender.
 */
const Card = ({
  store,
  conversationId,
  row,
  over,
}: {
  store: Store
  conversationId: string
  row: MemberRow
  over: boolean
}) => {
  const at = useUi((u) => u.memberCard)
  const hover = at?.x !== undefined
  const name = nameOf(row)
  const person = row.kind === "person" ? row.p : null
  const bot = row.kind === "bot" ? row.b : null
  const custom = person ? customOf(store, person) : null
  const dot = person ? presenceOf(store, person) : botDot(store, bot!)
  const message = useMessage(store, row)
  const me = store.me?.person.id
  const common =
    person && !sameId(person.person.id, me)
      ? Object.values(store.groups).filter((g) => g.members.some((m) => sameId(m.memberId, person.person.id)))
      : []
  const ownerRow = bot ? memberRow(store, conversationId, bot.bot.ownerId) : null
  const owner = ownerRow ? nameOf(ownerRow) : null
  const tint = person ? person.person.avatarColor : BOT_COLOR
  const band = `linear-gradient(120deg, ${tint}, color-mix(in srgb, ${tint} 55%, var(--bot)))`
  useEscape(closeCard)
  return (
    <div
      role="dialog"
      aria-label={name}
      data-sender-card={hover ? "" : undefined}
      className={cn(
        "enter-rise z-40 w-72 overflow-hidden rounded-lg border border-[var(--rule)] bg-[var(--bg)] text-[var(--ink)] shadow-[var(--shadow)]",
        over ? "mt-1" : "fixed",
      )}
      // Docked: beside the panel at the row's height, kept on screen (the list scrolls, so it can't be absolute).
      style={
        over
          ? {}
          : hover
            ? {
                top: `clamp(12px, ${at!.y + 12}px, calc(100dvh - 340px))`,
                left: `clamp(12px, ${at!.x! - 144}px, calc(100vw - 300px))`,
              }
            : {
                top: `clamp(12px, ${(at?.y ?? 0) - 40}px, calc(100dvh - 340px))`,
                insetInlineEnd: MEMBERS_WIDTH + 12,
              }
      }
      onPointerEnter={hover ? enterCard : undefined}
      onPointerLeave={hover ? leaveSender : undefined}
    >
      <div aria-hidden className="h-12" style={{ background: band }} />
      <div className="px-4 pb-4">
        {/* Photo and name open the full profile. */}
        <button
          type="button"
          aria-label={t("members.profileOf", { name })}
          className="-mx-1 -mt-8 flex max-w-[calc(100%+8px)] flex-col items-start rounded-lg p-1 text-start transition hover:bg-[var(--hover)]"
          onClick={() => openMemberProfile(idOf(row))}
        >
          <span className="rounded-full border-[3px] border-[var(--bg)] bg-[var(--bg)]">
            {person ? (
              <PersonAvatar person={person.person} size={56} dot={dot} />
            ) : (
              <BotAvatar bot={bot!.bot} size={56} dot={dot} />
            )}
          </span>
          <span className="mt-1.5 flex max-w-full min-w-0 items-center gap-1.5">
            <span dir="auto" className="truncate text-base font-semibold">
              {name}
            </span>
            {bot ? <BotBadge /> : null}
            {row.kind === "person" && row.role !== "member" ? (
              <span className="shrink-0 rounded bg-[var(--warn-soft)] px-1.5 text-[11px] font-semibold text-[var(--warn)]">
                {t(`role.${row.role}`)}
              </span>
            ) : null}
          </span>
          <span dir="ltr" className="max-w-full truncate text-sm text-[var(--mention)]">
            @{handleOf(row)}
          </span>
        </button>
        <p className="mt-2 flex items-center gap-2 text-sm text-[var(--ink-2)]">
          <StatusDot dot={dot} size={8} />
          <span className="min-w-0 truncate">
            {person
              ? statusWords(store, person, Date.now())
              : botStateWords(dot, (store.botStatus[bot!.bot.id] ?? bot!.status).detail)}
          </span>
        </p>
        {custom ? (
          <p dir="auto" className="mt-1 truncate text-sm text-[var(--ink-2)]">
            {`${custom.emoji ?? ""} ${custom.text ?? ""}`.trim()}
          </p>
        ) : null}
        {common.length > 0 || bot ? (
          <div className="mt-3 space-y-1.5 border-t border-[var(--rule)] pt-3 text-sm">
            {common.length > 0 ? (
              <p className="flex items-center gap-2">
                <span className="flex shrink-0 -space-x-1.5">
                  {common.slice(0, 3).map((g) => (
                    <span key={g.group.id} className="rounded-full border-2 border-[var(--bg)]">
                      <GroupAvatar group={g.group} size={18} />
                    </span>
                  ))}
                </span>
                <span className="text-[var(--muted)]">{`${t("profile.groups")} · ${common.length.toLocaleString()}`}</span>
              </p>
            ) : null}
            {owner ? (
              <p className="flex gap-2">
                <span className="text-[var(--muted)]">{t("profile.owner")}</span>
                <span dir="auto" className="min-w-0 truncate">
                  {owner}
                </span>
              </p>
            ) : null}
            {bot ? (
              <p className="flex gap-2">
                <span className="text-[var(--muted)]">{t("bs.runsOn")}</span>
                <span dir="auto" className="min-w-0 truncate">
                  {homePlace(store, bot.bot)}
                </span>
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="mt-3 flex gap-2">
          {message ? (
            <Button variant="primary" className="flex-1" onClick={message}>
              {t(bot ? "botProfile.openChat" : "members.message")}
            </Button>
          ) : null}
          <Button className="flex-1" onClick={() => openMemberProfile(idOf(row))}>
            {t("members.profile")}
          </Button>
        </div>
      </div>
    </div>
  )
}

const Row = ({
  store,
  conversationId,
  row,
  over,
}: {
  store: Store
  conversationId: string
  row: MemberRow
  over: boolean
}) => {
  const toast = useToast()
  const id = idOf(row)
  const open = useUi((u) => u.memberCard?.id === id && u.memberCard.x === undefined)
  const dim = row.kind === "person" ? row.presence === "offline" : botDot(store, row.b) === "off"
  const name = nameOf(row)
  const handle = handleOf(row)
  const custom = row.kind === "person" ? customOf(store, row.p) : null
  const sub =
    row.kind === "bot"
      ? botStateWords(botDot(store, row.b), (store.botStatus[row.b.bot.id] ?? row.b.status).detail)
      : custom
        ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim()
        : null
  const message = useMessage(store, row)
  const groupId = roomOf(store, conversationId)?.conversation.groupId
  const items = (
    [
      { value: "profile", label: t("members.profile"), icon: "user" },
      message ? { value: "message", label: t("members.message"), icon: "chat" } : null,
      { value: "mention", label: t("members.mention"), icon: "compose" },
      { value: "copy", label: t("members.copyHandle"), icon: "copy", separated: true },
      groupId && canRemoveMember(store, groupId, id)
        ? { value: "remove", label: t("members.remove"), icon: "logout", danger: true, separated: true }
        : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  const pick = (v: string) => {
    if (v === "profile") openMemberProfile(id)
    else if (v === "message") message?.()
    else if (v === "mention") {
      setUi({ memberCard: null, membersPeek: false })
      mentionInDraft(conversationId, handle)
    } else if (v === "copy")
      void One.Clipboard.setString(`@${handle}`).then(
        () => toast(t("common.copied")),
        () => toast(t("copyFailed")),
      )
    else if (v === "remove" && groupId) {
      setUi({ memberCard: null })
      openSheet({ _tag: "RemoveMember", groupId, memberId: id, name })
    }
  }
  return (
    <li className="relative">
      {/* Right click or a long press, like Discord's member list. */}
      <ContextMenu label={t("members.actions")} items={items} onPick={pick} className="outline-none">
        <button
          type="button"
          aria-expanded={open ? "true" : "false"}
          data-member={id}
          data-dim={dim ? "true" : undefined}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-start transition hover:bg-[var(--hover)]",
            open && "bg-[var(--hover)]",
            dim && "opacity-50 hover:opacity-100",
          )}
          onClick={(e) => setUi({ memberCard: open ? null : { id, y: (e as unknown as { clientY: number }).clientY } })}
        >
          {row.kind === "person" ? (
            <PersonAvatar person={row.p.person} size={32} dot={row.presence} />
          ) : (
            <BotAvatar bot={row.b.bot} size={32} dot={botDot(store, row.b)} />
          )}
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <span dir="auto" className="truncate text-sm font-medium">
                {name}
              </span>
              {row.kind === "bot" ? <BotBadge /> : null}
            </span>
            {sub ? (
              <span dir="auto" className="block truncate text-xs text-[var(--muted)]">
                {sub}
              </span>
            ) : null}
          </span>
        </button>
      </ContextMenu>
      {/* Over the page it opens under the row; docked, MemberCard draws it beside the panel (fixed, out of the list's clip). */}
      {open && over ? <Card store={store} conversationId={conversationId} row={row} over /> : null}
    </li>
  )
}

/** The card beside the docked panel, or a Room message sender's while the pointer rests on their photo or name. */
const MemberCard = ({ store, conversationId, docked }: { store: Store; conversationId: string; docked: boolean }) => {
  const at = useUi((u) => (u.memberCard?.x === undefined && !docked ? null : (u.memberCard?.id ?? null)))
  const row = at ? memberRow(store, conversationId, at) : null
  return row ? <Card store={store} conversationId={conversationId} row={row} over={false} /> : null
}

const MIN_MAIN = 360

/** Docked only when the main pane keeps 360 px beside the list, a rooms column and the panel (apps/web membersFit);
 *  otherwise (a phone, a narrow window) the panel peeks over the page. */
export const useMembersFit = (panel = MEMBERS_WIDTH) => {
  const mobile = useMobile()
  const { width } = useWindowSize()
  // Measured after layout (the panes beside the main one have no size on the first render); same value, no re-render.
  const [beside, setBeside] = useState(0)
  useLayoutEffect(() => setBeside(besideMain()))
  return !mobile && width - beside - panel >= MIN_MAIN
}

/** The panel (docked, or over the page while peeked), plus the sender hover card. */
export const MembersPanel = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  // Docked when it fits (as the top bar's Members toggle decides); otherwise it peeks over the page.
  const fit = useMembersFit()
  const membersOpen = useUi((u) => u.membersOpen)
  // One side sheet at a time: an open thread or the Threads list hides the members.
  const threadOpen = useUi((u) => u.threadRootId !== null || u.threadsPanel !== null || u.pinsPanel !== null)
  const peek = useUi((u) => u.membersPeek)
  const card = useUi((u) => u.memberCard)
  const room = roomOf(store, conversationId)
  const shown = !room
    ? null
    : fit
      ? membersOpen && !threadOpen
        ? "docked"
        : null
      : peek && !threadOpen
        ? "over"
        : null
  if (!shown || !room) return <MemberCard store={store} conversationId={conversationId} docked={false} />
  const over = shown === "over"
  const hide = () => setUi(fit ? { membersOpen: false, memberCard: null } : { membersPeek: false, memberCard: null })
  return (
    <>
      {over || (card && card.x === undefined) ? (
        <div
          data-members-scrim=""
          className={cn("fixed inset-0 z-30", over && "bg-black/30")}
          onClick={over && !card ? hide : closeCard}
        />
      ) : null}
      <aside
        // Not a `data-pane`: phones show one pane at a time, and this one sits over it.
        aria-label={t("members.title")}
        data-members-panel={shown}
        className={cn(
          "flex min-h-0 shrink-0 flex-col border-s border-[var(--rule)] bg-[var(--surface)]",
          over ? "enter-end fixed inset-y-0 end-0 z-40 w-[min(320px,88vw)] shadow-[var(--shadow)]" : "relative z-30",
        )}
        style={over ? {} : { width: MEMBERS_WIDTH }}
      >
        <header className="flex h-[65px] shrink-0 items-center justify-between gap-2 border-b border-[var(--rule)] ps-4 pe-2">
          <h2 className="text-sm font-semibold">{t("members.title")}</h2>
          <IconButton label={t("members.hide")} icon="close" size={18} onClick={hide} />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {memberSections(store, room.conversation.id).map((s) => (
            <section key={s.key} aria-label={s.title ?? t(`members.${s.key as "admins"}`)}>
              <h3 className="px-2 pt-4 pb-1 text-[11px] font-semibold tracking-wide text-[var(--muted)] uppercase">
                {`${s.title ?? t(`members.${s.key as "admins"}`)} — ${s.rows.length.toLocaleString()}`}
              </h3>
              <ul>
                {s.rows.map((r) => (
                  <Row key={idOf(r)} store={store} conversationId={conversationId} row={r} over={over} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </aside>
      <MemberCard store={store} conversationId={conversationId} docked={!over} />
    </>
  )
}
