// Pure logic for drafts, @mentions and sending. The App's handlers call these
// and add the Commands; tests call them directly.
import { MAX_BODY, type Message } from "@nawah/contracts"
import { applyLive } from "../../client/live.ts"
import type { Model, Pending } from "../../app/model.ts"
import { directory, openConversationId, type Who, whoOf } from "../../app/select.ts"

/** Longer than the server takes (`MessageBody`), counted the way it is sent: trimmed. */
export const overLimit = (text: string) => text.trim().length > MAX_BODY

export const threadKey = (rootId: string) => `t:${rootId}`

/** The `@abc` being typed at the end of the draft, if any. */
export const mentionQuery = (draft: string): { readonly query: string; readonly start: number } | null => {
  const m = /(^|[\s(])@([a-z0-9_]{0,30})$/.exec(draft)
  return m ? { query: m[2]!, start: m.index + m[1]!.length } : null
}

/** People and Bots of this conversation whose handle or name starts with the query. Me excluded. */
export const mentionCandidates = (members: ReadonlyArray<Who>, query: string, meId: string | null) =>
  members
    .filter((w) => w.id !== meId && w.handle !== "")
    .filter(
      (w) =>
        w.handle.startsWith(query) ||
        w.name
          .toLowerCase()
          .split(/\s+/)
          .some((part) => part.startsWith(query)),
    )
    .slice(0, 6)

export const applyMention = (draft: string, start: number, handle: string) => `${draft.slice(0, start)}@${handle} `

export const changeDraft = (model: Model, key: string, value: string): Model => ({
  ...model,
  ui: { ...model.ui, drafts: { ...model.ui.drafts, [key]: value }, mentionIndex: 0 },
})

export interface SendArgs {
  readonly clientId: string
  readonly conversationId: string
  readonly body: string
  readonly threadRootId: string | null
  readonly alsoSentToRoom: boolean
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
  }
  const pending: Pending = { ...send, failed: false }
  return {
    send,
    model: {
      ...model,
      ui: {
        ...model.ui,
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
): { readonly model: Model; readonly send: SendArgs | null } => {
  const p = model.ui.pending[clientId]
  if (!p) return { model, send: null }
  return {
    model: { ...model, ui: { ...model.ui, pending: { ...model.ui.pending, [clientId]: { ...p, failed: false } } } },
    send: {
      clientId,
      conversationId: p.conversationId,
      body: p.body,
      threadRootId: p.threadRootId,
      alsoSentToRoom: p.alsoSentToRoom,
    },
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

export const mentionMembers = (model: Model, conversationId: string) => {
  const members = model.store.conversations[conversationId]?.members
  const dir = directory(model.store)
  return members
    ? [...members.people.map((p) => whoOf(dir, p.person.id)), ...members.bots.map((b) => whoOf(dir, b.bot.id))]
    : []
}
