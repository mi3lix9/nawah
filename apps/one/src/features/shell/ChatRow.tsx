// One chat in the list: a link with its photo, name, last message and what is unread; its menu (the button on hover and
// focus, a right click, a long press); a swipe with a finger; a checkbox while chats are being selected.
import {
  botDot,
  homeRowPreview,
  homeRowTitle,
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
import { useState } from "react"
import { conversationHref, groupHref } from "../../app/nav.ts"
import { openSheet, setUi } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import {
  Avatar,
  Badge,
  BotTag,
  cn,
  Confirm,
  ContextMenu,
  type ContextMenuItem,
  Icon,
  IconButton,
  Menu,
} from "../../ui/index.ts"
import { Tick } from "../../ui/Check.tsx"
import { ringInside } from "../../ui/press.ts"
import { useFolderActions } from "../folders/actions.ts"
import { chatFolderItems, pickChatFolderItem } from "../folders/chatMenu.ts"
import { Ringed } from "../stories/parts.tsx"
import { BotAvatar, GroupAvatar, PersonAvatar, useRowAvatar } from "./avatars.tsx"
import { useRowActions } from "./rowActions.ts"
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
/** A Group counts its Rooms with something new; a chat only knows that there is. */
const countOf = (row: HomeRow) => (row.type === "group" ? row.unreadRooms : 1)

export const hrefOf = (row: HomeRow) =>
  row.type === "group" ? groupHref(row.group.id) : conversationHref(row.conversation.id)

/** Everything the row says, for a screen reader. */
const labelOf = (store: Store, row: HomeRow, pinned: boolean, muted: boolean) => {
  const line = nowLineOf(store, row)
  return [
    homeRowTitle(row),
    isBotChat(row) ? t("who.bot") : row.type === "group" ? t("title.group") : null,
    pinned ? t("folders.pinned") : null,
    muted ? t("mute.muted") : null,
    row.mentioned ? t("common.mentionsYou") : null,
    row.type === "group" && row.unreadRooms > 0
      ? t("home.roomsUnread", { count: row.unreadRooms })
      : isUnread(row)
        ? t("common.unread")
        : null,
    line ? iso(line.text) : null,
    line?.needsMe ? t("sum.waitsOnYou") : null,
  ]
    .filter(Boolean)
    .join(", ")
}

const Words = ({ row, pinned, muted }: { row: HomeRow; pinned: boolean; muted: boolean }) => {
  const { store } = useSessionState()
  const unread = isUnread(row)
  const line = nowLineOf(store, row)
  const preview = homeRowPreview(store, row)
  const time = row.type === "group" ? row.lastActivityAt : (row.lastMessage?.createdAt ?? row.conversation.createdAt)
  const loud = unread && !muted
  return (
    <span className="rail-fade flex min-w-0 flex-1 flex-col">
      <span className="flex min-w-0 items-center gap-1.5">
        <span dir="auto" className={cn("min-w-0 truncate text-name", loud ? "font-bold" : "font-medium")}>
          {homeRowTitle(row)}
        </span>
        {isBotChat(row) ? <BotTag /> : null}
        <span className="ms-auto flex shrink-0 items-center gap-1 ps-1 text-muted">
          {muted ? <Icon name="bellOff" size={16} /> : null}
          {pinned ? <Icon name="pin" size={16} /> : null}
          <span className={cn("text-meta", loud && "font-semibold text-accent-text")}>{rowTime(time, Date.now())}</span>
        </span>
      </span>
      <span className="flex min-w-0 items-center gap-1.5 text-sub">
        {line ? (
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
            // "Atlas waits for your OK" is our sentence, not the name's: the page's direction. The rest starts where it
            // is read from, and keeps that start when it is cut.
            dir={preview.tone === "warn" ? undefined : "auto"}
            className={cn(
              "min-w-0 flex-1 truncate rtl:text-right ltr:text-left",
              preview.tone === "warn"
                ? "font-semibold text-warn"
                : preview.tone === "accent"
                  ? "text-accent-text"
                  : loud
                    ? "text-ink"
                    : "text-muted",
            )}
          >
            {preview.text}
          </span>
        )}
        {line?.needsMe ? (
          <span className="shrink-0 rounded-pill bg-warn-soft px-2 text-tiny leading-normal font-semibold text-warn">
            {t("home.you")}
          </span>
        ) : null}
        {unread || row.mentioned ? (
          <Badge
            mention={row.mentioned}
            {...(unread ? { count: countOf(row) } : {})}
            tone={muted ? "muted" : "accent"}
            label=""
          />
        ) : null}
      </span>
    </span>
  )
}

/** Beside its words, or on the strip, where only the photo is left: it carries the count there. */
const Face = ({ row, now, muted }: { row: HomeRow; now: number; muted: boolean }) => (
  <span className="relative shrink-0">
    <RowPhoto row={row} now={now} size={useRowAvatar()} />
    {isUnread(row) || row.mentioned ? (
      <span aria-hidden="true" className="rail-only absolute -end-1 -top-1 flex">
        <Badge
          {...(row.mentioned ? { mention: true } : { count: countOf(row) })}
          tone={muted ? "muted" : "accent"}
          label=""
          className="h-4.5 min-w-4.5 px-1 text-tiny ring-2 ring-bg"
        />
      </span>
    ) : null}
  </span>
)

const look = cn(
  "side-row relative mx-2 flex min-h-row w-[calc(100%-16px)] items-center gap-3 rounded-control px-2 py-1.5 text-start text-ink",
  "hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)] aria-[current=page]:bg-selected",
  ringInside,
)

export const ChatRow = ({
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
}) => {
  const { store } = useSessionState()
  const act = useRowActions()
  const folderAct = useFolderActions()
  const [leaving, setLeaving] = useState(false)
  const [menu, setMenu] = useState(false)
  const muted = rowMuted(row, now)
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
        aria-label={labelOf(store, row, pinned, muted)}
        className={look}
        onClick={() =>
          setUi((u) => {
            const key = row.type === "group" ? `g:${id}` : `c:${id}`
            const all = u.picking ?? []
            return { picking: all.includes(key) ? all.filter((k) => k !== key) : [...all, key] }
          })
        }
      >
        <Tick on={picked} round />
        <Face row={row} now={now} muted={muted} />
        <Words row={row} pinned={false} muted={muted} />
      </button>
    )

  const role = row.type === "group" ? store.groups[row.group.id]?.me.role : undefined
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
        ? { value: "leave", label: t("group.leave"), icon: "logout", danger: true }
        : null,
    ] satisfies ReadonlyArray<ContextMenuItem | null>
  ).filter((i) => i !== null)
  const pick = (v: string) => {
    if (pickChatFolderItem(v, { store, row, folderId, now, act: folderAct })) return
    if (v === "read") act.markRead([row])
    else if (v === "copy") act.copyLink(href)
    else if (v === "select") act.select(row)
    else if (v === "settings") openSheet({ _tag: "GroupSettings", groupId: id })
    else if (v === "summaries") openSheet({ _tag: "MySummaries", groupId: id })
    else if (v === "leave") setLeaving(true)
  }
  return (
    <div className="group/row relative">
      <SwipeRow
        enabled={touch}
        read={unread ? { label: t("list.read"), icon: "checkCheck", run: () => act.markRead([row]) } : null}
        actions={[
          {
            label: t(pinned ? "folders.unpin" : "folders.pin"),
            icon: pinned ? "pinOff" : "pin",
            run: () => act.pin([row], folderId, !pinned),
          },
          {
            label: t(muted ? "mute.unmute" : "mute.title"),
            icon: muted ? "bell" : "bellOff",
            run: () => act.mute([row], muted ? null : "forever"),
          },
        ]}
      >
        <ContextMenu label={t("ctx.chat")} items={items} className="outline-none" onPick={pick}>
          <Link href={href as never} asChild>
            <a
              href={href}
              aria-label={labelOf(store, row, pinned, muted)}
              aria-current={active ? "page" : undefined}
              data-unread={unread ? "" : undefined}
              className={look}
            >
              <Face row={row} now={now} muted={muted} />
              <Words row={row} pinned={pinned} muted={muted} />
            </a>
          </Link>
        </ContextMenu>
      </SwipeRow>
      {/* For a pointer and the keyboard. With a finger the same menu is in the chat's own. */}
      <span
        className={cn(
          "rail-fade row-dots absolute end-3 top-1/2 -mt-5.5 flex rounded-pill bg-bg shadow-(--shadow)",
          menu && "row-dots-open",
        )}
      >
        <Menu
          label={t("ctx.chat")}
          items={items}
          onPick={pick}
          open={menu}
          onOpenChange={setMenu}
          trigger={<IconButton label={t("list.menuOf", { name: title })} icon="more" />}
        />
      </span>
      <Confirm
        open={leaving}
        onClose={() => setLeaving(false)}
        title={t("list.leaveName", { name: title })}
        text={t("list.leaveText")}
        action={t("group.leave")}
        onConfirm={() => act.leave(id)}
      />
    </div>
  )
}
