// One Room's settings: its name, icon and what it is about, its Section, who sees it, a forum's tags, and deleting it.
import { can, type GroupView, isRoomName, roomAccess, roomChanges, roomNameInput } from "@nawah/client"
import { MAX_POST_TAGS, MAX_ROOM_TAGS, type OverwriteScope, type Room, RoomTagName } from "@nawah/contracts"
import { Schema } from "effect"
import { One } from "one"
import { useState } from "react"
import { groupSettingsHref, openGroupSettings, replace, roomHref } from "../../../app/nav.ts"
import { t } from "../../../i18n.ts"
import {
  Button,
  Choice,
  cn,
  Confirm,
  Empty,
  Field,
  IconButton,
  press,
  Row,
  RowGroup,
  Section,
  Sheet,
  useToast,
} from "../../../ui/index.ts"
import { appOrigin } from "../origin"
import { useRoomActions } from "../roomActions.ts"
import { RoomGlyph, RoomIconSheet } from "../RoomIcon.tsx"
import { useRoles } from "../useRoles.ts"
import { Moves } from "./Moves.tsx"
import { LookOnly, Page } from "./Page.tsx"
import { SavedField } from "./SavedField.tsx"
import { useOverwrites } from "./useOverwrites.ts"

const isTagName = Schema.is(RoomTagName)

export const RoomGone = ({ view, section = false }: { view: GroupView; section?: boolean }) => (
  <Page title={t("gs.rooms")} nested>
    <Empty
      icon="hash"
      title={t(section ? "gs.sectionGone" : "gs.roomGone")}
      text={t("gs.roomGoneText")}
      action={<Button onClick={() => openGroupSettings(view.group.id, "rooms")}>{t("gs.rooms")}</Button>}
    />
  </Page>
)

/** Where a Room goes: no Section, or one of them. */
export const SectionPick = ({
  view,
  open,
  value,
  onPick,
  onClose,
}: {
  view: GroupView
  open: boolean
  value: string | null
  onPick: (sectionId: string | null) => void
  onClose: () => void
}) => (
  <Sheet open={open} onCancel={onClose} label={t("gs.section")} title={t("gs.section")} className="md:max-w-90">
    <div className="px-3 pb-4">
      <Choice
        className="bg-field"
        label={t("gs.section")}
        value={value ?? ""}
        options={[
          { value: "", label: t("gs.noSection") },
          ...view.sections.map((s) => ({ value: s.id as string, label: s.name })),
        ]}
        onPick={(v) => {
          onClose()
          onPick(v || null)
        }}
      />
    </div>
  </Sheet>
)

export const RoomPage = ({ view, roomId }: { view: GroupView; roomId: string }) => {
  const room = view.rooms.find((r) => r.room.id === roomId)?.room
  return room ? <TheRoom key={room.id} view={view} room={room} /> : <RoomGone view={view} />
}

const TheRoom = ({ view, room }: { view: GroupView; room: Room }) => {
  const groupId = view.group.id
  const act = useRoomActions(groupId)
  const toast = useToast()
  const [asking, setAsking] = useState<"icon" | "section" | "delete" | null>(null)
  const manage = can(view.myPermissions, "ManageRooms")
  const roles = can(view.myPermissions, "ManageRoles")
  const scope: OverwriteScope = { kind: "room", id: room.id }
  const { rows, ready } = useOverwrites(roles ? scope : null)
  const everyone = useRoles(groupId).find((r) => r.everyone)
  const some = everyone ? roomAccess(rows, everyone.id).some : false
  const changes = roomChanges(rows)
  const inSection = view.sections.find((s) => s.id === room.sectionId)?.name ?? t("gs.noSection")
  const end = Math.max(-1, ...view.rooms.map((r) => r.room.position)) + 1
  return (
    <Page title={room.name} nested>
      {manage || roles ? null : <LookOnly view={view} />}
      <div className="flex items-start gap-3">
        <button
          type="button"
          aria-label={t("gs.changeIcon")}
          disabled={!manage}
          className={cn(
            "mt-7 flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-bubble text-ink disabled:opacity-50",
            press,
          )}
          onClick={() => setAsking("icon")}
        >
          <RoomGlyph icon={room.icon} kind={room.kind} size={24} />
        </button>
        <div className="min-w-0 flex-1">
          <SavedField
            label={t("gs.name")}
            value={room.name}
            maxLength={40}
            disabled={!manage}
            clean={roomNameInput}
            ok={isRoomName}
            bad={t("gs.roomBad")}
            save={(name) => act.saveRoom(room, { name })}
          />
        </div>
      </div>
      <SavedField
        label={t("gs.roomAbout")}
        placeholder={t("gs.roomAboutHint")}
        value={room.topic ?? ""}
        rows={2}
        maxLength={250}
        disabled={!manage}
        ok={() => true}
        save={(topic) => act.saveRoom(room, { topic: topic || null })}
      />
      <Section>
        <RowGroup>
          <Row icon="info" label={t("gs.kindRow")} sub={t("gs.kindRowSub")} value={t(`gs.kind.${room.kind}`)} />
          {manage ? (
            <Row icon="bullets" label={t("gs.section")} value={inSection} onClick={() => setAsking("section")} />
          ) : (
            <Row icon="bullets" label={t("gs.section")} value={inSection} />
          )}
          {roles ? (
            <>
              <Row
                icon="eye"
                label={t("gs.whoSeesRow")}
                value={ready ? t(some ? "gs.seeSome" : "gs.seeAll") : ""}
                href={groupSettingsHref(groupId, "rooms", room.id, "access")}
              />
              <Row
                icon="shield"
                label={t("gs.roomCan")}
                value={changes > 0 ? t("gs.changes", { count: changes }) : ""}
                href={groupSettingsHref(groupId, "rooms", room.id, "can")}
              />
            </>
          ) : null}
        </RowGroup>
      </Section>
      {room.kind === "forum" && manage ? <Tags room={room} save={(tags) => act.saveRoom(room, { tags })} /> : null}
      <Section {...(manage && view.rooms.length === 1 ? { hint: t("gs.lastRoom") } : {})}>
        <RowGroup>
          <Row
            icon="link"
            label={t("gs.copyRoomLink")}
            flat
            onClick={() =>
              void One.Clipboard.setString(`${appOrigin()}${roomHref(groupId, room.id)}`).then(
                () => toast(t("gs.linkCopied")),
                () => toast(t("copyFailed")),
              )
            }
          />
          {manage && view.rooms.length > 1 ? (
            <Row icon="trash" tone="danger" label={t("gs.deleteRoom")} onClick={() => setAsking("delete")} />
          ) : null}
        </RowGroup>
      </Section>
      <RoomIconSheet
        open={asking === "icon"}
        value={room.icon ?? ""}
        kind={room.kind}
        onPick={(icon) => void act.saveRoom(room, { icon: icon || null })}
        onClose={() => setAsking(null)}
      />
      <SectionPick
        view={view}
        open={asking === "section"}
        value={room.sectionId}
        onPick={(id) => id !== room.sectionId && void act.moveRoom(room.id, id, end)}
        onClose={() => setAsking(null)}
      />
      <Confirm
        open={asking === "delete"}
        onClose={() => setAsking(null)}
        title={t("gs.deleteRoomTitle", { name: room.name })}
        text={t("gs.deleteRoomText")}
        action={t("gs.deleteRoom")}
        onConfirm={() => {
          void replace(groupSettingsHref(groupId, "rooms"))
          void act.deleteRoom(room.id)
        }}
      />
    </Page>
  )
}

type TagDraft = { readonly id: string | null; readonly name: string }

/** A forum's tags: each change saves the whole list. */
const Tags = ({ room, save }: { room: Room; save: (tags: ReadonlyArray<TagDraft>) => Promise<boolean> }) => {
  const [asked, setAsked] = useState<{ readonly id: string | null } | null>(null)
  const [name, setName] = useState("")
  const [bad, setBad] = useState(false)
  const [busy, setBusy] = useState(false)
  const tags: ReadonlyArray<TagDraft> = room.tags.map(({ id, name }) => ({ id, name }))
  const open = (tag: TagDraft | null) => {
    setName(tag?.name ?? "")
    setBad(false)
    setAsked({ id: tag?.id ?? null })
  }
  const swap = (i: number, j: number) => {
    if (!tags[j]) return null
    return () => void save(tags.map((x, k) => (k === i ? tags[j]! : k === j ? tags[i]! : x)))
  }
  const submit = async () => {
    const n = name.trim()
    if (busy) return
    if (!isTagName(n) || tags.some((x) => x.id !== asked?.id && x.name.toLowerCase() === n.toLowerCase()))
      return setBad(true)
    setBusy(true)
    const ok = await save(
      asked?.id ? tags.map((x) => (x.id === asked.id ? { ...x, name: n } : x)) : [...tags, { id: null, name: n }],
    )
    setBusy(false)
    if (ok) setAsked(null)
  }
  const title = t(asked?.id ? "gs.renameTag" : "gs.addTag")
  return (
    <Section title={t("gs.tags")} hint={t("gs.tagsHint", { count: MAX_POST_TAGS })}>
      <RowGroup>
        {tags.map((x, i) => (
          <Row
            key={x.id}
            icon="tag"
            label={<bdi>{x.name}</bdi>}
            flat
            onClick={() => open(x)}
            end={
              <>
                <Moves name={x.name} up={swap(i, i - 1)} down={swap(i, i + 1)} />
                <IconButton
                  label={t("gs.removeTag", { name: x.name })}
                  icon="close"
                  onClick={() => void save(tags.filter((_, j) => j !== i))}
                />
              </>
            }
          />
        ))}
        {tags.length < MAX_ROOM_TAGS ? (
          <Row icon="plus" tone="accent" label={t("gs.addTag")} onClick={() => open(null)} />
        ) : null}
      </RowGroup>
      <Sheet
        open={asked !== null}
        onCancel={() => setAsked(null)}
        label={title}
        title={title}
        className="md:max-w-90"
        foot={
          <Button variant="main" wide busy={busy} onClick={() => void submit()}>
            {t(asked?.id ? "gs.save" : "gs.add")}
          </Button>
        }
      >
        <form
          className="px-3 pb-2"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <Field
            label={t("gs.tagName")}
            placeholder={t("gs.tagHint")}
            maxLength={20}
            autoFocus
            value={name}
            error={bad ? t("gs.tagBad") : null}
            onChange={(v) => {
              setBad(false)
              setName(v)
            }}
          />
        </form>
      </Sheet>
    </Section>
  )
}
