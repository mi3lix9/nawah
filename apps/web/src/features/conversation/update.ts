// Pure logic for drafts, @mentions and sending. The App's handlers call these
// and add the Commands; tests call them directly.
import type { Message } from "@nawah/contracts"
import { applyLive, botWho, overLimit } from "@nawah/client"
import type { Model, Pending } from "../../app/model.ts"
import { directory, openConversationId, whoOf } from "../../app/select.ts"

export { applyMention, mentionCandidates, mentionQuery, overLimit } from "@nawah/client"

export const threadKey = (rootId: string) => `t:${rootId}`

/** A new draft text; the old selection no longer points into it (the editor reports the new one). */
export const changeDraft = (model: Model, key: string, value: string): Model => ({
  ...model,
  ui: { ...model.ui, drafts: { ...model.ui.drafts, [key]: value }, mentionIndex: 0, selection: null },
})

export interface SendArgs {
  readonly clientId: string
  readonly conversationId: string
  readonly body: string
  readonly threadRootId: string | null
  readonly alsoSentToRoom: boolean
  readonly replyToId: string | null
}

/** Sets (or with null, cancels) the message the composer under `key` replies to. */
export const setReplyTo = (model: Model, key: string, messageId: string | null): Model => {
  const { [key]: _, ...rest } = model.ui.replyingTo
  return { ...model, ui: { ...model.ui, replyingTo: messageId ? { ...rest, [key]: messageId } : rest } }
}

/** A loaded message by id, in a conversation's main flow or an open thread. */
export const findMessage = (model: Model, messageId: string): Message | undefined => {
  for (const list of [...Object.values(model.store.messages), ...Object.values(model.store.threads)]) {
    const m = list.find((x) => x.id === messageId)
    if (m) return m
  }
  return undefined
}

/**
 * Turns the draft under `key` into a pending message. Returns the args for the
 * send Command, or null when there is nothing to send.
 */
export const submitDraft = (
  model: Model,
  key: string,
  target: { readonly conversationId: string; readonly threadRootId: string | null },
): { readonly model: Model; readonly send: SendArgs | null } => {
  const body = (model.ui.drafts[key] ?? "").trim()
  if (body === "" || overLimit(body)) return { model, send: null }
  const clientId = `${model.ui.sessionId}-${model.ui.nextClient}`
  const send: SendArgs = {
    clientId,
    conversationId: target.conversationId,
    body,
    threadRootId: target.threadRootId,
    alsoSentToRoom: target.threadRootId !== null && model.ui.alsoSendToRoom,
    replyToId: model.ui.replyingTo[key] ?? null,
  }
  const pending: Pending = { ...send, failed: false }
  const { [key]: _, ...replyingTo } = model.ui.replyingTo
  return {
    send,
    model: {
      ...model,
      ui: {
        ...model.ui,
        replyingTo,
        nextClient: model.ui.nextClient + 1,
        drafts: { ...model.ui.drafts, [key]: "" },
        mentionIndex: 0,
        alsoSendToRoom: false,
        pending: { ...model.ui.pending, [clientId]: pending },
      },
    },
  }
}

/** The server confirmed a send. The message may already be here from the live stream. */
export const sendSucceeded = (model: Model, clientId: string, message: Message): Model => {
  const { [clientId]: _, ...pending } = model.ui.pending
  return {
    ...model,
    store: applyLive(
      model.store,
      { _tag: "MessageUpserted", message },
      { openConversationId: openConversationId(model) },
    ),
    ui: { ...model.ui, pending },
  }
}

export const sendFailed = (model: Model, clientId: string): Model => {
  const p = model.ui.pending[clientId]
  return p
    ? { ...model, ui: { ...model.ui, pending: { ...model.ui.pending, [clientId]: { ...p, failed: true } } } }
    : model
}

/** Resends with the same clientId, so the server returns the first message if it did get it. */
export const retrySend = (
  model: Model,
  clientId: string,
): {
  readonly model: Model
  readonly send: SendArgs | null
  /** A content message's: what it sends besides the text (`SendContent`). */
  readonly content?: { readonly content: Pending["content"] | null; readonly uploads: NonNullable<Pending["uploads"]> }
} => {
  const p = model.ui.pending[clientId]
  if (!p) return { model, send: null }
  const content = p.content || p.uploads?.length ? { content: p.content ?? null, uploads: p.uploads ?? [] } : undefined
  return {
    model: { ...model, ui: { ...model.ui, pending: { ...model.ui.pending, [clientId]: { ...p, failed: false } } } },
    send: {
      clientId,
      conversationId: p.conversationId,
      body: p.body,
      threadRootId: p.threadRootId,
      alsoSentToRoom: p.alsoSentToRoom,
      replyToId: p.replyToId,
    },
    ...(content ? { content } : {}),
  }
}

export const pendingIn = (model: Model, conversationId: string, threadRootId: string | null) =>
  Object.values(model.ui.pending).filter((p) => p.conversationId === conversationId && p.threadRootId === threadRootId)

/** Where a draft goes: `t:<rootId>` is a thread, anything else a conversation id. */
export const draftTarget = (
  model: Model,
  key: string,
): { readonly conversationId: string; readonly threadRootId: string | null } | null => {
  if (!key.startsWith("t:")) return { conversationId: key, threadRootId: null }
  const rootId = key.slice(2)
  for (const [conversationId, list] of Object.entries(model.store.messages)) {
    if (list.some((m) => m.id === rootId)) return { conversationId, threadRootId: rootId }
  }
  return null
}

/** Guest Bots loaded for this @query here (`SearchGuests`), as picker rows. */
export const mentionGuests = (model: Model, conversationId: string, query: string) => {
  const g = model.ui.mentionGuests
  return g && g.conversationId === conversationId && g.query === query ? g.bots.map(botWho) : []
}

export const mentionMembers = (model: Model, conversationId: string) => {
  const members = model.store.conversations[conversationId]?.members
  const dir = directory(model.store)
  return members
    ? [...members.people.map((p) => whoOf(dir, p.person.id)), ...members.bots.map((b) => whoOf(dir, b.bot.id))]
    : []
}
