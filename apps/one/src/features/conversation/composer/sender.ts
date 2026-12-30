// Sending, without the screen: ./send.ts joins it to the app. Every message made here is composed in one place, so
// what the composer is set to (a note for the team, a topic, a reply) goes with every kind of message.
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
import type { Pending, Ui } from "../../../app/ui.ts"
import type { Session } from "../../../session/session.ts"
import { t } from "../../../i18n.ts"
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

const placeKey = (p: Pending) => (p.threadRootId ? threadKey(p.threadRootId) : p.conversationId)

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

export interface SenderIo {
  readonly get: () => Ui
  readonly set: (patch: Partial<Ui> | ((ui: Ui) => Partial<Ui>)) => void
  readonly focus: (key: string) => void
  readonly usedSticker: (id: string) => void
  /** The server has it; before it leaves the messages on their way. */
  readonly sent: (session: Session, message: Message, clientId: string, draftKey: string) => void
  /** Once the files kept on this device have their addresses. */
  readonly opened: () => Promise<unknown>
  /** Nothing shows or sends this file any more. */
  readonly release: (uri: string) => void
  /** These words would reach a Bot I haven't allowed: asks me, and answers true. `then` sends them after all. */
  readonly holds: (session: Session, conversationId: string, bodies: ReadonlyArray<string>, then: () => void) => boolean
  /** The server says so, whatever this app knew: asks me with what it knows. */
  readonly refused: (session: Session, conversationId: string, body: string, then: () => void) => void
}

/** The link the draft under `key` previews: its first one, or null when the composer's × took that one away. */
export const draftLink = (body: string, dismissed: ReadonlyArray<string> | undefined): LinkChoice | undefined => {
  const url = firstLink(body)
  if (url === null) return undefined
  return dismissed?.includes(url) ? null : { url }
}

/** The server heard the message and said no: it doesn't have it. After anything else it may. */
const REFUSED = new Set([
  "Unauthenticated",
  "Forbidden",
  "NotFound",
  "Invalid",
  "AgainstRules",
  "Conflict",
  "RateLimited",
  "ConnectorOffline",
  "ServerOutdated",
])

/** What a message carries; everything else about it comes from the composer. */
interface What extends Partial<StickerBody> {
  readonly content?: NewContent | undefined
  readonly files?: ReadonlyArray<Picked> | undefined
  /** A text says which link it previews; for the words under a photo the server picks. */
  readonly links?: boolean
}

export const makeSender = (io: SenderIo) => {
  // One id per page load: a clientId is `<load>-<n>`, so a retry sends the same one and the server returns the first.
  const load = Math.random().toString(36).slice(2, 10)
  let next = 0

  const setPending = (clientId: string, f: (p: Pending) => Partial<Pending>) =>
    io.set((u) => {
      const p = u.pending[clientId]
      return p ? { pending: { ...u.pending, [clientId]: { ...p, ...f(p) } } } : {}
    })
  const drop = (clientId: string) =>
    io.set((u) => {
      const { [clientId]: _, ...pending } = u.pending
      return { pending }
    })
  const release = (p: Pending) => p.files?.forEach((f) => f.uri !== "" && io.release(f.uri))

  // ── under way ──

  /** One attempt at one message: a second beside it would upload every file twice, and one taken back must stop. */
  interface Run {
    stopped: boolean
    done: Promise<void>
  }
  const runs = new Map<string, Run>()
  const stops = (run: Run, clientId: string) => run.stopped || !io.get().pending[clientId]

  /** Uploads `p.files` one by one (progress on the pending bubble); null once it was taken back. */
  const contentOf = async (session: Session, p: Pending, run: Run): Promise<{ content: NewContent | null } | null> => {
    const files = p.files ?? []
    if (files.length === 0) return { content: p.content ?? null }
    const ids: Array<MediaId> = []
    const asFiles = mixesKinds(files) // an album can't mix kinds: a photo dropped with a PDF goes up as a file too
    for (const [i, f] of files.entries()) {
      if (f.uri === "") throw new Error(t("unsent.fileGone"))
      const blob = await (await fetch(f.uri)).blob()
      if (stops(run, p.clientId)) return null
      const media = await session.upload(
        typedBlob(blob, f.type),
        uploadMetaOf({ ...f, kind: asFiles ? "file" : f.kind === "voice" || f.kind === "file" ? f.kind : undefined }),
        (x) => !run.stopped && setPending(p.clientId, () => ({ progress: (i + x) / files.length })),
      )
      if (stops(run, p.clientId)) return null
      ids.push(media.id)
    }
    return { content: { _tag: "media", items: ids.map((mediaId) => ({ _tag: "upload", mediaId })) } }
  }

  const post = (session: Session, p: Pending, content: NewContent | null) =>
    session.call("messages.send", {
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

  const attempt = async (session: Session, clientId: string, run: Run) => {
    const offline = () => session.getState().connection === "offline"
    // The part before this one goes first; while it can't, neither can this.
    const after = io.get().pending[clientId]?.after
    if (after && io.get().pending[after]) {
      await start(session, after)
      const before = io.get().pending[after]
      if (stops(run, clientId)) return
      if (before)
        return setPending(clientId, () =>
          before.failed ? { failed: true, waiting: false, error: before.error ?? "" } : { waiting: true },
        )
    }
    // Nothing to ask of a server that isn't there; the Outbox sends it.
    if (offline()) return setPending(clientId, () => ({ waiting: true }))
    const waits = io.get().pending[clientId]
    // Before anything of it leaves the device.
    if (waits && io.holds(session, waits.conversationId, [waits.body], () => void start(session, clientId)))
      return setPending(clientId, () => ({ failed: true, waiting: false, tried: false, error: t("consent.unsent") }))
    if (io.get().pending[clientId]?.files?.some((f) => f.uri === "")) await io.opened()
    let p = io.get().pending[clientId]
    if (!p || run.stopped) return
    if (p.failed || p.waiting) {
      setPending(clientId, () => ({ failed: false, waiting: false, error: "" }))
      p = io.get().pending[clientId]!
    }
    try {
      const got = await contentOf(session, p, run)
      if (got === null || stops(run, clientId)) return
      for (let again = false; ; again = true) {
        // From here on the server may have it, whatever becomes of the answer.
        setPending(clientId, () => ({ tried: true }))
        try {
          return arrived(session, p, await post(session, p, got.content))
        } catch (e) {
          const moved = (e as Error).message === STICKER_MOVED && p.stickers !== undefined
          if (!moved || again || stops(run, clientId)) throw e
          const fresh = await reloadStickers(
            session,
            p.stickers!.map((x) => x.sticker),
          ).catch(() => [])
          const fit = refitStickers({ body: p.body, stickers: p.stickers! }, fresh)
          if (fit.body === p.body || stops(run, clientId)) throw e
          p = { ...p, ...fit }
          setPending(clientId, () => fit)
        }
      }
    } catch (e) {
      if (stops(run, clientId)) return
      const { _tag: tag, message, code } = e as { _tag?: string; message?: string; code?: string }
      if (code === "bot-consent") {
        setPending(clientId, () => ({ failed: true, tried: false, error: t("consent.unsent") }))
        return io.refused(session, p.conversationId, p.body, () => void start(session, clientId))
      }
      const lost = tag === "Offline" || offline()
      setPending(clientId, (q) => ({
        ...(tag !== undefined && REFUSED.has(tag) ? { tried: false } : { tried: q.tried ?? false }),
        ...(lost
          ? { waiting: true }
          : {
              failed: true,
              againstRules: tag === "AgainstRules",
              error: message === STICKER_MOVED ? t("stickers.moved") : message || t("common.error"),
            }),
      }))
    }
  }

  const start = (session: Session, clientId: string): Promise<void> => {
    const now = runs.get(clientId)
    if (now) return now.done
    const run: Run = { stopped: false, done: Promise.resolve() }
    runs.set(clientId, run)
    run.done = attempt(session, clientId, run).finally(() => runs.get(clientId) === run && runs.delete(clientId))
    return run.done
  }

  /** The server confirmed it. The message may already be here from the live stream. */
  const arrived = (session: Session, p: Pending, message: Message) => {
    if (!io.get().pending[p.clientId]) return // its sender signed out
    io.sent(session, message, p.clientId, placeKey(p))
    drop(p.clientId)
    release(p)
  }

  // ── written here ──

  /** The draft under `key` as it is sent: its `:name:`s become emoji with stickers over them. */
  const resolveDraft = (store: Store, key: string, draft: string): StickerBody =>
    resolveStickers(draft, io.get().stickerPicks[key] ?? {}, stickerLibrary(store))

  /**
   * Every message made here is composed here: with the reply, the topic, "Also send to room" and above all the
   * "Internal note" its composer is set to. More than one: they go in this order, each after the one before it.
   */
  const queue = (session: Session, key: string, parts: ReadonlyArray<What>) => {
    const ui = io.get()
    const target = draftTarget(session.getState().store, key)
    if (!target) return false
    const inThread = target.threadRootId !== null
    let after: string | null = null
    const made = parts.map((what): Pending => {
      const body = what.body ?? ""
      const p: Pending = {
        clientId: `${load}-${next++}`,
        conversationId: target.conversationId,
        body,
        stickers: what.stickers ?? [],
        threadRootId: target.threadRootId,
        alsoSentToRoom: inThread && ui.alsoSendToRoom,
        replyToId: ui.replyingTo[key] ?? null,
        failed: false,
        visibility: ui.internalNote[key] ? "internal" : null,
        topicId: inThread ? null : (ui.channelTopic[target.conversationId] ?? null),
        content: what.content ?? null,
        ...(what.files ? { files: what.files, progress: 0 } : {}),
        ...(what.links ? { linkPreview: draftLink(body, ui.linkDismissed[key]) } : {}),
        ...(after ? { after } : {}),
      }
      after = p.clientId
      return p
    })
    const where = target.threadRootId ?? target.conversationId
    io.set((u) => {
      const { [key]: _, ...replyingTo } = u.replyingTo
      return {
        replyingTo,
        ...(inThread ? { alsoSendToRoom: false } : {}),
        pending: { ...u.pending, ...Object.fromEntries(made.map((p) => [p.clientId, p])) },
        sentCounts: { ...u.sentCounts, [where]: (u.sentCounts[where] ?? 0) + made.length },
      }
    })
    for (const p of made) void start(session, p.clientId)
    return true
  }

  /** Sends the draft under `key`; false when there is nothing to send. `split`: one too long goes as the few messages
   *  that carry it. */
  const submitDraft = (session: Session, key: string, split = false): boolean => {
    const draft = io.get().drafts[key] ?? ""
    const store = session.getState().store
    const parts = (split ? splitLong(draft) : [draft]).map((x) => resolveDraft(store, key, x))
    if (parts.length === 0 || !parts.every((x) => x.body !== "" && !overLimit(x.body))) return false
    // Held, it stays in the composer as it is.
    const target = draftTarget(store, key)
    const bodies = parts.map((x) => x.body)
    if (target && io.holds(session, target.conversationId, bodies, () => void submitDraft(session, key, split)))
      return false
    if (
      !queue(
        session,
        key,
        parts.map((x) => ({ ...x, links: true })),
      )
    )
      return false
    parts.forEach((x) => x.stickers.forEach((s) => io.usedSticker(s.sticker.id)))
    io.set((u) => {
      const { [key]: _, ...stickerPicks } = u.stickerPicks
      const { [key]: _gone, ...linkDismissed } = u.linkDismissed
      return { drafts: { ...u.drafts, [key]: "" }, stickerPicks, linkDismissed, fullEditor: null }
    })
    return true
  }

  /** Sends these words from the composer under `key` (a Bot's button, an idea to start with); its draft stays. */
  const sendText = (session: Session, key: string, body: string) =>
    body.trim() !== "" && !overLimit(body) && queue(session, key, [{ body: body.trim(), links: true }])

  /** Sends one sticker big from the composer under `key`; its draft stays. */
  const sendSticker = (session: Session, key: string, sticker: Sticker) => {
    io.usedSticker(sticker.id)
    return queue(session, key, [bigSticker(sticker)])
  }

  /** Sends content (a poll, to-do list, location, contact) or files to upload from the composer under `key`, with
   *  `caption` as its words. False when there is nowhere to send it: what it carries is still the caller's. */
  const sendContent = (
    session: Session,
    key: string,
    what: { readonly content?: NewContent; readonly files?: ReadonlyArray<Picked> },
    caption: string,
  ) => {
    const said = resolveDraft(session.getState().store, key, caption)
    return !overLimit(said.body) && queue(session, key, [{ ...what, ...said }])
  }

  // ── not sent yet ──

  /** Sends a message again with the same clientId, so the server returns the first one if it did get it. */
  const retrySend = (session: Session, clientId: string): Promise<void> => start(session, clientId)

  /** Takes a message that isn't sent out of the conversation. `back` puts it there again, `gone` lets go of its files. */
  const discardSend = (clientId: string) => {
    const p = io.get().pending[clientId]
    const run = runs.get(clientId)
    if (run) run.stopped = true
    runs.delete(clientId)
    drop(clientId)
    return {
      back: () => {
        if (p) io.set((u) => ({ pending: { ...u.pending, [clientId]: { ...p, failed: true, waiting: false } } }))
      },
      gone: () => p && release(p),
    }
  }

  /** Puts a text that isn't sent back in its composer as it was written, after what is written there. Not one the server
   *  may have: changed and sent again it would be there twice. */
  const editSend = (clientId: string) => {
    const p = io.get().pending[clientId]
    if (!p || p.tried) return
    const key = placeKey(p)
    if (p.files?.length) {
      // Its files aren't let go of: the sheet has them again, with the words under them to change.
      discardSend(clientId)
      return io.set({ filesBack: { key, files: p.files, caption: p.body } })
    }
    const { text, picks } = draftOfMessage({ body: p.body, stickers: p.stickers ?? [] })
    discardSend(clientId)
    const url = p.linkPreview === null ? firstLink(p.body) : null
    io.set((u) => {
      const there = u.drafts[key]?.trimEnd() ?? ""
      const internal = p.visibility === "internal"
      return {
        drafts: { ...u.drafts, [key]: [there, text].filter(Boolean).join("\n") },
        stickerPicks: { ...u.stickerPicks, [key]: { ...u.stickerPicks[key], ...picks } },
        // Joined to words already there, the fewer who may read either decide.
        internalNote: { ...u.internalNote, [key]: internal || (there !== "" && u.internalNote[key] === true) },
        ...(p.threadRootId !== null
          ? { alsoSendToRoom: p.alsoSentToRoom && (there === "" || u.alsoSendToRoom) }
          : { channelTopic: { ...u.channelTopic, [p.conversationId]: p.topicId ?? null } }),
        ...(url ? { linkDismissed: { ...u.linkDismissed, [key]: [...(u.linkDismissed[key] ?? []), url] } } : {}),
        ...(p.replyToId ? { replyingTo: { ...u.replyingTo, [key]: p.replyToId } } : {}),
      }
    })
    io.focus(key)
  }

  return { resolveDraft, submitDraft, sendText, sendSticker, sendContent, retrySend, discardSend, editSend }
}
