// A forum's sheets: a new Post (title, message, tags) and an open Post's tags.
import { applyLive, roomOfConversation } from "@nawah/client"
import { MAX_POST_TAGS, type Room } from "@nawah/contracts"
import { useState } from "react"
import { openThread } from "../../app/nav.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Chip, Field, Sheet, useToast } from "../../ui/index.ts"
import { askRefused, holds } from "../consent/ask.ts"
import { findRoot } from "../thread/load.ts"

const MAX_TITLE = 120

// A second try of the same Post sends the same id, so the server keeps one.
const clientId = () => `post-${Math.random().toString(36).slice(2, 12)}-${Date.now().toString(36)}`

/** A Post's tags. With as many as it may have, the others wait until one goes. */
const Tags = ({
  room,
  value,
  onChange,
}: {
  room: Room
  value: ReadonlyArray<string>
  onChange: (next: ReadonlyArray<string>) => void
}) => (
  <div role="group" aria-label={t("gs.tags")} className="flex flex-col gap-1">
    <span className="px-1 text-meta font-semibold text-muted">{t("gs.postTags", { count: MAX_POST_TAGS })}</span>
    <div className="flex flex-wrap gap-2">
      {room.tags.map((tag) => {
        const on = value.includes(tag.id)
        return (
          <Chip
            key={tag.id}
            label={iso(tag.name)}
            on={on}
            {...(on ? { icon: "check" as const } : {})}
            onClick={() => {
              if (on) onChange(value.filter((x) => x !== tag.id))
              else if (value.length < MAX_POST_TAGS) onChange([...value, tag.id])
            }}
          />
        )
      })}
    </div>
  </div>
)

export const NewPostSheet = ({
  conversationId,
  open,
  onClose,
}: {
  conversationId: string
  open: boolean
  onClose: () => void
}) => {
  const session = useSession()
  const toast = useToast()
  const { store } = useSessionState()
  const room = roomOfConversation(store, conversationId)
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [tagIds, setTagIds] = useState<ReadonlyArray<string>>([])
  const [tried, setTried] = useState(false)
  const [id] = useState(clientId)
  const [busy, setBusy] = useState(false)
  if (!room) return null
  const post = () => {
    if (busy) return
    setTried(true)
    const words = body.trim()
    if (title.trim() === "" || words === "") return
    if (holds(session, conversationId, [words], post)) return
    setBusy(true)
    session
      .call("messages.send", {
        conversationId: conversationId as never,
        body: words,
        clientId: id,
        threadRootId: null,
        alsoSentToRoom: false,
        post: { title: title.trim(), tagIds },
      })
      .then(
        (message) => {
          session.update((s) =>
            applyLive(s, { _tag: "MessageUpserted", message }, { openConversationId: message.conversationId }),
          )
          onClose()
          openThread(message.id)
        },
        (e: Error & { readonly code?: string }) => {
          if (e.code !== "bot-consent") return toast(e.message)
          void askRefused(session, conversationId, words, post).catch(() => toast(e.message))
        },
      )
      .finally(() => setBusy(false))
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("gs.newPost")}
      title={t("gs.newPost")}
      className="md:max-w-130"
      foot={
        <Button variant="main" wide busy={busy} onClick={post}>
          {t("gs.post")}
        </Button>
      }
    >
      <form
        className="flex flex-col gap-4 px-3 pb-2"
        onSubmit={(e) => {
          e.preventDefault()
          post()
        }}
      >
        <Field
          label={t("gs.postTitle")}
          placeholder={t("gs.postTitleHint")}
          maxLength={MAX_TITLE}
          autoFocus
          value={title}
          error={tried && title.trim() === "" ? t("gs.postTitleBad") : null}
          onChange={setTitle}
        />
        <Field
          label={t("gs.postBody")}
          placeholder={t("gs.postBodyHint")}
          rows={4}
          value={body}
          error={tried && title.trim() !== "" && body.trim() === "" ? t("gs.postBodyBad") : null}
          onChange={setBody}
        />
        {room.tags.length > 0 ? <Tags room={room} value={tagIds} onChange={setTagIds} /> : null}
      </form>
    </Sheet>
  )
}

/** For the Post's author and whoever keeps the Threads tidy. */
export const PostTagsSheet = ({ rootId, open, onClose }: { rootId: string; open: boolean; onClose: () => void }) => {
  const session = useSession()
  const toast = useToast()
  const { store } = useSessionState()
  const root = findRoot(store, rootId)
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
          session.update((s) =>
            applyLive(s, { _tag: "MessageUpserted", message }, { openConversationId: message.conversationId }),
          )
          onClose()
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("gs.changeTags")}
      title={t("gs.changeTags")}
      className="md:max-w-105"
      foot={
        <Button variant="main" wide busy={busy} onClick={save}>
          {t("gs.done")}
        </Button>
      }
    >
      <div className="px-3 pb-2">
        <Tags room={room} value={tagIds} onChange={setTagIds} />
      </div>
    </Sheet>
  )
}
