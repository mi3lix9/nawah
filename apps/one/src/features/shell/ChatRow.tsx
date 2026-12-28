// One chat in the list: a link with its photo, name, last message and what is unread; its menu (the button on hover and
// focus, a right click, a long press); a swipe with a finger; a checkbox while chats are being selected.
import {
  botDot,
  countedRooms,
  homeRowRef,
  rowCounts,
  homeRowPreview,
  homeRowTitle,
  isWorkspace,
  nowLineOf,
  presenceOf,
  rowMuted,
  rowRing,
  rowTime,
  type Store,
} from "@nawah/client"
import type { HomeRow } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { Link } from "one"
import { memo, useState } from "react"
import { dir } from "../../app/appearance.ts"
import { conversationHref, groupHref, openGroupSettings } from "../../app/nav.ts"
import { openSheet, setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Avatar, Badge, BotTag, cn, Confirm, ContextMenu, type ContextMenuItem, Icon } from "../../ui/index.ts"
import { Tick } from "../../ui/Check.tsx"
import { useFolderActions } from "../folders/actions.ts"
import { chatFolderItems, pickChatFolderItem } from "../folders/chatMenu.ts"
import { ChatAvatar } from "../folders/parts.tsx"
import { Ringed } from "../stories/parts.tsx"
import { BotAvatar, GroupAvatar, PersonAvatar, useRowAvatar } from "./avatars.tsx"
import { pickNotify } from "./notifyMenu.ts"
import { splitAuthor } from "./preview.ts"
import { useRowActions } from "./rowActions.ts"
import { RowDots } from "./RowDots.tsx"
import { rowLook } from "./rowLook.ts"
import { Said } from "./Said.tsx"
import { SwipeRow } from "./SwipeRow.tsx"

/** The photo of a chat, with its story ring; `size` px. */
export const RowPhoto = ({ row, now, size }: { row: HomeRow; now: number; size: number }) => {
  const { store } = useSessionState()
  const ring = rowRing(store, row, now)
  if (row.type === "group")
    return <Ringed tone={ring} size={size} square render={(s) => <GroupAvatar group={row.group} size={s} />} />
  const bot = row.members.bots[0]
  if (row.conversation.kind === "bot-chat" && bot)
    return <BotAvatar bot={bot.bot} size={size} dot={botDot(store, bot)} />
  const person = row.members.people[0]
  if (row.conversation.kind === "chat" && person)
    return (
      <Ringed
        tone={ring}
        size={size}
        render={(s) => <PersonAvatar person={person.person} size={s} dot={presenceOf(store, person)} />}
      />
    )
  const title = homeRowTitle(row)
  return <Avatar name={title} color={colorFor(title)} size={size} />
}

const isBotChat = (row: HomeRow) => row.type === "conversation" && row.conversation.kind === "bot-chat"
const isUnread = (row: HomeRow) => (row.type === "group" ? row.unreadRooms > 0 : row.unread)
/** A Group counts its Rooms that tell me something, or, where none does, all with something new; a chat only knows that
 *  there is. */
const countOf = (store: Store, row: HomeRow, now: number) =>
  row.type === "group" ? countedRooms(store, row, now) || row.unreadRooms : 1

export const hrefOf = (row: HomeRow) =>
  row.type === "group" ? groupHref(row.group.id) : conversationHref(row.conversation.id)

/** What the row shows only as a picture, in words: after its name. */
const stateOf = (store: Store, row: HomeRow, pinned: boolean, muted: boolean) =>
  [
    isBotChat(row) ? t("who.bot") : row.type === "group" ? t("title.group") : null,
    pinned ? t("folders.pinned") : null,
    muted ? t("mute.muted") : null,
    row.mentioned ? t("common.mentionsYou") : null,
    row.type === "group" && row.unreadRooms > 0
      ? t("home.roomsUnread", { count: row.unreadRooms })
      : isUnread(row)
        ? t("common.unread")
        : null,
    nowLineOf(store, row)?.needsMe ? t("sum.waitsOnYou") : null,
  ].filter(Boolean)

/** A row drawn this soon after its last message is drawn because of it. */
const JUST_NOW = 1500

const Words = ({ row, pinned, muted, now }: { row: HomeRow; pinned: boolean; muted: boolean; now: number }) => {
  const { store } = useSessionState()
  const unread = isUnread(row)
  const line = nowLineOf(store, row)
  const preview = homeRowPreview(store, row)
  const time = row.type === "group" ? row.lastActivityAt : (row.lastMessage?.createdAt ?? row.conversation.createdAt)
  /** It counts: unread at the level I chose, and not muted. */
  const loud = rowCounts(store, row, now)
  const chat = row.type === "group" ? row.singleRoomConversationId : row.conversation.id
  // A message that has just come may bring its chat up from below, where it wasn't drawn.
  const [fresh] = useState(() => Date.now() - time < JUST_NOW)
  /** What I began to write there and didn't send. An Approval that waits comes first. */
  const draft = useUi((u) => (chat === null ? "" : (u.drafts[chat] ?? "").trim()))
  const drafted = draft !== "" && preview.tone !== "warn"
  const said = drafted ? { by: `${t("list.draft")} `, words: draft } : splitAuthor(preview.text)
  return (
    <span className="rail-fade flex min-w-0 flex-1 flex-col">
      <span className="flex min-w-0 items-center gap-1.5">
        <span dir="auto" className={cn("min-w-0 truncate text-name", loud ? "font-bold" : "font-medium")}>
          {homeRowTitle(row)}
        </span>
        <Said words={stateOf(store, row, pinned, muted)} />
        {isBotChat(row) ? (
          <span aria-hidden="true" className="flex">
            <BotTag />
          </span>
        ) : null}
        <span className="ms-auto flex shrink-0 items-center gap-1 ps-1 text-muted">
          {muted ? <Icon name="bellOff" size={16} /> : null}
          {pinned ? <Icon name="pin" size={16} /> : null}
          <span className={cn("text-aside", loud && "font-semibold text-accent-text")}>
            {rowTime(time, Date.now())}
          </span>
        </span>
      </span>
      <span className="flex min-w-0 items-center gap-1.5 text-sub">
        {line && !drafted ? (
          // A Bot's words about the chat: plain text, marked ✦.
          <span data-now-line="" className="flex min-w-0 flex-1 items-center gap-1 text-ink">
            <span aria-hidden="true" className="shrink-0 text-bot">
              ✦
            </span>
            <span dir="auto" className="min-w-0 flex-1 truncate text-start">
              {line.text}
            </span>
          </span>
        ) : (
          <span
            className={cn(
              "flex min-w-0 flex-1",
              preview.tone === "warn"
                ? "font-semibold text-warn"
                : preview.tone === "accent"
                  ? "text-accent-text"
                  : loud
                    ? "text-ink"
                    : "text-muted",
            )}
          >
            {said.by ? (
              <span className={cn("shrink-0 whitespace-pre", drafted && "font-semibold text-danger")}>{said.by}</span>
            ) : null}
            <span
              // "Atlas waits for your OK" is our sentence, not the name's: the page's direction. What someone wrote has
              // its own, so it is cut at its end and never at its start.
              dir={preview.tone === "warn" ? undefined : "auto"}
              // On an Arabic page as wide as the row: an English line stands on the right there (native.css).
              className={cn("min-w-0 truncate", dir === "rtl" && "flex-1")}
            >
              {said.words}
            </span>
          </span>
        )}
        {line?.needsMe ? (
          <span
            aria-hidden="true"
            className="shrink-0 rounded-pill bg-warn-soft px-2 text-label leading-normal font-semibold text-warn"
          >
            {t("home.you")}
          </span>
        ) : null}
        <Badge
          shown={unread || row.mentioned}
          fresh={fresh}
          mention={row.mentioned}
          count={unread ? countOf(store, row, now) : undefined}
          tone={loud ? "accent" : "muted"}
          label=""
        />
      </span>
    </span>
  )
}

/** Beside its words, or on the strip, where only the photo is left: it carries the count there. */
const Face = ({ row, now }: { row: HomeRow; now: number }) => {
  const { store } = useSessionState()
  return (
    <span className="relative shrink-0">
      <RowPhoto row={row} now={now} size={useRowAvatar()} />
      <span aria-hidden="true" className="rail-only absolute -end-1 -top-1 flex">
        <Badge
          shown={isUnread(row) || row.mentioned}
          mention={row.mentioned}
          count={row.mentioned ? undefined : countOf(store, row, now)}
          tone={rowCounts(store, row, now) ? "accent" : "muted"}
          label=""
          className="h-4.5 min-w-4.5 px-1 text-label ring-2 ring-bg"
        />
      </span>
    </span>
  )
}

/** Drawn again only when something of its own changes: the list draws itself more often. */
export const ChatRow = memo(function ChatRow({
  row,
  active,
  pinned,
  folderId,
  now,
  touch,
  picked,
}: {
  row: HomeRow
  active: boolean
  pinned: boolean
  /** The open Folder (null: All chats): where Pin acts, and what "Remove from" names. */
  folderId: string | null
  now: number
  /** A finger's swipe acts on it. */
  touch: boolean
  /** Selecting chats: whether this one is. null: not selecting. */
  picked: boolean | null
}) {
  const { store } = useSessionState()
  const act = useRowActions()
  const folderAct = useFolderActions()
  const [leaving, setLeaving] = useState(false)
  /** Nothing from it reaches me, for a time or for good. */
  const silenced = rowMuted(row, now)
  const muted = silenced || row.level === "nothing"
  const unread = isUnread(row)
  const href = hrefOf(row)
  const id = row.type === "group" ? row.group.id : row.conversation.id
  const title = homeRowTitle(row)
  if (picked !== null)
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={picked}
        className={rowLook}
        onClick={() =>
          setUi((u) => {
            const key = row.type === "group" ? `g:${id}` : `c:${id}`
            const all = u.picking ?? []
            return { picking: all.includes(key) ? all.filter((k) => k !== key) : [...all, key] }
          })
        }
      >
        <Tick on={picked} round />
        <Face row={row} now={now} />
        <Words row={row} pinned={pinned} muted={muted} now={now} />
      </button>
    )

  const role = row.type === "group" ? store.groups[row.group.id]?.me.role : undefined
  /** What I may do in a Group is known once it is loaded: its menu asks, so Leave is there the first time too. */
  const learnRole = () => {
    if (row.type === "group" && role === undefined) act.loadGroup(row.group.id)
  }
  const items = (
    [
      { value: "open", label: t("ctx.open"), icon: "chat", href },
      unread ? { value: "read", label: t("ctx.markRead"), icon: "checkCheck" } : null,
      ...chatFolderItems(store, row, folderId, now),
      { value: "copy", label: t("ctx.copyLink"), icon: "link" },
      { value: "select", label: t("list.select"), icon: "check", separated: true },
      row.type === "group" ? { value: "settings", label: t("settings.title"), icon: "gear", separated: true } : null,
      // Only where a Bot reads the Group.
      row.type === "group" && store.summaries.mine[row.group.id]
        ? { value: "summaries", label: t("sum.title"), icon: "bot" }
        : null,
      role !== undefined && role !== "owner"
        ? { value: "leave", label: t("group.leave"), icon: "logout", danger: true, separated: true }
        : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  const menuTitle = { lead: <ChatAvatar row={row} size={28} />, name: title }
  const pick = (v: string) => {
    if (pickNotify(v, homeRowRef(row), { mute: act.muteOne, level: act.level })) return
    if (pickChatFolderItem(v, { store, row, folderId, now, act: folderAct })) return
    if (v === "read") act.markRead([row])
    else if (v === "copy") act.copyLink(href)
    else if (v === "select") act.select(row)
    else if (v === "settings") openGroupSettings(id)
    else if (v === "summaries") openSheet({ _tag: "MySummaries", groupId: id })
    else if (v === "leave") setLeaving(true)
  }
  return (
    <div className="group/row relative">
      <SwipeRow
        enabled={touch}
        read={unread ? { label: t("list.read"), icon: "checkCheck", run: () => act.markRead([row]) } : null}
        actions={[
          // A company's list has no pins.
          ...(isWorkspace(store)
            ? []
            : [
                {
                  label: t(pinned ? "folders.unpin" : "folders.pin"),
                  icon: pinned ? ("pinOff" as const) : ("pin" as const),
                  run: () => act.pin([row], folderId, !pinned),
                },
              ]),
          {
            label: t(silenced ? "mute.unmute" : "mute.title"),
            icon: silenced ? "bell" : "bellOff",
            run: () => act.mute([row], silenced ? null : "forever"),
          },
        ]}
      >
        <ContextMenu
          label={t("ctx.chat")}
          title={menuTitle}
          items={items}
          className="outline-none"
          onPick={pick}
          onOpenChange={(open) => open && learnRole()}
        >
          <Link href={href as never} asChild>
            <a
              href={href}
              aria-current={active ? "page" : undefined}
              data-unread={unread ? "" : undefined}
              className={rowLook}
            >
              <Face row={row} now={now} />
              <Words row={row} pinned={pinned} muted={muted} now={now} />
            </a>
          </Link>
        </ContextMenu>
      </SwipeRow>
      {/* With a finger the same menu is in the chat's own. */}
      <RowDots
        title={menuTitle}
        label={t("ctx.chat")}
        of={title}
        items={() => items}
        onPick={pick}
        onOpen={learnRole}
      />
      {leaving ? (
        <Confirm
          open
          onClose={() => setLeaving(false)}
          title={t("list.leaveName", { name: title })}
          text={t("list.leaveText")}
          action={t("group.leave")}
          icon="logout"
          onConfirm={() => act.leave(id)}
        />
      ) : null}
    </div>
  )
})
