// A forum's sheets: New post (title, message, tags), a Post's tags, and the room's tag list in Room settings.
import { applyLive, roomOfConversation } from "@nawah/client"
import { MAX_POST_TAGS, MAX_ROOM_TAGS, RoomTagName, type Room } from "@nawah/contracts"
import { Schema } from "effect"
import { useState } from "react"
import { openThread } from "../../app/nav.ts"
import { openSheet, type Sheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, IconButton, Textarea, useToast } from "../../ui/index.ts"
import { reloadGroup } from "../group/data.ts"
import { findRoot } from "../thread/actions.ts"
import { TagPill } from "./Forum.tsx"

type Of<T extends Sheet["_tag"]> = Extract<Sheet, { _tag: T }>

const MAX_TITLE = 120
const field =
  "h-10 w-full rounded-md border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"
const isTagName = Schema.is(RoomTagName)

const close = () => openSheet(null)

// A retry of the same Post sends the same id, so the server keeps one.
const clientId = () => `post-${Math.random().toString(36).slice(2, 12)}-${Date.now().toString(36)}`

/** Toggles for a Post's tags: at most MAX_POST_TAGS on. */
const TagToggles = ({
  room,
  value,
  onChange,
}: {
  room: Room
  value: ReadonlyArray<string>
  onChange: (next: ReadonlyArray<string>) => void
}) => (
  <div role="group" aria-label={t("forum.tags")} className="flex flex-col gap-1.5">
    <span className="text-sm font-medium">
      {t("forum.tags")}{" "}
      <span className="font-normal text-[var(--muted)]">{t("forum.tagsHint", { count: MAX_POST_TAGS })}</span>
    </span>
    <div className="flex flex-wrap gap-1.5">
      {room.tags.map((tag) => {
        const on = value.includes(tag.id)
        return (
          <TagPill
            key={tag.id}
            on={on}
            label={tag.name}
            disabled={!on && value.length >= MAX_POST_TAGS}
            onClick={() => onChange(on ? value.filter((x) => x !== tag.id) : [...value, tag.id])}
          />
        )
      })}
    </div>
  </div>
)

/** A new Post: a title, its first message, and the room's tags. */
export const NewPostSheet = ({ s }: { s: Of<"NewPost"> }) => {
  const session = useSession()
  const toast = useToast()
  const { store } = useSessionState()
  const room = roomOfConversation(store, s.conversationId)
  const [form, setForm] = useState({ title: "", body: "", tagIds: [] as ReadonlyArray<string> })
  const [id] = useState(clientId)
  const [busy, setBusy] = useState(false)
  if (!room) return null
  const title = form.title.trim()
  const ok = title !== "" && title.length <= MAX_TITLE && form.body.trim() !== ""
  const submit = () => {
    if (!ok || busy) return
    setBusy(true)
    session
      .call("messages.send", {
        conversationId: s.conversationId as never,
        body: form.body.trim(),
        clientId: id,
        threadRootId: null,
        alsoSentToRoom: false,
        post: { title, tagIds: form.tagIds },
      })
      .then(
        (message) => {
          session.update((st) =>
            applyLive(st, { _tag: "MessageUpserted", message }, { openConversationId: message.conversationId }),
          )
          close()
          openThread(message.id)
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <form
      aria-label={t("forum.newPost")}
      className="flex flex-col gap-4 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <label className="flex flex-col gap-1 text-sm font-medium">
        {t("forum.title")}
        <input
          // oxlint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          dir="auto"
          maxLength={MAX_TITLE}
          placeholder={t("forum.titlePlaceholder")}
          className={field}
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.currentTarget.value })}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {t("forum.body")}
        <Textarea
          dir="auto"
          rows={5}
          placeholder={t("forum.bodyPlaceholder")}
          className="min-h-28 text-[15px]"
          value={form.body}
          onChange={(e) => setForm({ ...form, body: e.currentTarget.value })}
        />
      </label>
      {room.tags.length > 0 ? (
        <TagToggles room={room} value={form.tagIds} onChange={(tagIds) => setForm({ ...form, tagIds })} />
      ) : null}
      <Button type="submit" variant="primary" disabled={!ok || busy}>
        {t("forum.post")}
      </Button>
    </form>
  )
}

/** A Post's tags, for its author or a moderator (threads.setTags). */
export const PostTagsSheet = ({ s }: { s: Of<"PostTags"> }) => {
  const session = useSession()
  const toast = useToast()
  const { store } = useSessionState()
  const root = findRoot(store, s.rootId)
  const room = root ? roomOfConversation(store, root.conversationId) : undefined
  const [tagIds, setTagIds] = useState<ReadonlyArray<string>>(root?.tags ?? [])
  const [busy, setBusy] = useState(false)
  if (!root || !room) return null
  const save = () => {
    if (busy) return
    setBusy(true)
    session
      .call("threads.setTags", {
        rootMessageId: root.id,
        tagIds: tagIds.filter((x) => room.tags.some((r) => r.id === x)),
      })
      .then(
        (message) => {
          session.update((st) =>
            applyLive(st, { _tag: "MessageUpserted", message }, { openConversationId: message.conversationId }),
          )
          close()
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <div className="flex flex-col gap-4 p-5">
      <TagToggles room={room} value={tagIds} onChange={setTagIds} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={close}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" disabled={busy} onClick={save}>
          {t("common.save")}
        </Button>
      </div>
    </div>
  )
}

interface Draft {
  readonly key: string
  readonly id: string | null
  readonly name: string
}

let nextKey = 0
const draftsOf = (room: Room): ReadonlyArray<Draft> => room.tags.map((x) => ({ key: x.id, id: x.id, name: x.name }))

/** Room settings of a forum: add, rename, reorder and remove its tags; saved as the whole list (groups.updateRoom). */
export const ForumTagsEditor = ({ room }: { room: Room }) => {
  const session = useSession()
  const toast = useToast()
  const [drafts, setDrafts] = useState(() => draftsOf(room))
  const [busy, setBusy] = useState(false)
  const names = drafts.map((d) => d.name.trim().toLowerCase())
  const bad = (d: Draft, i: number) => !isTagName(d.name.trim()) || names.indexOf(d.name.trim().toLowerCase()) !== i
  const changed =
    JSON.stringify(drafts.map((d) => [d.id, d.name])) !== JSON.stringify(room.tags.map((x) => [x.id, x.name]))
  const valid = drafts.every((d, i) => !bad(d, i))
  const set = (i: number, patch: Partial<Draft>) => setDrafts(drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)))
  const save = () => {
    if (!valid || busy) return
    setBusy(true)
    session
      .call("groups.updateRoom", {
        roomId: room.id,
        name: room.name,
        topic: room.topic,
        tags: drafts.map((d) => ({ id: d.id, name: d.name.trim() })),
      })
      .then(
        (next) => {
          setDrafts(draftsOf(next))
          toast(t("forum.tagsSaved"))
          void reloadGroup(session, room.groupId)
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <section
      aria-label={t("forum.tagsManage")}
      data-tags-editor=""
      className="flex flex-col gap-2 border-t border-[var(--rule)] pt-4"
    >
      <h3 className="flex items-center gap-1.5 text-sm font-medium">
        <Icon name="tag" size={15} />
        {t("forum.tagsManage")}
      </h3>
      <p className="text-xs text-[var(--muted)]">{t("forum.tagsManageHint")}</p>
      <ul className="flex flex-col gap-1.5">
        {drafts.map((d, i) => (
          <li key={d.key} className="flex items-center gap-1">
            <input
              aria-label={t("forum.tagName")}
              aria-invalid={bad(d, i) && d.name !== ""}
              dir="auto"
              maxLength={20}
              className={cn(field, "h-9 flex-1", bad(d, i) && d.name !== "" && "border-[var(--danger)]")}
              value={d.name}
              onChange={(e) => set(i, { name: e.currentTarget.value })}
            />
            <IconButton
              label={t("forum.moveUp", { name: d.name })}
              icon="chevronDown"
              size={16}
              className="rotate-180"
              disabled={i === 0}
              onClick={() => setDrafts([...drafts.slice(0, i - 1), d, drafts[i - 1]!, ...drafts.slice(i + 1)])}
            />
            <IconButton
              label={t("forum.removeTag", { name: d.name })}
              icon="close"
              size={16}
              onClick={() => setDrafts(drafts.filter((_, j) => j !== i))}
            />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          className="h-8 px-3"
          disabled={drafts.length >= MAX_ROOM_TAGS}
          onClick={() => setDrafts([...drafts, { key: `new-${nextKey++}`, id: null, name: "" }])}
        >
          <Icon name="plus" size={14} />
          {t("forum.addTag")}
        </Button>
        <span className="flex-1" />
        <Button variant="primary" className="h-8 px-3" disabled={!changed || !valid || busy} onClick={save}>
          {t("forum.saveTags")}
        </Button>
      </div>
    </section>
  )
}
