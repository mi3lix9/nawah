// Sending from a composer: the message stands in the conversation at once, waits there without a connection, and can be
// sent again (the same clientId, so the server never has it twice) or taken back. Also drafts, replies and "typing".
import {
  applyLive,
  bigSticker,
  draftOfMessage,
  mentionsBot,
  libraryStickers,
  overLimit,
  pickName,
  refitStickers,
  resolveStickers,
  sameId,
  spansOf,
  splitLong,
  type StickerBody,
  stickerLibrary,
  type Store,
  uploadMetaOf,
  withStickers,
} from "@nawah/client"
import {
  firstLink,
  type LinkChoice,
  type MediaId,
  type Message,
  type NewContent,
  type Sticker,
  STICKER_MOVED,
} from "@nawah/contracts"
import { openThread } from "../../../app/nav.ts"
import { getUi, type Pending, setUi } from "../../../app/ui.ts"
import type { Session } from "../../../session/session.ts"
import { t } from "../../../i18n.ts"
import { usedSticker } from "../../stickers/actions.ts"
import { mixesKinds, type Picked, typedBlob } from "../attach/picked.ts"
import { findMessage } from "../message/find.ts"

export const threadKey = (rootId: string) => `t:${rootId}`
/** The draft of a message being changed. */
export const editKey = (messageId: string) => `e:${messageId}`

/** The row of each message I sent from here: it stays the same row once the server has it, so nothing blinks. */
const rows = new Map<string, string>()
export const sentAs = (messageId: string) => rows.get(messageId)

/** Where a draft goes: `t:<rootId>` is a thread, `e:<id>` a message being changed, anything else a conversation id. */
export const draftTarget = (
  store: Store,
  key: string,
): { readonly conversationId: string; readonly threadRootId: string | null } | null => {
  if (key.startsWith("e:")) {
    const m = findMessage(store, key.slice(2))
    return m ? { conversationId: m.conversationId, threadRootId: m.threadRootId } : null
  }
  if (!key.startsWith("t:")) return { conversationId: key, threadRootId: null }
  const rootId = key.slice(2)
  for (const [conversationId, list] of Object.entries(store.messages)) {
    if (list.some((m) => m.id === rootId)) return { conversationId, threadRootId: rootId }
  }
  // A channel post's comments, opened from the Feed (its channel isn't loaded).
  for (const list of Object.values(store.feed)) {
    const root = list.find((m) => m.id === rootId)
    if (root) return { conversationId: root.conversationId, threadRootId: rootId }
  }
  return null
}

/** Asks the composer under `key` to take focus (web `FocusComposer`) (a private box there gives way: AskComposer). */
export const focusComposer = (key: string) =>
  setUi((u) => ({ composerFocus: { key, n: (u.composerFocus?.n ?? 0) + 1 } }))

/** Sets (or with null, cancels) the message the composer under `key` replies to. */
export const setReplyTo = (key: string, messageId: string | null) =>
  setUi((u) => {
    const { [key]: _, ...rest } = u.replyingTo
    return { replyingTo: messageId ? { ...rest, [key]: messageId } : rest }
  })

/** Reply to `messageId` from the composer under `key`, ready to type. */
export const replyTo = (key: string, messageId: string) => {
  setReplyTo(key, messageId)
  focusComposer(key)
}

/** Appends `@handle ` to the draft under `key` and focuses it (members panel › Mention). */
export const mentionInDraft = (key: string, handle: string) => {
  setUi((u) => {
    const d = u.drafts[key] ?? ""
    return { drafts: { ...u.drafts, [key]: `${d}${d === "" || /\s$/.test(d) ? "" : " "}@${handle} ` } }
  })
  focusComposer(key)
}

/** Puts a sticker's `:name:` at the end of the draft under `key`, ready to go on writing. */
export const stickerInDraft = (key: string, sticker: Sticker) => {
  setUi((u) => {
    const picks = u.stickerPicks[key] ?? {}
    const name = pickName(sticker, picks)
    const d = u.drafts[key] ?? ""
    return {
      stickerPicks: { ...u.stickerPicks, [key]: { ...picks, [name]: sticker } },
      drafts: { ...u.drafts, [key]: `${d}${d === "" || /\s$/.test(d) ? "" : " "}:${name}: ` },
    }
  })
  focusComposer(key)
}

export const pendingIn = (
  pending: Readonly<Record<string, Pending>>,
  conversationId: string,
  threadRootId: string | null,
) => Object.values(pending).filter((p) => p.conversationId === conversationId && p.threadRootId === threadRootId)

// One id per page load: a clientId is `<session>-<n>`, so a retry sends the same one and the server returns the first.
const sessionId = Math.random().toString(36).slice(2, 10)
let nextClient = 0

/** Draft keys whose composer is on screen: a send from one of them may open its Bot's thread. */
export const mountedComposers = new Set<string>()

/** A bot-chat's mode ("threads" until its Bot is known); null for any other conversation. */
const chatModeOf = (store: Store, conversationId: string) => {
  const view = store.conversations[conversationId]
  if (view?.conversation.kind !== "bot-chat") return null
  const member = view.members.bots[0]
  return (store.bots.find((b) => sameId(b.bot.id, member?.bot.id)) ?? member)?.bot.chatMode ?? "threads"
}

const counted = (counts: Readonly<Record<string, number>>, p: Pending) => {
  const where = p.threadRootId ?? p.conversationId
  return { ...counts, [where]: (counts[where] ?? 0) + 1 }
}

const setPending = (clientId: string, f: (p: Pending) => Partial<Pending>) =>
  setUi((u) => {
    const q = u.pending[clientId]
    return q ? { pending: { ...u.pending, [clientId]: { ...q, ...f(q) } } } : {}
  })

/** Uploads `p.files` one by one (progress on the pending bubble), then the media content that sends them. */
const mediaOf = async (session: Session, p: Pending): Promise<NewContent | null> => {
  const files = p.files ?? []
  if (files.length === 0) return p.content ?? null
  const ids: Array<MediaId> = []
  const asFiles = mixesKinds(files) // an album can't mix kinds: a photo dropped with a PDF goes up as a file too
  for (const [i, f] of files.entries()) {
    if (!getUi().pending[p.clientId]) throw new Error("taken back")
    if (f.uri === "") throw new Error(t("unsent.fileGone"))
    const blob = await (await fetch(f.uri)).blob()
    const media = await session.upload(
      typedBlob(blob, f.type),
      uploadMetaOf({
        ...f,
        kind: asFiles || f.kind === "voice" || f.kind === "file" ? (asFiles ? "file" : f.kind) : undefined,
      }),
      (x) => setPending(p.clientId, () => ({ progress: (i + x) / files.length })),
    )
    ids.push(media.id)
  }
  return { _tag: "media", items: ids.map((mediaId) => ({ _tag: "upload", mediaId })) }
}

/**
 * The stickers as they are now, after the server refused one whose emoji its owner changed: my library, loaded again
 * into the store, and the packs of any that aren't in it.
 */
export const reloadStickers = async (
  session: Session,
  used: ReadonlyArray<Sticker>,
): Promise<ReadonlyArray<Sticker>> => {
  const library = await session.call("stickers.library", {})
  session.update((s) => withStickers(s, library))
  const mine = libraryStickers(library)
  const packs = new Set(used.filter((s) => !mine.some((x) => x.id === s.id)).map((s) => s.packId))
  const others = await Promise.all(
    // A private pack stays as it was.
    [...packs].map((id) =>
      session.call("stickers.pack", { id }).then(
        (p) => p.stickers,
        () => [],
      ),
    ),
  )
  return [...mine, ...others.flat()]
}

/** `refitted`: this is the second try, with the stickers' new emoji. */
const post = (session: Session, p: Pending, draftKey: string, refitted = false): Promise<void> => {
  // What went up already, so a second try sends it instead of uploading every file again.
  let uploaded: NewContent | null = null
  return mediaOf(session, p)
    .then((content) => {
      uploaded = content
      return session.call("messages.send", {
        clientId: p.clientId,
        conversationId: p.conversationId as never,
        body: p.body,
        threadRootId: p.threadRootId as never,
        alsoSentToRoom: p.alsoSentToRoom,
        replyToId: p.replyToId as never,
        ...(content ? { content } : {}),
        ...(p.topicId ? { topicId: p.topicId } : {}),
        ...(p.linkPreview !== undefined ? { linkPreview: p.linkPreview } : {}),
        ...(p.visibility ? { visibility: p.visibility } : {}),
        ...(p.stickers?.length ? { stickers: spansOf(p.stickers) } : {}),
      })
    })
    .then(
      (message) => sent(session, p.clientId, message, draftKey),
      async (e: Error) => {
        const moved = e.message === STICKER_MOVED && p.stickers !== undefined
        if (moved && !refitted) {
          const used = p.stickers.map((s) => s.sticker)
          const fresh = await reloadStickers(session, used).catch(() => [])
          const next = { ...p, ...refitStickers({ body: p.body, stickers: p.stickers }, fresh) }
          if (next.body !== p.body) {
            setPending(p.clientId, () => ({ body: next.body, stickers: next.stickers }))
            return post(session, { ...next, content: uploaded, files: [] }, draftKey, true)
          }
        }
        const offline = (e as { _tag?: string })._tag === "Offline" || session.getState().connection === "offline"
        setPending(p.clientId, () =>
          offline
            ? { waiting: true }
            : { failed: true, why: moved ? t("stickers.moved") : e.message || t("common.error") },
        )
      },
    )
}

/** Clients whose send is under way: a second try beside it would upload every file twice. */
const underWay = new Set<string>()
const start = async (session: Session, p: Pending, draftKey: string) => {
  if (underWay.has(p.clientId)) return
  // Nothing to ask of a server that isn't there; the Outbox sends it.
  if (session.getState().connection === "offline") return setPending(p.clientId, () => ({ waiting: true }))
  underWay.add(p.clientId)
  try {
    await post(session, p, draftKey)
  } finally {
    underWay.delete(p.clientId)
  }
}

/** The server confirmed a send. The message may already be here from the live stream. */
const sent = (session: Session, clientId: string, message: Message, draftKey: string) => {
  if (!getUi().pending[clientId]) return // its sender signed out
  rows.set(message.id, `pending-${clientId}`)
  session.update((s) =>
    applyLive(s, { _tag: "MessageUpserted", message }, { openConversationId: message.conversationId }),
  )
  const { [clientId]: _, ...pending } = getUi().pending
  const store = session.getState().store
  // New thread was picked here: this message starts it.
  const starts = message.threadRootId === null && getUi().startingThread === message.conversationId
  // A Bot answers in a thread under my message: open it so the reply streams in view.
  const opens =
    message.threadRootId === null &&
    mountedComposers.has(draftKey) &&
    (starts || (chatModeOf(store, message.conversationId) ?? "single") !== "single" || mentionsBot(store, message))
  setUi((u) => ({ pending, startingThread: starts ? null : u.startingThread, ...(opens && { alsoSendToRoom: false }) }))
  if (!opens) return
  session.update((s) => ({ ...s, threads: { [message.id]: [], ...s.threads } }))
  // A threads-mode Bot chat shows its thread as the page itself (native would otherwise push an empty /t/ screen).
  if (chatModeOf(store, message.conversationId) === "threads")
    setUi({ threadRootId: message.id, threadRename: null, botDrawer: false, threadsPanel: null })
  else openThread(message.id)
}

/** The link the draft under `key` previews: its first one, or null when the composer's × took that one away. */
export const draftLink = (body: string, dismissed: ReadonlyArray<string> | undefined): LinkChoice | undefined => {
  const url = firstLink(body)
  if (url === null) return undefined
  return dismissed?.includes(url) ? null : { url }
}

/** The composer's ×: the draft under `key` sends `url` without its preview. */
export const dismissLink = (key: string, url: string) =>
  setUi((u) => ({ linkDismissed: { ...u.linkDismissed, [key]: [...(u.linkDismissed[key] ?? []), url] } }))

/** The draft under `key` as it is sent: its `:name:`s become emoji with stickers over them. */
export const resolveDraft = (store: Store, key: string, draft: string): StickerBody =>
  resolveStickers(draft, getUi().stickerPicks[key] ?? {}, stickerLibrary(store))

/** Turns the draft under `key` into a pending message and sends it; false when there is nothing to send. `split`: one too
 *  long goes as the few messages that carry it. */
export const submitDraft = (session: Session, key: string, split = false) => {
  const store = session.getState().store
  const draft = getUi().drafts[key] ?? ""
  const parts = (split ? splitLong(draft) : [draft]).map((x) => resolveDraft(store, key, x))
  if (!parts.every((x) => x.body !== "" && !overLimit(x.body))) return false
  for (const what of parts) {
    if (!sendBody(session, key, what)) return false
    what.stickers.forEach((s) => usedSticker(s.sticker.id))
  }
  const { [key]: _, ...stickerPicks } = getUi().stickerPicks
  const { [key]: _gone, ...linkDismissed } = getUi().linkDismissed
  setUi((u) => ({ drafts: { ...u.drafts, [key]: "" }, stickerPicks, linkDismissed, fullEditor: null }))
  return true
}

/** Sends one sticker big from the composer under `key`; its draft stays. */
export const sendSticker = (session: Session, key: string, sticker: Sticker) => {
  usedSticker(sticker.id)
  return sendBody(session, key, bigSticker(sticker))
}

/** A text message from the composer under `key`, with the reply, topic and note it was set to. */
const sendBody = (session: Session, key: string, what: StickerBody) => {
  const ui = getUi()
  const target = draftTarget(session.getState().store, key)
  const { body, stickers } = what
  if (!target || body === "" || overLimit(body)) return false
  const p: Pending = {
    clientId: `${sessionId}-${nextClient++}`,
    conversationId: target.conversationId,
    body,
    stickers,
    threadRootId: target.threadRootId,
    alsoSentToRoom: target.threadRootId !== null && ui.alsoSendToRoom,
    replyToId: ui.replyingTo[key] ?? null,
    failed: false,
    topicId: target.threadRootId === null ? (ui.channelTopic[target.conversationId] ?? null) : null,
    linkPreview: draftLink(body, ui.linkDismissed[key]),
    ...(ui.internalNote[key] ? { visibility: "internal" as const } : {}),
  }
  const { [key]: _, ...replyingTo } = ui.replyingTo
  setUi((u) => ({
    replyingTo,
    alsoSendToRoom: false,
    pending: { ...u.pending, [p.clientId]: p },
    sentCounts: counted(u.sentCounts, p),
  }))
  void start(session, p, key)
  return true
}

/**
 * Sends content (a poll, to-do list, location, contact) or files to upload from the composer under `key`, with
 * `caption` as the body; the reply it was answering goes with it. False when there is nowhere to send.
 */
export const sendContent = (
  session: Session,
  key: string,
  what: { readonly content?: NewContent; readonly files?: ReadonlyArray<Picked> },
  caption: string,
) => {
  const ui = getUi()
  const target = draftTarget(session.getState().store, key)
  const said = resolveDraft(session.getState().store, key, caption)
  if (!target || overLimit(said.body)) return false
  const p: Pending = {
    clientId: `${sessionId}-${nextClient++}`,
    conversationId: target.conversationId,
    body: said.body,
    stickers: said.stickers,
    threadRootId: target.threadRootId,
    alsoSentToRoom: false,
    replyToId: ui.replyingTo[key] ?? null,
    failed: false,
    content: what.content ?? null,
    ...(what.files ? { files: what.files, progress: 0 } : {}),
    topicId: target.threadRootId === null ? (ui.channelTopic[target.conversationId] ?? null) : null,
  }
  const { [key]: _, ...replyingTo } = ui.replyingTo
  setUi((u) => ({ replyingTo, pending: { ...u.pending, [p.clientId]: p }, sentCounts: counted(u.sentCounts, p) }))
  void start(session, p, key)
  return true
}

const placeKey = (p: Pending) => (p.threadRootId ? threadKey(p.threadRootId) : p.conversationId)

/** Sends a message again with the same clientId, so the server returns the first one if it did get it. */
export const retrySend = (session: Session, clientId: string, _toast?: (text: string) => void): Promise<void> => {
  const p = getUi().pending[clientId]
  if (!p || underWay.has(clientId)) return Promise.resolve()
  const { why: _, ...again } = { ...p, failed: false, waiting: false }
  setUi((u) => ({ pending: { ...u.pending, [clientId]: again } }))
  return start(session, again, placeKey(p))
}

/** Takes a message that isn't sent out of the conversation; what it gives back puts it there again. */
export const discardSend = (clientId: string) => {
  const p = getUi().pending[clientId]
  const drop = () =>
    setUi((u) => {
      const { [clientId]: _, ...pending } = u.pending
      return { pending }
    })
  drop()
  return () => {
    if (p) setUi((u) => ({ pending: { ...u.pending, [clientId]: { ...p, failed: true, waiting: false } } }))
  }
}

/** Puts the words of a message that isn't sent back in its composer, after what is written there. */
export const editSend = (clientId: string) => {
  const p = getUi().pending[clientId]
  if (!p) return
  const key = placeKey(p)
  const { text, picks } = draftOfMessage({ body: p.body, stickers: p.stickers ?? [] })
  discardSend(clientId)
  setUi((u) => ({
    drafts: { ...u.drafts, [key]: [u.drafts[key]?.trimEnd(), text].filter(Boolean).join("\n") },
    stickerPicks: { ...u.stickerPicks, [key]: { ...u.stickerPicks[key], ...picks } },
    ...(p.replyToId ? { replyingTo: { ...u.replyingTo, [key]: p.replyToId } } : {}),
  }))
  focusComposer(key)
}

// Typing in a thread shows in that thread, not in the room; each place has its own 3 s cool-down.
const cooling = new Set<string>()

export const sendTyping = (
  session: Session,
  target: { readonly conversationId: string; readonly threadRootId: string | null },
) => {
  const where = target.threadRootId ?? target.conversationId
  if (cooling.has(where)) return
  cooling.add(where)
  void session
    .call("conversations.typing", {
      conversationId: target.conversationId as never,
      threadRootId: target.threadRootId as never,
    })
    .catch(() => {})
    .finally(() => setTimeout(() => cooling.delete(where), 3000))
}
