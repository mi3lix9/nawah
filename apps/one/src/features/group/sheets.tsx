// Port of the bodies in apps/web/src/features/group/sheets.ts (SheetHost frames them): Add people or Bots, Add room,
// Room settings, Delete room, Remove member, Section settings, Revoke a computer, and a photo full size.
import { botDot, can, channelsOn, isRoomName, mayJoin, roomNameInput } from "@nawah/client"
import { One } from "one"
import { useEffect, useState } from "react"
import { groupHref, joinHref, navigate, roomHref, useAppRoute } from "../../app/nav.ts"
import { openSheet, type Sheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, Select, useToast } from "../../ui/index.ts"
import { BotAvatar, usePhotoByKey } from "../shell/avatars.tsx"
import { reloadGroup } from "./data.ts"
import { RoomGlyph, RoomIconPicker } from "./header.tsx"
import { ForumTagsEditor } from "../forum/sheets.tsx"
import type { RoomKind } from "@nawah/contracts"
import { ScopeTabs } from "./roles/PermissionsTab.tsx"
import { noPrivate, PrivatePicker } from "./roles/PrivatePicker.tsx"
import { appOrigin } from "./origin.ts"
import { SettingsGroup, SettingsRow } from "../settings/parts.tsx"

type Of<T extends Sheet["_tag"]> = Extract<Sheet, { _tag: T }>

const field =
  "h-10 w-full rounded-md border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"

const close = () => openSheet(null)

/** Room and section editors opened from Group settings go back to it; opened elsewhere, they close. */
const done = (s: { groupId: string; fromGroup: boolean }) =>
  openSheet(s.fromGroup ? { _tag: "GroupSettings", groupId: s.groupId, tab: "rooms" } : null)

/** A copyable line (web settings CommandBox): the text, and Copy that says Copied for a moment. */
export const CommandBox = ({ text, label }: { text: string; label: string }) => {
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 3000)
    return () => clearTimeout(id)
  }, [copied])
  return (
    <div className="mt-3 flex items-center gap-2 rounded-lg bg-[var(--surface-2)] p-2 ps-3">
      <code aria-label={label} dir="ltr" className="min-w-0 flex-1 overflow-x-auto font-mono text-xs whitespace-nowrap">
        {text}
      </code>
      <Button
        variant="secondary"
        className="h-8 shrink-0 px-3"
        onClick={() =>
          void One.Clipboard.setString(text).then(
            () => {
              setCopied(true)
              toast(t("common.copied"))
            },
            () => toast(t("copyFailed")),
          )
        }
      >
        <Icon name={copied ? "check" : "copy"} size={15} />
        {copied ? t("common.copied") : t("me.copy")}
      </Button>
    </div>
  )
}

/** Invite people with a link, or add one of my Bots: one place for both. */
export const AddMembers = ({ s }: { s: Of<"AddMembers"> }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [code, setCode] = useState<string | null>(null)
  const perms = store.groups[s.groupId]?.myPermissions ?? []
  const invites = can(perms, "CreateInvites")
  const bots = can(perms, "AddBots")
  useEffect(() => {
    if (!invites) return
    let live = true
    session
      .call("groups.createInvite", { groupId: s.groupId as never, expiresInMs: 7 * 86_400_000, maxUses: null })
      .then((invite) => live && setCode(invite.code))
      .catch((e: Error) => live && toast(e.message))
    return () => {
      live = false
    }
  }, [session, s.groupId])
  const members = new Set(store.groups[s.groupId]?.members.map((m) => m.memberId as string) ?? [])
  const add = (botId: string, name: string) =>
    session.call("groups.addBot", { groupId: s.groupId as never, botId: botId as never }).then(
      () => {
        close()
        toast(t("addBot.joined", { name }))
        void reloadGroup(session, s.groupId)
      },
      (e: Error) => toast(e.message),
    )
  return (
    <div className="flex flex-col gap-4 px-3 pt-3 pb-5">
      {invites ? (
        <section aria-label={t("group.invite")}>
          <h3 className="px-3 pb-1 text-xs font-semibold tracking-wide text-[var(--muted)] uppercase">
            {t("group.invite")}
          </h3>
          <div className="rounded-lg bg-[var(--surface)] p-3">
            <p className="text-sm text-[var(--ink-2)]">{t("invite.anyone")}</p>
            {code ? (
              <CommandBox text={`${appOrigin()}${joinHref(code)}`} label={t("me.connectorCommand")} />
            ) : (
              <p role="status" className="mt-3 text-sm text-[var(--muted)]">
                {t("invite.making")}
              </p>
            )}
          </div>
        </section>
      ) : null}
      {bots ? (
        <SettingsGroup title={t("group.addBot")}>
          {store.bots.length === 0 ? (
            <li className="px-3 py-2 text-sm text-[var(--muted)]">{t("addBot.none")}</li>
          ) : null}
          {store.bots.map((b) => (
            <SettingsRow
              key={b.bot.id}
              ariaLabel={b.bot.displayName}
              lead={<BotAvatar bot={b.bot} size={36} dot={botDot(store, b)} />}
              label={
                <span dir="auto" className="font-medium">
                  {b.bot.displayName}
                </span>
              }
              {...(members.has(b.bot.id) || mayJoin(b.bot, s.groupId)
                ? {}
                : { sub: t(b.bot.kind === "me" ? "addBot.onlyMe" : "addBot.oneGroup") })}
              trailing={
                members.has(b.bot.id) ? (
                  <span className="text-sm text-[var(--muted)]">{t("addBot.here")}</span>
                ) : !mayJoin(b.bot, s.groupId) ? (
                  <Button
                    variant="secondary"
                    className="h-8 max-md:h-11"
                    aria-label={`${b.bot.displayName}: ${t("bot.kind")}`}
                    onClick={() => openSheet({ _tag: "BotSettings", botId: b.bot.id, tab: "general" })}
                  >
                    {t("bs.change")}
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    className="h-8 max-md:h-11"
                    onClick={() => void add(b.bot.id, b.bot.displayName)}
                  >
                    {t("common.add")}
                  </Button>
                )
              }
            />
          ))}
        </SettingsGroup>
      ) : null}
    </div>
  )
}

const SectionSelect = ({ groupId, value, pick }: { groupId: string; value: string; pick: (v: string) => void }) => {
  const { store } = useSessionState()
  return (
    <Select
      label={t("addRoom.section")}
      value={value}
      options={[
        { value: "", label: t("addRoom.noSection") },
        ...(store.groups[groupId]?.sections ?? []).map((sec) => ({ value: sec.id as string, label: sec.name })),
      ]}
      onPick={pick}
      field
    />
  )
}

/** A submit that never reloads the page. */
const onSubmit = (f: () => void) => (e: { preventDefault: () => void }) => {
  e.preventDefault()
  f()
}

const KINDS: ReadonlyArray<{ kind: RoomKind; name: () => string; sub: () => string }> = [
  { kind: "chat", name: () => t("kind.chat"), sub: () => t("kind.chatSub") },
  { kind: "announcements", name: () => t("kind.announcements"), sub: () => t("kind.announcementsSub") },
  { kind: "forum", name: () => t("kind.forum"), sub: () => t("kind.forumSub") },
]

/** A new room's type: Chat room, Announcements or Forum, each with its icon and a line on what it does. */
const KindPicker = ({ value, pick, onLink }: { value: RoomKind; pick: (k: RoomKind) => void; onLink?: () => void }) => (
  <div role="radiogroup" aria-label={t("kind.label")} data-kind-picker="" className="flex flex-col gap-1">
    <span className="text-sm font-medium">{t("kind.label")}</span>
    {KINDS.map((k) => {
      const on = value === k.kind
      return (
        <button
          key={k.kind}
          type="button"
          role="radio"
          aria-checked={on}
          className={cn(
            "flex items-center gap-3 rounded-xl border px-2.5 py-2 text-start transition",
            on ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-transparent hover:bg-[var(--hover)]",
          )}
          onClick={() => pick(k.kind)}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-[var(--ink-2)]">
            <RoomGlyph icon={null} kind={k.kind} size={18} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm font-semibold">{k.name()}</span>
            <span className="text-xs text-[var(--muted)]">{k.sub()}</span>
          </span>
          <span
            aria-hidden="true"
            className={cn(
              "h-4 w-4 shrink-0 rounded-full border-2",
              on ? "border-[5px] border-[var(--accent)]" : "border-[var(--rule-strong)]",
            )}
          />
        </button>
      )
    })}
    {onLink ? (
      // A fourth choice: not a new room but a channel's posts, shown as a 📢 room.
      <button
        type="button"
        data-link-channel=""
        className="flex items-center gap-3 rounded-xl border border-transparent px-2.5 py-2 text-start transition hover:bg-[var(--hover)]"
        onClick={onLink}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] text-[17px]">
          📢
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-semibold">{t("channel.linkTitle")}</span>
          <span className="text-xs text-[var(--muted)]">{t("channel.linkSub")}</span>
        </span>
        <span className="flex text-[var(--muted)] rtl:-scale-x-100">
          <Icon name="chevronRight" size={16} />
        </span>
      </button>
    ) : null}
    <span className="px-1 text-xs text-[var(--muted)]">{t("kind.fixed")}</span>
  </div>
)

export const AddRoom = ({ s }: { s: Of<"AddRoom"> }) => {
  const session = useSession()
  const toast = useToast()
  const { store } = useSessionState()
  const [form, setForm] = useState({ name: "", icon: "", sectionId: "", kind: "chat" as RoomKind })
  const [priv, setPriv] = useState(noPrivate)
  const [busy, setBusy] = useState(false)
  const view = store.groups[s.groupId]
  const submit = () => {
    if (!isRoomName(form.name) || busy) return
    setBusy(true)
    session
      .call("groups.createRoom", {
        groupId: s.groupId as never,
        name: form.name.trim(),
        sectionId: (form.sectionId || null) as never,
        topic: null,
        icon: form.icon || null,
        kind: form.kind,
        ...(priv.on ? { private: { roleIds: priv.roleIds as never, memberIds: priv.memberIds as never } } : {}),
      })
      .then(
        (room) => {
          close()
          void reloadGroup(session, s.groupId).then(() => navigate(roomHref(room.groupId, room.id)))
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <form className="flex flex-col gap-3 p-5" onSubmit={onSubmit(submit)}>
      <KindPicker
        value={form.kind}
        pick={(kind) => setForm({ ...form, kind })}
        onLink={channelsOn(store) ? () => openSheet({ _tag: "LinkChannel", groupId: s.groupId }) : undefined}
      />
      <label className="flex flex-col gap-1 text-sm font-medium">
        {t("addRoom.name")}
        <input
          placeholder={t("addRoom.placeholder")}
          maxLength={40}
          className={field}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: roomNameInput(e.currentTarget.value) })}
        />
      </label>
      <RoomIconPicker value={form.icon} kind={form.kind} pick={(icon) => setForm({ ...form, icon })} />
      <SectionSelect groupId={s.groupId} value={form.sectionId} pick={(sectionId) => setForm({ ...form, sectionId })} />
      {view ? <PrivatePicker view={view} value={priv} onChange={setPriv} /> : null}
      <Button type="submit" variant="primary" disabled={form.name === "" || busy}>
        {t("group.addRoom")}
      </Button>
    </form>
  )
}

export const RoomSettings = ({ s }: { s: Of<"RoomSettings"> }) => {
  const { store } = useSessionState()
  return (
    <ScopeTabs view={store.groups[s.groupId]} scope={{ kind: "room", id: s.roomId }} initial={s.tab}>
      <RoomForm s={s} />
    </ScopeTabs>
  )
}

const RoomForm = ({ s }: { s: Of<"RoomSettings"> }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const view = store.groups[s.groupId]
  const room = view?.rooms.find((r) => r.room.id === s.roomId)?.room
  const [form, setForm] = useState({
    name: room?.name ?? "",
    topic: room?.topic ?? "",
    icon: room?.icon ?? "",
    sectionId: (room?.sectionId as string | null) ?? "",
  })
  const [busy, setBusy] = useState(false)
  if (!room) return null
  const submit = () => {
    if (!isRoomName(form.name) || busy) return
    const sectionId = form.sectionId || null
    setBusy(true)
    session
      .call("groups.updateRoom", {
        roomId: s.roomId as never,
        name: form.name,
        topic: form.topic.trim() || null,
        icon: form.icon.trim() || null,
      })
      .then(() =>
        sectionId === room.sectionId
          ? undefined
          : session.call("groups.moveRoom", {
              roomId: s.roomId as never,
              sectionId: sectionId as never,
              position: room.position,
            }),
      )
      .then(
        () => {
          void reloadGroup(session, s.groupId)
          done(s)
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <form aria-label={t("roomSettings")} className="flex flex-col gap-4 p-5" onSubmit={onSubmit(submit)}>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {t("addRoom.name")}
        <input
          maxLength={40}
          dir="ltr"
          className={field}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: roomNameInput(e.currentTarget.value) })}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {t("roomTopic")}
        <input
          maxLength={250}
          dir="auto"
          className={field}
          value={form.topic}
          onChange={(e) => setForm({ ...form, topic: e.currentTarget.value })}
        />
      </label>
      <RoomIconPicker value={form.icon} kind={room.kind} pick={(icon) => setForm({ ...form, icon })} />
      <SectionSelect groupId={s.groupId} value={form.sectionId} pick={(sectionId) => setForm({ ...form, sectionId })} />
      <Button type="submit" variant="primary" disabled={form.name === "" || busy}>
        {t("common.save")}
      </Button>
      {room.kind === "forum" && view && can(view.myPermissions, "ManageRooms") ? <ForumTagsEditor room={room} /> : null}
      {/* The last room stays: a Group always has one. */}
      {(view?.rooms.length ?? 0) <= 1 ? null : (
        <div className="flex flex-col gap-1 border-t border-[var(--rule)] pt-4">
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => openSheet({ _tag: "DeleteRoom", groupId: s.groupId, roomId: s.roomId, name: room.name })}
          >
            <Icon name="trash" size={16} />
            {t("deleteRoom")}
          </Button>
          <p className="text-xs text-[var(--muted)]">{t("deleteRoomHint")}</p>
        </div>
      )}
    </form>
  )
}

/** A line and Cancel / a red action, like every confirm in the web app. */
export const Confirm = ({
  body,
  icon,
  action,
  busy,
  onConfirm,
}: {
  body: string
  icon?: "trash" | "logout"
  action: string
  busy: boolean
  onConfirm: () => void
}) => (
  <div className="flex flex-col gap-4 p-5">
    <p dir="auto" className="text-sm text-[var(--ink-2)]">
      {body}
    </p>
    <div className="flex justify-end gap-2">
      <Button variant="ghost" onClick={close}>
        {t("common.cancel")}
      </Button>
      <Button variant="danger" disabled={busy} onClick={onConfirm}>
        {icon ? <Icon name={icon} size={16} /> : null}
        {action}
      </Button>
    </div>
  </div>
)

/** Runs a confirm's call once; closes on success, toasts a failure. */
export const useConfirm = (f: () => Promise<unknown>) => {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = () => {
    if (busy) return
    setBusy(true)
    f()
      .then(close, (e: Error) => toast(e.message))
      .finally(() => setBusy(false))
  }
  return { busy, run }
}

export const DeleteRoom = ({ s }: { s: Of<"DeleteRoom"> }) => {
  const session = useSession()
  const route = useAppRoute()
  const { busy, run } = useConfirm(() =>
    session.call("groups.deleteRoom", { roomId: s.roomId as never }).then(() => {
      // Standing in the room that's gone: go to its Group.
      if (route._tag === "Room" && route.roomId === s.roomId) void navigate(groupHref(s.groupId))
      return reloadGroup(session, s.groupId)
    }),
  )
  return (
    <Confirm
      body={t("deleteRoomBody", { name: s.name })}
      icon="trash"
      action={t("deleteRoom")}
      busy={busy}
      onConfirm={run}
    />
  )
}

export const RemoveMember = ({ s }: { s: Of<"RemoveMember"> }) => {
  const session = useSession()
  const { busy, run } = useConfirm(() =>
    session
      .call("groups.removeMember", { groupId: s.groupId as never, memberId: s.memberId as never })
      .then(() => reloadGroup(session, s.groupId)),
  )
  return (
    <Confirm
      body={t("members.removeBody", { name: s.name })}
      icon="logout"
      action={t("members.remove")}
      busy={busy}
      onConfirm={run}
    />
  )
}

export const ConfirmRevoke = ({ s }: { s: Of<"ConfirmRevoke"> }) => {
  const session = useSession()
  const { busy, run } = useConfirm(() =>
    session.call("connectors.revoke", { connectorId: s.connectorId as never }).then(() =>
      session
        .call("connectors.list", {})
        .then((connectors) => session.update((st) => ({ ...st, connectors })))
        .catch(() => {}),
    ),
  )
  return <Confirm body={t("me.revokeBody")} action={t("me.revoke")} busy={busy} onConfirm={run} />
}

export const SectionSettings = ({ s }: { s: Of<"SectionSettings"> }) => {
  const { store } = useSessionState()
  return s.sectionId === null ? (
    <SectionForm s={s} />
  ) : (
    <ScopeTabs view={store.groups[s.groupId]} scope={{ kind: "section", id: s.sectionId }} initial={s.tab}>
      <SectionForm s={s} />
    </ScopeTabs>
  )
}

const SectionForm = ({ s }: { s: Of<"SectionSettings"> }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [name, setName] = useState(store.groups[s.groupId]?.sections.find((x) => x.id === s.sectionId)?.name ?? "")
  const [busy, setBusy] = useState(false)
  const run = (f: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    f()
      .then(
        () => {
          void reloadGroup(session, s.groupId)
          done(s)
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  const submit = () => {
    const n = name.trim()
    if (n === "") return
    run(() =>
      s.sectionId === null
        ? session.call("groups.createSection", { groupId: s.groupId as never, name: n })
        : session.call("groups.updateSection", { sectionId: s.sectionId as never, name: n }),
    )
  }
  return (
    <form className="flex flex-col gap-4 p-5" onSubmit={onSubmit(submit)}>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {t("sectionName")}
        <input
          maxLength={40}
          dir="auto"
          placeholder={t("newSection")}
          className={field}
          value={name}
          onChange={(e) => setName(e.currentTarget.value.slice(0, 40))}
        />
      </label>
      <Button type="submit" variant="primary" disabled={name.trim() === "" || busy}>
        {s.sectionId === null ? t("addSection") : t("common.save")}
      </Button>
      {s.sectionId === null ? null : (
        <div className="flex flex-col gap-1 border-t border-[var(--rule)] pt-4">
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => run(() => session.call("groups.deleteSection", { sectionId: s.sectionId as never }))}
          >
            <Icon name="trash" size={16} />
            {t("deleteSection")}
          </Button>
          <p className="text-xs text-[var(--muted)]">{t("deleteSectionHint")}</p>
        </div>
      )}
    </form>
  )
}

/** A photo, full size, on black. */
export const PhotoView = ({ s }: { s: Of<"PhotoView"> }) => {
  const url = usePhotoByKey(s.key)
  return (
    <div className="flex min-h-60 items-center justify-center bg-black">
      {url ? (
        <img src={url} alt={s.name} className="max-h-[75vh] w-full object-contain" />
      ) : (
        <p role="status" className="text-sm text-white/70">
          {t("common.loading")}
        </p>
      )}
    </div>
  )
}
