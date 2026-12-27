// Who is in a Room, in the shell's side pane: people by role and by who is here, then its Bots. Each has a card and a
// menu. And the card a message's photo or name shows on hover (`hoverSender` / `leaveSender`).
import {
  botDot,
  botStateWords,
  customOf,
  knownMembers,
  mayOpenBotChat,
  MEMBER_CAP,
  memberOf as memberIn,
  presenceOf,
  sameId,
  statusWords,
  type Store,
} from "@nawah/client"
import { One } from "one"
import { memo, useMemo, useState, useRef, useEffect } from "react"
import { EDGE } from "../../app/layout.ts"
import { closeSide, conversationHref, navigate, useAddress } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { getUi, setUi, useUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  BotTag,
  Button,
  chosenRow,
  cn,
  ContextMenu,
  IconButton,
  KeepLive,
  Menu,
  type MenuItem,
  PageList,
  pressRow,
  StatusDot,
  useToast,
} from "../../ui/index.ts"
import { useEscape } from "../../ui/escape.ts"
import { homePlace } from "../bot/home.ts"
import { AskMember, type Asked, useCanAct } from "../group/MemberActions.tsx"
import { headWords, MemberFace, useMemberLine } from "../group/MemberFace.tsx"
import { type Member, type MemberItem, memberItems, memberRows } from "../group/memberList.ts"
import { RoleTag } from "../group/RoleTag.tsx"
import { useRoles } from "../group/useRoles.ts"
import { BOT_COLOR, GroupAvatar } from "../shell/avatars.tsx"
import { mentionInDraft } from "./composer/send.ts"
import { SideHead } from "./SidePage.tsx"

const roomOf = (store: Store, conversationId: string) => {
  const view = store.conversations[conversationId]
  return view?.conversation.kind === "room" ? view : undefined
}

/** A member of this Room (or any loaded conversation, or my Bots) by id, with their role in this Room's Group. */
const memberOf = (store: Store, conversationId: string, id: string): Member | null => {
  const room = roomOf(store, conversationId)
  const groupId = room?.conversation.groupId
  for (const { members } of [
    ...(room ? [room] : []),
    ...Object.values(store.conversations),
    { members: { people: [], bots: store.bots } },
  ]) {
    const people = members.people.filter((m) => sameId(m.person.id, id))
    const bots = members.bots.filter((m) => sameId(m.bot.id, id))
    if (people.length + bots.length === 0) continue
    const [m] = memberRows(memberItems(store, { people, bots }, [], []))
    const role = (groupId ? memberIn(store, groupId, id)?.role : undefined) ?? "member"
    return m?.kind === "person" ? { ...m, role } : (m ?? null)
  }
  return null
}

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

/** The row whose card is open: a card from the list takes the focus, and gives it back. A hovered one never has it. */
let opener: { focus?: (o: { preventScroll: boolean }) => void } | null = null
const giveBack = () => {
  if (getUi().memberCard?.x === undefined) opener?.focus?.({ preventScroll: true })
  opener = null
}
const closeCard = () => {
  giveBack()
  setUi({ memberCard: null })
}

/** "Message": a chat with a person who isn't me, or with a Bot I own; null otherwise. */
const useMessage = (store: Store, row: Member) => {
  const session = useSession()
  const toast = useToast()
  const me = store.me?.person.id
  const open = (f: () => Promise<{ readonly id: string }>) => () => {
    setUi({ memberCard: null })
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
  // First, so that the profile gives it back to the row in turn.
  if (getUi().memberCard) giveBack()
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
  row: Member
  over: boolean
}) => {
  const at = useUi((u) => u.memberCard)
  const hover = at?.x !== undefined
  const name = row.name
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
  const ownerRow = bot ? memberOf(store, conversationId, bot.bot.ownerId) : null
  const owner = ownerRow?.name ?? null
  const tint = person ? person.person.avatarColor : BOT_COLOR
  const band = `linear-gradient(120deg, ${tint}, color-mix(in srgb, ${tint} 55%, var(--bot)))`
  const { sideWidth } = useShell()
  useEscape(closeCard)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!hover) box.current?.focus?.({ preventScroll: true })
  }, [hover, row.id])
  return (
    <div
      ref={box}
      tabIndex={-1}
      role="dialog"
      aria-label={name}
      data-sender-card={hover ? "" : undefined}
      className={cn(
        "enter-rise z-40 w-72 overflow-hidden outline-none rounded-card border border-rule bg-bg text-ink shadow-(--shadow)",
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
                // Beside the side pane, with the gap the panes have.
                insetInlineEnd: sideWidth + 2 * EDGE,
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
          className={cn("-mx-1 -mt-8 flex max-w-full flex-col items-start rounded-control p-1 text-start", pressRow)}
          onClick={() => openMemberProfile(row.id)}
        >
          <span className="rounded-pill border-2 border-bg bg-bg">
            <MemberFace m={row} size={56} />
          </span>
          <span className="mt-1.5 flex max-w-full min-w-0 items-center gap-1.5">
            <span dir="auto" className="truncate text-name font-semibold">
              {name}
            </span>
            {bot ? <BotTag /> : null}
            {row.kind === "person" && row.role !== "member" ? <RoleTag role={row.role} /> : null}
          </span>
          <span className="max-w-full truncate text-sub text-muted">{iso(`@${row.handle}`)}</span>
          <span className="sr-only">, {t("members.profile")}</span>
        </button>
        <p className="m-0 mt-2 flex items-center gap-2 text-sub text-ink-2">
          <StatusDot dot={dot} size={8} />
          <span className="min-w-0 truncate">
            {person
              ? statusWords(store, person, Date.now())
              : botStateWords(dot, (store.botStatus[bot!.bot.id] ?? bot!.status).detail)}
          </span>
        </p>
        {custom ? (
          <p dir="auto" className="m-0 mt-1 truncate text-sub text-ink-2">
            {`${custom.emoji ?? ""} ${custom.text ?? ""}`.trim()}
          </p>
        ) : null}
        {common.length > 0 || bot ? (
          <div className="mt-3 flex flex-col gap-1.5 border-t border-rule pt-3 text-sub">
            {common.length > 0 ? (
              <p className="m-0 flex items-center gap-2">
                <span className="flex shrink-0 -space-x-1.5 rtl:space-x-reverse">
                  {common.slice(0, 3).map((g) => (
                    <span key={g.group.id} className="rounded-tight border-2 border-bg">
                      <GroupAvatar group={g.group} size={18} />
                    </span>
                  ))}
                </span>
                <span className="text-muted">{`${t("profile.groups")} · ${common.length.toLocaleString()}`}</span>
              </p>
            ) : null}
            {owner ? <CardLine label={t("profile.owner")} value={owner} /> : null}
            {bot ? <CardLine label={t("bs.runsOn")} value={homePlace(store, bot.bot)} /> : null}
          </div>
        ) : null}
        <div className="mt-3 flex gap-2">
          {message ? (
            <Button variant="main" className="flex-auto" onClick={message}>
              {t(bot ? "botProfile.openChat" : "members.message")}
            </Button>
          ) : null}
          <Button className="flex-auto" onClick={() => openMemberProfile(row.id)}>
            {t("members.profile")}
          </Button>
        </div>
      </div>
    </div>
  )
}

const CardLine = ({ label, value }: { label: string; value: string }) => (
  <p className="m-0 flex gap-2">
    <span className="text-muted">{label}</span>
    <span dir="auto" className="min-w-0 truncate">
      {value}
    </span>
  </p>
)

const MemberRow = ({
  store,
  conversationId,
  m,
  over,
  ask,
}: {
  store: Store
  conversationId: string
  m: Member
  over: boolean
  ask: (a: Asked) => void
}) => {
  const toast = useToast()
  const { canDock } = useShell()
  const line = useMemberLine()
  const open = useUi((u) => u.memberCard?.id === m.id && u.memberCard.x === undefined)
  const custom = m.kind === "person" ? customOf(store, m.p) : null
  const sub = custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : line(m)
  const message = useMessage(store, m)
  const groupId = roomOf(store, conversationId)?.conversation.groupId
  const may = useCanAct(groupId ?? "")
  const items = (
    [
      { value: "profile", label: t("members.profile"), icon: "user" },
      message ? { value: "message", label: t("members.message"), icon: "chat" } : null,
      { value: "mention", label: t("members.mention"), icon: "compose" },
      { value: "copy", label: t("members.copyHandle"), icon: "copy", separated: true },
      groupId && may.remove(m.id)
        ? { value: "remove", label: t("gs.removeMember"), icon: "userMinus", danger: true, separated: true }
        : null,
      groupId && may.ban(m.id) ? { value: "ban", label: t("gs.ban"), icon: "ban", danger: true } : null,
    ] satisfies ReadonlyArray<MenuItem | null>
  ).filter((i) => i !== null)
  const pick = (v: string) => {
    if (v === "profile") openMemberProfile(m.id)
    else if (v === "message") message?.()
    else if (v === "mention") {
      setUi({ memberCard: null })
      if (!canDock) closeSide()
      mentionInDraft(conversationId, m.handle)
    } else if (v === "copy")
      void One.Clipboard.setString(`@${m.handle}`).then(
        () => toast(t("common.copied")),
        () => toast(t("copyFailed")),
      )
    else if (v === "remove" || v === "ban") {
      setUi({ memberCard: null })
      ask({ what: v, id: m.id, name: m.name })
    }
  }
  const label = t("gs.optionsFor", { name: m.name })
  const button = useRef<HTMLButtonElement>(null)
  return (
    <div className="group/row relative px-2">
      <ContextMenu label={label} items={items} onPick={pick}>
        <button
          ref={button}
          type="button"
          aria-expanded={open}
          data-member={m.id}
          className={cn(
            "flex min-h-13 w-full items-center gap-3 rounded-control py-1.5 ps-2 pe-12 text-start text-ink",
            pressRow,
            open && chosenRow,
          )}
          onClick={(e) => {
            opener = open ? null : button.current
            setUi({ memberCard: open ? null : { id: m.id, y: (e as unknown as { clientY: number }).clientY } })
          }}
        >
          <MemberFace m={m} size={36} />
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <span dir="auto" className="truncate text-sub font-medium">
                {m.name}
              </span>
              {m.kind === "bot" ? <BotTag /> : null}
            </span>
            <span dir="auto" className="block truncate text-meta text-muted">
              {sub}
            </span>
          </span>
        </button>
      </ContextMenu>
      <div className="absolute end-2 top-1 flex items-center">
        <Menu label={label} items={items} onPick={pick} trigger={<IconButton label={label} icon="more" size={20} />} />
      </div>
      {/* Over the page it opens under the row; docked, MemberCard draws it beside the panel, out of the list's clip. */}
      {open && over ? <Card store={store} conversationId={conversationId} row={m} over /> : null}
    </div>
  )
}

/** A member's card: beside the side pane at its row's height, or a message sender's while the pointer rests on their
 *  photo or name. The shell draws it over the panes. With no room beside the pane it opens under its row instead. */
export const MemberCard = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const { canDock } = useShell()
  const at = useUi((u) => u.memberCard)
  if (!at || (at.x === undefined && !canDock)) return null
  const row = memberOf(store, conversationId, at.id)
  if (!row) return null
  return (
    <>
      {at.x === undefined ? <div data-members-scrim="" className="fixed inset-0 z-30" onClick={closeCard} /> : null}
      <Card store={store} conversationId={conversationId} row={row} over={false} />
    </>
  )
}

const PanelItem = memo(({ x, ...o }: { x: MemberItem } & Omit<Parameters<typeof MemberRow>[0], "m">) =>
  x.kind === "head" ? (
    <h3 dir="auto" className="m-0 px-4 pt-4 pb-1 text-meta font-semibold text-muted">
      {headWords(x)}
    </h3>
  ) : (
    <MemberRow {...o} m={x.m} />
  ),
)

/** A Room's members, in the side pane. */
export const MembersPanel = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const { canDock } = useShell()
  const { side } = useAddress()
  const [asked, setAsked] = useState<Asked | null>(null)
  const room = roomOf(store, conversationId)
  const groupId = room?.conversation.groupId ?? null
  const roles = useRoles(groupId)
  const inGroup = groupId ? store.groups[groupId]?.members : undefined
  const paged = groupId ? store.pageMembers[groupId] : undefined
  // The server gives as many here; a Room can have more.
  const capped = room !== undefined && room.members.people.length + room.members.bots.length >= MEMBER_CAP
  const items = useMemo(
    () =>
      room ? memberItems(store, room.members, groupId ? knownMembers(store, groupId) : [], roles, "", capped) : [],
    // Of the store it reads only who is here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [room?.members, inGroup, paged, capped, roles, store.presence],
  )
  if (!room) return null
  const { rooms, group } = (groupId && store.groups[groupId]) || {}
  const name =
    rooms?.length === 1 ? group?.name : rooms?.find((r) => r.room.conversationId === conversationId)?.room.name
  const hide = () => {
    setUi({ memberCard: null, ...(canDock ? { membersOpen: false } : {}) })
    if (side !== null) closeSide()
  }
  return (
    <div data-members-panel="" className="flex min-h-0 flex-1 flex-col">
      <SideHead title={t("members.title")} sub={name} closeLabel={t("members.hide")} onClose={hide} />
      <PageList
        items={items}
        itemKey={(x) => x.key}
        estimatedRowHeight={54}
        overscan={4}
        initialRowCount={20}
        header={<KeepLive />}
        end={
          capped ? (
            <p className="m-0 p-4 text-meta text-muted">{t("gs.firstMembers", { count: MEMBER_CAP })}</p>
          ) : (
            <div className="h-4" />
          )
        }
        renderItem={(x) => (
          <PanelItem x={x} store={store} conversationId={conversationId} over={!canDock} ask={setAsked} />
        )}
      />
      {groupId ? <AskMember groupId={groupId} asked={asked} onClose={() => setAsked(null)} /> : null}
    </div>
  )
}
