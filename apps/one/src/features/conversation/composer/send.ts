// The composers and the app around them: focus, replies, drafts, "typing", and what the app does with a message that
// got there. The sending itself is ./sender.ts.
import { applyLive, mentionsBot, pickName, sameId, type Store } from "@nawah/client"
import type { Message, Sticker } from "@nawah/contracts"
import { openThread } from "../../../app/nav.ts"
import { getUi, type Pending, setUi } from "../../../app/ui.ts"
import type { Session } from "../../../session/session.ts"
import { askRefused, holds } from "../../consent/ask.ts"
import { usedSticker } from "../../stickers/actions.ts"
import { release } from "../attach/release" // no extension: the platform file wins
import { makeSender, threadKey } from "./sender.ts"
import { touchKeyboard, writing } from "./touch" // no extension: the platform file wins
import { filesOpened } from "./unsent.ts"

export { draftLink, draftTarget, editKey, reloadStickers, threadKey } from "./sender.ts"

/** The row of each message I sent from here: it stays the same row once the server has it, so nothing blinks. */
const rows = new Map<string, string>()
export const sentAs = (messageId: string) => rows.get(messageId)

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

/** Draft keys whose composer is on screen: a send from one of them may open its Bot's thread. */
export const mountedComposers = new Set<string>()

/** A bot-chat's mode ("threads" until its Bot is known); null for any other conversation. */
const chatModeOf = (store: Store, conversationId: string) => {
  const view = store.conversations[conversationId]
  if (view?.conversation.kind !== "bot-chat") return null
  const member = view.members.bots[0]
  return (store.bots.find((b) => sameId(b.bot.id, member?.bot.id)) ?? member)?.bot.chatMode ?? "threads"
}

/** The server confirmed a send. The message may already be here from the live stream. */
const sent = (session: Session, message: Message, clientId: string, draftKey: string) => {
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
  if (chatModeOf(store, message.conversationId) === "threads") {
    // Its message box is another one: whoever was writing goes on there.
    if (!touchKeyboard() && writing()) focusComposer(threadKey(message.id))
    setUi({ threadRootId: message.id, threadRename: null, threadsPanel: null })
  } else openThread(message.id)
}

export const { resolveDraft, submitDraft, sendText, sendSticker, sendContent, retrySend, discardSend, editSend } =
  makeSender({
    get: getUi,
    set: setUi,
    focus: focusComposer,
    usedSticker,
    sent,
    opened: filesOpened,
    release,
    holds,
    refused: (session, conversationId, body, then) =>
      void askRefused(session, conversationId, body, then).catch(() => {}),
  })

/** The composer's ×: the draft under `key` sends `url` without its preview. */
export const dismissLink = (key: string, url: string) =>
  setUi((u) => ({ linkDismissed: { ...u.linkDismissed, [key]: [...(u.linkDismissed[key] ?? []), url] } }))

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
