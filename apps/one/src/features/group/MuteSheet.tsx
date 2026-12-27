// Muting a Group or one Room for a while, and how much it tells me when it isn't muted.
import { homeRowRef, MUTE_CHOICES, type MuteFor, muteUntil, setRowMuted } from "@nawah/client"
import { type ChatRef, type GroupId, isMuted, type NotifyLevel, type RoomWithUnread } from "@nawah/contracts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Choice, Row, RowGroup, Section, Sheet, useToast } from "../../ui/index.ts"
import { reloadGroup } from "./data.ts"

const LEVELS: ReadonlyArray<NotifyLevel> = ["all", "mentions", "nothing"]

/** My mute and level of a Group, or of one of its Rooms (`room`); null for a Group that isn't in my list. */
export const useNotify = (groupId: GroupId, room?: RoomWithUnread) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const row = store.home.find((r) => homeRowRef(r).id === groupId)
  if (row?.type !== "group") return null
  const chat: ChatRef = room
    ? { _tag: "Conversation", id: room.room.conversationId }
    : { _tag: "Group", id: row.group.id }
  const name = iso(room ? `#${room.room.name}` : row.group.name)
  const until = room ? room.mutedUntil : row.mutedUntil
  /** The Room's own fields live in its Group. */
  const patch = (change: Partial<Pick<RoomWithUnread, "level" | "mutedUntil">>) =>
    session.update((s) => {
      const view = s.groups[groupId]
      if (!room || !view) return s
      const rooms = view.rooms.map((r) => (r.room.id === room.room.id ? { ...r, ...change } : r))
      return { ...s, groups: { ...s.groups, [groupId]: { ...view, rooms } } }
    })
  const fail = (e: Error) => {
    toast(e.message)
    void reloadGroup(session, groupId)
  }
  const muteTo = (to: number | null, was: number | null) => {
    if (room) patch({ mutedUntil: to })
    else session.update((s) => setRowMuted(s, chat, to))
    return session.call("chats.mute", { chat, until: to }).then(
      () =>
        toast(t(to === null ? "gs.notMuted" : "gs.isMuted", { name }), {
          label: t("gs.undo"),
          onClick: () => void muteTo(was, to),
        }),
      (e: Error) => {
        if (!room) session.update((s) => setRowMuted(s, chat, was))
        fail(e)
      },
    )
  }
  return {
    name,
    muted: isMuted(until, Date.now()),
    mute: (choice: MuteFor | null) => void muteTo(choice === null ? null : muteUntil(choice, Date.now()), until),
    /** null: the Room follows its Group. */
    level: room ? room.level : row.level,
    groupLevel: row.level,
    setLevel: (level: NotifyLevel | null) => {
      if (room) patch({ level })
      else
        session.update((s) => ({
          ...s,
          home: s.home.map((r) => (r === row || homeRowRef(r).id === groupId ? { ...r, level: level ?? "all" } : r)),
        }))
      session.call("chats.setLevel", { chat, level }).catch((e: Error) => {
        if (!room)
          session.update((s) => ({
            ...s,
            home: s.home.map((r) => (homeRowRef(r).id === groupId ? { ...r, level: row.level } : r)),
          }))
        fail(e)
      })
    },
  }
}

const GROUP = "group"

export const MuteSheet = ({
  groupId,
  room,
  open,
  onClose,
}: {
  groupId: GroupId
  room?: RoomWithUnread | undefined
  open: boolean
  onClose: () => void
}) => {
  const notify = useNotify(groupId, room)
  if (!notify) return null
  const title = t("gs.muteOf", { name: notify.name })
  const words = (l: NotifyLevel) => t(`gs.level.${l}`)
  return (
    <Sheet open={open} onCancel={onClose} label={title} title={title} className="md:max-w-105">
      <div className="flex flex-col gap-1 px-3 pb-4">
        <p className="m-0 px-1 pb-2 text-sub text-ink-2">{t("gs.muteText")}</p>
        <RowGroup className="bg-field">
          {notify.muted ? (
            <Row
              icon="bell"
              label={t("gs.unmute")}
              flat
              onClick={() => {
                onClose()
                notify.mute(null)
              }}
            />
          ) : null}
          {MUTE_CHOICES.map((c) => (
            <Row
              key={c}
              icon="clock"
              label={c === "forever" ? t("gs.muteUntilBack") : t(`mute.${c}`)}
              flat
              onClick={() => {
                onClose()
                notify.mute(c)
              }}
            />
          ))}
        </RowGroup>
        <Section title={t("gs.tellMe")}>
          <Choice<NotifyLevel | typeof GROUP>
            className="bg-field"
            label={t("gs.tellMe")}
            value={notify.level ?? GROUP}
            options={[
              ...(room ? [{ value: GROUP, label: t("gs.level.group"), sub: words(notify.groupLevel) } as const] : []),
              ...LEVELS.map((value) => ({
                value,
                label: words(value),
                ...(value === "all" ? {} : { sub: t(`gs.level.${value}Sub`) }),
              })),
            ]}
            onPick={(v) => notify.setLevel(v === GROUP ? null : v)}
          />
        </Section>
      </div>
    </Sheet>
  )
}
